import { GROUP_CODE, type GroupView } from '../shared/history'
import type { ClientMsg, ClubInfo, ListPlayer, ServerMsg } from '../shared/types'
import { hasJoined, loadName, token } from './lib'
import type { Saved } from './store'

export type Status = 'connecting' | 'open' | 'reconnecting'

export class SocketRoom {
  private ws: WebSocket | null = null
  private tries = 0
  private dead = false
  private seen = false
  private ping: ReturnType<typeof setInterval> | undefined
  private retry: ReturnType<typeof setTimeout> | undefined
  constructor(private code: string, private onMsg: (m: ServerMsg) => void, private onStatus: (s: Status) => void) {
    this.open()
    addEventListener('online', this.wake)
    document.addEventListener('visibilitychange', this.wake)
  }

  private wake = () => {
    if (this.dead || document.hidden) return
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send('ping')
    else if (this.retry) { clearTimeout(this.retry); this.retry = undefined; this.open() }
  }

  private open() {
    if (this.dead) return
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/rooms/${this.code}/ws`)
    this.ws = ws
    ws.onopen = () => {
      this.tries = 0
      this.seen = false
      this.onStatus('open')
      const name = loadName()
      this.send(hasJoined(this.code) && name ? { t: 'join', token: token(), name } : { t: 'watch' })
      this.ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), 25000)
    }
    ws.onmessage = e => {
      if (typeof e.data !== 'string' || e.data === 'pong') return
      let msg: ServerMsg
      try { msg = JSON.parse(e.data) } catch { return }
      if (msg.t === 'room') this.seen = true
      else if (msg.t === 'error' && !this.seen) this.send({ t: 'watch' })
      this.onMsg(msg)
      if (msg.t === 'gone') this.close()
    }
    ws.onclose = () => {
      clearInterval(this.ping)
      if (this.dead) return
      this.onStatus('reconnecting')
      this.retry = setTimeout(() => { this.retry = undefined; this.open() }, Math.min(10000, 500 * 2 ** this.tries++) * (.7 + Math.random() * .6))
    }
  }

  send(msg: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg))
  }
  close() {
    this.dead = true
    clearInterval(this.ping)
    clearTimeout(this.retry)
    removeEventListener('online', this.wake)
    document.removeEventListener('visibilitychange', this.wake)
    this.ws?.close()
  }
}

const OFFLINE = 'Could not reach the server. Check your connection and try again.'
async function post(path: string, body: unknown): Promise<{ data: Record<string, unknown> } | { error: string }> {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json() as Record<string, unknown>
    if (res.ok) return { data }
    return { error: typeof data.error === 'string' ? data.error : OFFLINE }
  } catch { return { error: OFFLINE } }
}
export async function createRoom(): Promise<{ code: string } | { error: string }> {
  const r = await post('/api/rooms', {})
  if ('error' in r) return r
  const code = r.data.code
  return typeof code === 'string' && /^[A-Z0-9]{5}$/.test(code) ? { code } : { error: OFFLINE }
}
export async function createGroup(name: string): Promise<{ code: string; name: string } | { error: string }> {
  const r = await post('/api/groups', { name, token: token() })
  if ('error' in r) return r
  const { code, name: n } = r.data
  return typeof code === 'string' && GROUP_CODE.test(code) && typeof n === 'string' ? { code, name: n } : { error: OFFLINE }
}
/** Null = there is no such group. */
export async function loadGroup(code: string): Promise<GroupView | null | { error: string }> {
  try {
    const res = await fetch(`/api/groups/${code}`)
    if (res.status === 404) return null
    return res.ok ? await res.json() as GroupView : { error: OFFLINE }
  } catch { return { error: OFFLINE } }
}
export async function changeGroup(code: string, change: { do: 'merge'; from: string; to: string } | { do: 'forget'; id: string } | { do: 'delete' }): Promise<GroupView | { gone: true } | { error: string }> {
  const r = await post(`/api/groups/${code}`, { ...change, token: token() })
  return 'error' in r ? r as { error: string } : r.data as unknown as GroupView | { gone: true }
}
export async function sendList(code: string, body: { name: string; players: ListPlayer[]; clubs: ClubInfo[] } | { starter: true }): Promise<string | null> {
  const r = await post(`/api/rooms/${code}/list`, { token: token(), ...body })
  return 'error' in r ? r.error : null
}
/** The list in the room, with its photos. `mine` = what this browser has: a photo it knows is not loaded again. */
export async function fetchList(code: string, mine: readonly ListPlayer[]): Promise<Saved | null> {
  const r = await post(`/api/rooms/${code}/list`, { token: token(), read: true })
  if ('error' in r || !Array.isArray(r.data.players)) return null
  const list = r.data as unknown as Saved, key = (p: ListPlayer) => `${p.name}|${p.club}`, had = new Map(mine.map(p => [key(p), p.photo]))
  const players = [...list.players], todo = players.map((_, i) => i).filter(i => players[i]!.photo?.startsWith('/'))
  const job = async () => {
    for (let i = todo.pop(); i !== undefined; i = todo.pop()) {
      const { photo, ...p } = players[i]!, own = had.get(key(p)), src = own?.startsWith('data:') ? own : await asData(photo!)
      players[i] = src ? { ...p, photo: src } : p
    }
  }
  await Promise.all(Array.from({ length: 6 }, job))
  return { name: list.name, players, clubs: Array.isArray(list.clubs) ? list.clubs : [] }
}
async function asData(url: string): Promise<string | null> {
  try {
    const blob = await (await fetch(url)).blob()
    return await new Promise(done => { const r = new FileReader(); r.onload = () => done(typeof r.result === 'string' ? r.result : null); r.onerror = () => done(null); r.readAsDataURL(blob) })
  } catch { return null }
}
