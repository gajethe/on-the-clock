import { DurableObject } from 'cloudflare:workers'
import { decodePhoto, type Photo } from '../shared/importer'
import { GROUP_CODE, MAX_GAMES, mergeNames, same, together, type GroupView, type PastGame } from '../shared/history'
import { STARTER, STARTER_INFOS } from '../shared/starter'
import type { ClientMsg, ClubInfo, ListPlayer, ServerMsg, Settings } from '../shared/types'
import {
  MAX_MESSAGE, MAX_UPLOAD, cleanText, STARTER_NAME, TOKEN, Room as Core, allowMessage, cleanSettings, createRoom, newBucket, parseMsg, readList,
  type Bucket, type RoomState,
} from './room-core'

export interface Env {
  ROOMS: DurableObjectNamespace<Room>
  GROUPS: DurableObjectNamespace<Group>
  ASSETS: Fetcher
}

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CODE = new RegExp(`^[${ALPHABET}]{5}$`)
const MAX_SOCKETS = 30
const EMPTY_MS = 60 * 24 * 3600_000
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

function newCode(length = 5): string {
  let code = ''
  while (code.length < length) {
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

/** A new group of friends. Its code is the only key to its history, the browser that made it is the only one that may change it. */
async function groupsRoute(req: Request, env: Env): Promise<Response> {
  const body = await readBody(req, MAX_MESSAGE)
  if (body instanceof Response) return body
  const name = cleanText(body.name, 24)
  if (!name) return refuse('Give the group a name.', 400)
  if (typeof body.token !== 'string' || !TOKEN.test(body.token)) return refuse('Bad token.', 400)
  const hash = await hashToken(body.token)
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode(8)
    if (await env.GROUPS.getByName(code).create(code, name, hash)) return json({ code, name })
  }
  return refuse('No free group code, try again.', 503)
}
async function groupRoute(req: Request, group: DurableObjectStub<Group>): Promise<Response> {
  if (req.method === 'GET') { const view = await group.view(); return view ? json(view) : refuse('No group has this code.', 404) }
  if (req.method !== 'POST') return refuse('Method not allowed.', 405)
  const body = await readBody(req, MAX_MESSAGE)
  if (body instanceof Response) return body
  if (typeof body.token !== 'string' || !TOKEN.test(body.token)) return refuse('Bad token.', 400)
  const hash = await hashToken(body.token), text = (x: unknown) => cleanText(x, 40)
  const change = body.do === 'merge' ? { do: 'merge' as const, from: text(body.from), to: text(body.to) } : body.do === 'forget' ? { do: 'forget' as const, id: text(body.id) } : body.do === 'delete' ? { do: 'delete' as const } : null
  if (!change) return refuse('Bad request.', 400)
  const out = await group.change(hash, change)
  return 'error' in out ? refuse(out.error, out.status) : json(out)
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url)
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
    if (pathname === '/api/rooms') return req.method === 'POST' ? createRoute(req, env) : refuse('Method not allowed.', 405)
    if (pathname === '/api/groups') return req.method === 'POST' ? groupsRoute(req, env) : refuse('Method not allowed.', 405)
    const friends = /^\/api\/groups\/([A-Za-z0-9]{8})$/.exec(pathname)?.[1]!.toUpperCase()
    if (friends) return GROUP_CODE.test(friends) ? groupRoute(req, env.GROUPS.getByName(friends)) : refuse('Not found.', 404)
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
    const group = msg.t === 'group' && msg.code ? await this.ctx.blockConcurrencyWhile(() => this.env.GROUPS.getByName(msg.code!).title().catch(() => null)) : undefined
    const { seat, watcher } = this.who(ws)
    const out = core.handle(seat, watcher, msg, now, hash, group)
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
    await this.keep(now)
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
    await this.keep(now)
  }

  private keeping = false
  /** Hands a finished game to the friends' group. If that fails, the next message or alarm tries again; the group takes each game once. */
  private async keep(now: number) {
    const due = this.keeping ? null : this.core?.toKeep(now)
    if (!due) return
    this.keeping = true
    try {
      const state = this.core!.s, there = await this.env.GROUPS.getByName(due.code).add(due.game)
      if (state.gameId !== due.game.id || state.group?.code !== due.code) return
      if (there) state.kept = true; else state.group = null   // the group was deleted
      await this.save(Date.now())
      this.broadcast(Date.now())
    } catch (e) { console.error('history', String(e)) } finally { this.keeping = false }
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

interface GroupState { code: string; name: string; owner: string; since: number }
/** The games of one group of friends: names that were typed, prices and results. No pictures, addresses or accounts. */
export class Group extends DurableObject<Env> {
  private get(): Promise<GroupState | undefined> { return this.ctx.storage.get<GroupState>('group') }
  private async games(): Promise<Map<string, PastGame>> { return this.ctx.storage.list<PastGame>({ prefix: 'game:' }) }
  private key = (g: PastGame) => `game:${String(g.at).padStart(15, '0')}:${g.id}`

  async create(code: string, name: string, owner: string): Promise<boolean> {
    if (await this.get()) return false
    await this.ctx.storage.put('group', { code, name, owner, since: Date.now() } satisfies GroupState)
    await this.ctx.storage.setAlarm(Date.now() + EMPTY_MS)
    return true
  }
  async title(): Promise<{ code: string; name: string } | null> { const s = await this.get(); return s ? { code: s.code, name: s.name } : null }
  async view(): Promise<GroupView | null> {
    const s = await this.get()
    return s ? { code: s.code, name: s.name, since: s.since, games: [...(await this.games()).values()].reverse() } : null
  }
  /** False = this group is gone. */
  async add(game: PastGame): Promise<boolean> {
    if (!await this.get()) return false
    const all = await this.games()
    if ([...all.values()].some(g => g.id === game.id)) return true
    // Somebody whose name was put together with another keeps the new one.
    const names = await this.ctx.storage.get<Record<string, string>>('names') ?? {}
    for (const [from, to] of Object.entries(names)) if (!together([game], from, to)) [game] = mergeNames([game], from, to) as [PastGame]
    await this.ctx.storage.put(this.key(game), game)
    const old = [...all.keys()].slice(0, Math.max(0, all.size + 1 - MAX_GAMES))
    if (old.length) await this.ctx.storage.delete(old)
    return true
  }
  async change(hash: string, c: { do: 'merge'; from: string; to: string } | { do: 'forget'; id: string } | { do: 'delete' }): Promise<GroupView | { gone: true } | { error: string; status: number }> {
    const s = await this.get()
    if (!s) return { error: 'No group has this code.', status: 404 }
    if (s.owner !== hash) return { error: 'Only who made the group can change it.', status: 403 }
    if (c.do === 'delete') { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); return { gone: true } }
    const all = await this.games()
    if (c.do === 'forget') { await this.ctx.storage.delete([...all].filter(([, g]) => g.id === c.id).map(([k]) => k)); return (await this.view())! }
    const games = [...all.values()], known = (n: string) => games.some(g => g.teams.some(t => !t.bot && same(t.name, n)))
    if (!known(c.from) || !known(c.to) || same(c.from, c.to)) return { error: 'Pick two different names.', status: 400 }
    if (together(games, c.from, c.to)) return { error: `${c.from} and ${c.to} played in the same game, so they are two people.`, status: 400 }
    const names = await this.ctx.storage.get<Record<string, string>>('names') ?? {}
    for (const [k, v] of Object.entries(names)) if (same(v, c.from)) names[k] = c.to
    delete names[c.to.toLowerCase()]
    names[c.from.toLowerCase()] = c.to
    await this.ctx.storage.put('names', names)
    const merged = mergeNames(games, c.from, c.to)
    for (const part of chunks([...all.keys()].map((k, i) => [k, merged[i]!] as const), 128)) await this.ctx.storage.put(Object.fromEntries(part))
    return (await this.view())!
  }
  /** A group that never played a game goes away. */
  override async alarm(): Promise<void> {
    if (!(await this.games()).size) await this.ctx.storage.deleteAll()
  }
}
