import { DurableObject } from 'cloudflare:workers'
import { decodePhoto, type Photo } from '../shared/importer'
import { STARTER, STARTER_INFOS } from '../shared/starter'
import type { ClientMsg, ClubInfo, ListPlayer, ServerMsg, Settings } from '../shared/types'
import {
  MAX_MESSAGE, MAX_UPLOAD, STARTER_NAME, TOKEN, Room as Core, allowMessage, cleanSettings, createRoom, newBucket, parseMsg, readList,
  type Bucket, type RoomState,
} from './room-core'

export interface Env {
  ROOMS: DurableObjectNamespace<Room>
  ASSETS: Fetcher
}

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CODE = new RegExp(`^[${ALPHABET}]{5}$`)
const MAX_SOCKETS = 30
const SAVE_IDLE_MS = 5 * 60_000
const HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS })
const refuse = (error: string, status: number) => json({ error }, status)
const rng = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
const sha256 = async (data: Uint8Array) => hex(await crypto.subtle.digest('SHA-256', data as BufferSource))
const hashToken = (token: string) => sha256(new TextEncoder().encode(token))
const chunks = <T>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

function newCode(): string {
  let code = ''
  while (code.length < 5) {
    const b = crypto.getRandomValues(new Uint8Array(1))[0]!
    if (b < 256 - (256 % ALPHABET.length)) code += ALPHABET[b % ALPHABET.length]
  }
  return code
}

function sameOrigin(req: Request): boolean {
  try { return new URL(req.headers.get('origin') ?? '').host === new URL(req.url).host } catch { return false }
}

async function readLimited(req: Request, max: number): Promise<string | null> {
  if (Number(req.headers.get('content-length') ?? 0) > max) return null
  if (!req.body) return ''
  const decoder = new TextDecoder()
  let size = 0, text = ''
  for await (const chunk of req.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength
    if (size > max) return null
    text += decoder.decode(chunk, { stream: true })
  }
  return text + decoder.decode()
}

/** A same-origin JSON object of at most `max` bytes, or the refusal. */
async function readBody(req: Request, max: number): Promise<Record<string, unknown> | Response> {
  if (!sameOrigin(req)) return refuse('Wrong origin.', 403)
  const text = await readLimited(req, max)
  if (text === null) return refuse('Request too large.', 413)
  let body: unknown
  try { body = text ? JSON.parse(text) : {} } catch { return refuse('Bad JSON.', 400) }
  return typeof body === 'object' && body !== null && !Array.isArray(body) ? body as Record<string, unknown> : refuse('Bad request.', 400)
}

async function createRoute(req: Request, env: Env): Promise<Response> {
  const body = await readBody(req, MAX_MESSAGE)
  if (body instanceof Response) return body
  let settings: Settings | undefined
  if (body.settings !== undefined) {
    settings = cleanSettings(body.settings) ?? undefined
    if (!settings) return refuse('Bad settings.', 400)
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode()
    if (await env.ROOMS.getByName(code).create(code, settings)) return json({ code })
  }
  return refuse('No free room code, try again.', 503)
}

async function listRoute(req: Request, room: DurableObjectStub<Room>): Promise<Response> {
  const body = await readBody(req, MAX_UPLOAD)
  if (body instanceof Response) return body
  if (typeof body.token !== 'string' || !TOKEN.test(body.token)) return refuse('Bad token.', 400)
  const hash = await hashToken(body.token)
  if (body.read === true) {
    const out = await room.readList(hash)
    return 'error' in out ? refuse(out.error, out.status) : json(out)
  }
  let list: { name: string; players: ListPlayer[]; clubs: ClubInfo[] } | null = null
  if (body.starter !== true) {
    const read = readList(body)
    if ('error' in read) return refuse(read.error, 400)
    list = read
  }
  const out = await room.setList(hash, list)
  return 'error' in out ? refuse(out.error, out.status) : json(out)
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url)
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
    if (pathname === '/api/rooms') return req.method === 'POST' ? createRoute(req, env) : refuse('Method not allowed.', 405)
    const m = /^\/api\/rooms\/([A-Za-z0-9]{5})(\/ws|\/list|\/photo\/([0-9a-f]{24}))?$/.exec(pathname)
    const code = m?.[1]!.toUpperCase()
    if (!m || !code || !CODE.test(code)) return refuse('Not found.', 404)
    const room = env.ROOMS.getByName(code)
    if (req.method !== (m[2] === '/list' ? 'POST' : 'GET')) return refuse('Method not allowed.', 405)
    if (m[2] === '/list') return listRoute(req, room)
    if (m[3]) {
      const photo = await room.photo(m[3])
      if (!photo) return refuse('Not found.', 404)
      return new Response(photo.bytes as BodyInit, { headers: { ...HEADERS, 'content-type': photo.mime, 'cache-control': 'public, max-age=86400, immutable' } })
    }
    if (!m[2]) return json(await room.info())
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return refuse('Expected a WebSocket.', 426)
    if (!sameOrigin(req)) return refuse('Wrong origin.', 403)
    return room.fetch(req)
  },
} satisfies ExportedHandler<Env>

interface Attachment { seat: string | null; watcher: string }

export class Room extends DurableObject<Env> {
  private core: Core | null = null
  private savedAt = 0
  private alarmAt: number | null = null
  private buckets = new WeakMap<WebSocket, Bucket>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
    ctx.blockConcurrencyWhile(async () => {
      const state = await ctx.storage.get<RoomState>('room')
      if (state) this.core = new Core(state, rng, await ctx.storage.get<ListPlayer[]>('list') ?? STARTER, await ctx.storage.get<ClubInfo[]>('clubs') ?? STARTER_INFOS)
      this.alarmAt = await ctx.storage.getAlarm()
    })
  }

  async create(code: string, settings?: Settings): Promise<boolean> {
    if (this.core) return false
    const now = Date.now()
    this.core = new Core(createRoom(code, now, settings), rng)
    await this.save(now)
    return true
  }

  info(): { exists: boolean; status: RoomState['status'] | null; seats: number } {
    const s = this.core?.s
    return { exists: !!s, status: s?.status ?? null, seats: s?.seats.length ?? 0 }
  }

  async photo(id: string): Promise<Photo | null> {
    return await this.ctx.storage.get<Photo>(`photo:${id}`) ?? null
  }

  /** The list in the room, for an owner whose browser does not have it. */
  async readList(hash: string): Promise<{ name: string; players: ListPlayer[]; clubs: ClubInfo[] } | { error: string; status: number }> {
    if (!this.core) return { error: 'This room does not exist or has closed.', status: 404 }
    const error = this.core.mayUpload(hash)
    return error ? { error, status: 403 } : { name: this.core.s.list.name, players: this.core.players, clubs: this.core.infos }
  }

  /** `list` null = back to the starter list. */
  async setList(hash: string, list: { name: string; players: ListPlayer[]; clubs: ClubInfo[] } | null): Promise<{ count: number; photos: number } | { error: string; status: number }> {
    if (!this.core) return { error: 'This room does not exist or has closed.', status: 404 }
    const early = this.core.mayUpload(hash)
    if (early) return { error: early, status: 403 }

    const photos = new Map<string, Photo>()
    let players = STARTER, count = 0
    if (list) {
      players = []
      for (const p of list.players) {
        if (!p.photo?.startsWith('data:')) { players.push(p); continue }
        const photo = decodePhoto(p.photo)!
        const id = (await sha256(photo.bytes)).slice(0, 24)
        photos.set(`photo:${id}`, photo)
        players.push({ ...p, photo: `/api/rooms/${this.core.s.code}/photo/${id}` })
      }
      count = players.filter(p => p.photo).length
    }
    const old = [...(await this.ctx.storage.list({ prefix: 'photo:' })).keys()].filter(k => !photos.has(k))

    // From here on nothing else is awaited, so the check and all writes happen as one.
    const now = Date.now()
    const error = this.core.setList(hash, list?.name ?? STARTER_NAME, players, count, now, list?.clubs ?? STARTER_INFOS)
    if (error) return { error, status: 403 }
    const writes: Promise<unknown>[] = chunks(old, 128).map(k => this.ctx.storage.delete(k))
    for (const part of chunks([...photos], 128)) writes.push(this.ctx.storage.put(Object.fromEntries(part)))
    writes.push(list ? this.ctx.storage.put('list', players) : this.ctx.storage.delete('list'), this.ctx.storage.put('clubs', list?.clubs ?? STARTER_INFOS), this.save(now))
    await Promise.all(writes)
    this.broadcast(now)
    return { count: players.length, photos: count }
  }

  override async fetch(): Promise<Response> {
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
    if (!this.core) {
      server.accept()
      this.send(server, { t: 'gone', message: 'This room does not exist or has closed.' })
      server.close(1000, 'gone')
    } else {
      if (this.open().length >= MAX_SOCKETS) return refuse('This room is full.', 429)
      this.ctx.acceptWebSocket(server)
      server.serializeAttachment({ seat: null, watcher: `w${hex(crypto.getRandomValues(new Uint8Array(6)))}` } satisfies Attachment)
    }
    return new Response(null, { status: 101, webSocket: client })
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const now = Date.now()
    const core = this.core
    if (!core) return
    let bucket = this.buckets.get(ws)
    if (!bucket) this.buckets.set(ws, bucket = newBucket())
    if (!allowMessage(bucket, now)) {
      if (bucket.n === 11) this.error(ws, 'Slow down.')
      return
    }
    const msg: ClientMsg | null = parseMsg(raw)
    if (!msg) return this.error(ws, 'This page is out of date. Please reload it.')

    // Only a join waits. Holding the input gate keeps this socket's next message from overtaking it.
    const hash = msg.t === 'join' ? await this.ctx.blockConcurrencyWhile(() => hashToken(msg.token)) : undefined
    const { seat, watcher } = this.who(ws)
    const out = core.handle(seat, watcher, msg, now, hash)
    ws.serializeAttachment({ seat: out.seat, watcher } satisfies Attachment)
    if (out.detach) {
      for (const other of this.open()) {
        const at = this.who(other)
        if (at.seat !== out.detach) continue
        other.serializeAttachment({ ...at, seat: null } satisfies Attachment)
        if (msg.t === 'kick') this.error(other, 'The room owner removed you.')
      }
    }
    const moved = core.presence(this.online(), now)
    const changed = out.changed || moved
    if (changed || now - this.savedAt > SAVE_IDLE_MS) await this.save(now)
    if (out.error) this.error(ws, out.error)
    if (out.options) this.send(ws, { t: 'options', ...out.options })
    if (out.react) for (const other of this.open()) this.send(other, { t: 'react', ...out.react })
    if (changed) this.broadcast(now)
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.dropped(ws)
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.dropped(ws)
  }

  private async dropped(ws: WebSocket) {
    if (!this.core) return
    const now = Date.now()
    if (this.core.presence(this.online(ws), now)) await this.save(now)
    this.broadcast(now, ws)
  }

  override async alarm(): Promise<void> {
    this.alarmAt = null
    const core = this.core
    if (!core) return
    const now = Date.now()
    const moved = core.presence(this.online(), now)
    const out = core.tick(now)
    if (out.deleted) {
      this.core = null
      for (const ws of this.open()) {
        this.send(ws, { t: 'gone', message: 'This room has closed.' })
        ws.close(1000, 'gone')
      }
      await this.ctx.storage.deleteAlarm()
      await this.ctx.storage.deleteAll()
      return
    }
    if (out.changed || moved) {
      await this.save(now)
      this.broadcast(now)
    } else {
      await this.arm(now)
    }
  }

  private async save(now: number) {
    this.savedAt = now
    const put = this.ctx.storage.put('room', this.core!.s)
    await Promise.all([put, this.arm(now)])
  }

  private async arm(now: number) {
    const at = this.core!.nextWake(now)
    if (at === this.alarmAt) return
    this.alarmAt = at
    await this.ctx.storage.setAlarm(at)
  }

  private open(except?: WebSocket): WebSocket[] {
    return this.ctx.getWebSockets().filter(ws => ws !== except && ws.readyState === WebSocket.OPEN)
  }

  private who(ws: WebSocket): Attachment {
    return ws.deserializeAttachment() as Attachment
  }

  private online(except?: WebSocket): Set<string> {
    return new Set(this.open(except).map(ws => this.who(ws).seat).filter((s): s is string => s !== null))
  }

  private broadcast(now: number, except?: WebSocket) {
    const sockets = this.open(except)
    const watchers = sockets.filter(ws => this.who(ws).seat === null).length
    for (const ws of sockets) {
      const { seat, watcher } = this.who(ws)
      this.send(ws, { t: 'room', room: this.core!.view(seat, watcher, watchers, now) })
    }
  }

  private send(ws: WebSocket, msg: ServerMsg) {
    try { ws.send(JSON.stringify(msg)) } catch { /* closing socket */ }
  }

  private error(ws: WebSocket, message: string) {
    this.send(ws, { t: 'error', message })
  }
}
