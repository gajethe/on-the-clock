// Pure room logic: no Cloudflare APIs, time and randomness are passed in. The rules live in shared/game.
import { clubsFor, clubsOf, gameProblems, headStarts, startMoney } from '../shared/clubs'
import type { Rng } from '../shared/draw'
import { act, newGame, nextAt, pause, resume, skipIfReady, tick, viewGame } from '../shared/game'
import { canChange, change, optionsFor } from '../shared/options'
import { GROUP_CODE, pastGame, type PastGame } from '../shared/history'
import { checkClub, checkPlayer } from '../shared/importer'
import { STARTER, STARTER_INFOS } from '../shared/starter'
import {
  DEFAULT_SETTINGS, MAX_TEAMS, PROTOCOL, THEME_IDS, MAX_LIST, MAX_MANAGERS, PLACES, POSITIONS, REACTIONS, SCENARIOS,
  type Action, type ClientMsg, type ClubInfo, type ClubView, type GameState, type ListPlayer, type OptionRow, type Place, type Position, type Slot, type RoomView, type Seat, type Settings,
} from '../shared/types'

export const MAX_MESSAGE = 4 * 1024
export const MAX_UPLOAD = 6 * 1024 * 1024
export const HOST_AWAY_MS = 60_000
export const TTL_MS = 24 * 3600_000
export const STARTER_NAME = `${STARTER.length} players, December 2026`
const BOT_NAMES = ['Night Owls', 'Bus Drivers', 'Tin Roofs', 'Noodle Kings', 'Lamplighters', 'Couch City', 'Mudhens', 'Pickle Park']
export const TOKEN = /^[A-Za-z0-9_-]{16,64}$/

export interface SeatRec extends Seat {
  tokenHash?: string
  awaySince: number | null
}
export interface RoomState {
  code: string
  status: 'lobby' | 'playing'
  owner: string
  seats: SeatRec[]           // paddle 0 = the owner who only hosts
  settings: Settings
  list: { name: string; count: number; photos: number }
  game: GameState | null
  autoPaused: boolean        // the game stopped itself because nobody was there
  there: boolean             // somebody who has to play was online at the last look
  group?: { code: string; name: string } | null
  gameId?: string            // of the running game, for the history
  kept?: boolean             // the group has it
  nextId: number
  lastMsgAt: number
}
export interface Outcome {
  seat: string | null        // the seat of the sending socket from now on
  changed: boolean           // everyone needs a new view
  error?: string
  options?: { slot: Slot; players: OptionRow[] }
  react?: { from: string; emoji: string }
  detach?: string            // every socket on this seat becomes a watcher
}

// ---------- input ----------
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

export function cleanText(x: unknown, max: number): string {
  if (typeof x !== 'string') return ''
  const flat = x.replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, '').trim()
  return [...flat].slice(0, max).join('').trim()
}

export function cleanSettings(x: unknown): Settings | null {
  if (!isObj(x)) return null
  const { mode, budget, lastFee, studySec, showLast, bidSec, breakSec, tap, sealedFinal, host, scenario, resale, maxSales, minSales, sellSec = 20, perPosition, cards, sameCards, balance, judge, bench = 0, tax = false, showMoney = false, theme = 'mix', teams = [], winner = 'playoffs', deals = 2 } = x
  const whole = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi
  const step = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi && (v as number) % 2 === 0
  const one = (v: unknown, of: unknown[]) => of.includes(v)
  if (!one(mode, ['classic', 'nailbiter']) || !one(scenario, [...SCENARIOS]) || !step(budget, scenario === 'blank' ? 60 : -200, 1000) || !step(lastFee, 2, 20)) return null
  if (!one(studySec, [0, 60, 180, 300, 600]) || !one(bidSec, [15, 20, 30, 45, 60]) || !one(breakSec, [5, 10, 20, 30])) return null
  if (typeof showLast !== 'boolean' || typeof sealedFinal !== 'boolean' || !one(tap, ['instant', 'hold']) || !one(host, ['computer', 'owner'])) return null
  if (!(whole(resale, 50, 150) && (resale as number) % 5 === 0) || !whole(maxSales, 0, 12) || !whole(minSales, 0, 5) || !one(sellSec, [15, 20, 30, 45, 60]) || !whole(perPosition, 0, 4)) return null
  if (!one(cards, ['off', 'start', 'both']) || typeof sameCards !== 'boolean' || typeof balance !== 'boolean' || !one(judge, ['best', 'improved'])) return null
  if (!one(bench, [0, 3, 5]) || typeof showMoney !== 'boolean' || typeof tax !== 'boolean') return null
  if (!one(winner, ['playoffs', 'score']) || !whole(deals, 0, 4)) return null
  if (!one(theme, [...THEME_IDS]) || !Array.isArray(teams) || teams.length > MAX_TEAMS || !teams.every(t => typeof t === 'string' && t.length > 0 && t.length <= 40)) return null
  return { mode, theme, teams: [...new Set(teams)], scenario, budget, lastFee, studySec, showLast, bidSec, breakSec, tap, sealedFinal, host, resale, maxSales, minSales, sellSec, perPosition, cards, sameCards, balance, judge, bench, tax, showMoney, winner, deals } as Settings
}

const isPosition = (x: unknown): x is Position => (POSITIONS as readonly unknown[]).includes(x)
const isPlaceName = (x: unknown): x is Place => (PLACES as readonly unknown[]).includes(x)

function cleanAction(x: unknown): Action | null {
  if (!isObj(x)) return null
  switch (x.type) {
    case 'bid': return Number.isSafeInteger(x.amount) ? { type: 'bid', amount: x.amount as number } : null
    case 'vote': return typeof x.managerId === 'string' && x.managerId.length <= 40 ? { type: 'vote', managerId: x.managerId } : null
    case 'sell': return typeof x.playerId === 'string' && x.playerId.length <= 40 && typeof x.on === 'boolean' ? { type: 'sell', playerId: x.playerId, on: x.on } : null
    // A page from before the bench option went blind sends the name of a bench player, or null.
    case 'decide': return typeof x.sell === 'boolean' && (typeof x.use === 'boolean' || x.use === null || typeof x.use === 'string') ? { type: 'decide', sell: x.sell, use: !!x.use } : null
    case 'pick': return x.playerId === null || (typeof x.playerId === 'string' && x.playerId.length < 40) ? { type: 'pick', playerId: x.playerId } : null
    case 'keep': return typeof x.on === 'boolean' ? { type: 'keep', on: x.on } : null
    case 'sub': return isPlaceName(x.place) && isPosition(x.slot) ? { type: 'sub', place: x.place, slot: x.slot } : null
    case 'haggle': return isId(x.playerId) && Number.isSafeInteger(x.price) ? { type: 'haggle', playerId: x.playerId, price: x.price as number } : null
    case 'land': return isId(x.playerId) && isId(x.out) ? { type: 'land', playerId: x.playerId, out: x.out } : null
    case 'offer': return isId(x.to) && isId(x.give) && isId(x.get) && Number.isSafeInteger(x.cash) ? { type: 'offer', to: x.to, give: x.give, get: x.get, cash: x.cash as number } : null
    case 'answer': return Number.isSafeInteger(x.id) && typeof x.yes === 'boolean' ? { type: 'answer', id: x.id as number, yes: x.yes } : null
    case 'skip': case 'pass': case 'claim': case 'ready': case 'next': case 'pause': case 'resume': return { type: x.type }
    default: return null
  }
}

const isSlot = (x: unknown): x is Slot => isPosition(x) || isPlaceName(x)
const isId = (x: unknown): x is string => typeof x === 'string' && x.length <= 40
/** A player typed into a running game: his picture can only be a link. */
function typed(x: unknown): ListPlayer | null { const p = checkPlayer(x); return typeof p === 'string' || p.photo?.startsWith('data:') ? null : p }

/** Shape check of a raw frame. Settings are checked in handle. */
export function parseMsg(raw: unknown): ClientMsg | null {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGE) return null
  let m: unknown
  try { m = JSON.parse(raw) } catch { return null }
  if (!isObj(m)) return null
  switch (m.t) {
    case 'join': return typeof m.token === 'string' && TOKEN.test(m.token) && typeof m.name === 'string' ? m as ClientMsg : null
    case 'watch': case 'leave': case 'start': case 'again': case 'addBot': return m as ClientMsg
    case 'settings': return isObj(m.settings) ? m as ClientMsg : null
    case 'group': return m.code === null || (typeof m.code === 'string' && GROUP_CODE.test(m.code)) ? { t: 'group', code: m.code } : null
    case 'club': return typeof m.seat === 'string' && typeof m.club === 'string' && m.club.length <= 40 ? m as ClientMsg : null
    case 'extra': return typeof m.seat === 'string' && Number.isInteger(m.money) ? m as ClientMsg : null
    case 'kick': return typeof m.seat === 'string' ? m as ClientMsg : null
    case 'options': return isSlot(m.slot) ? { t: 'options', slot: m.slot } : null
    case 'redraw': return m.slot === null || isSlot(m.slot) ? { t: 'redraw', slot: m.slot } : null
    case 'swap': return typeof m.playerId === 'string' && m.playerId.length <= 40 && (m.to === null || Number.isSafeInteger(m.to)) ? { t: 'swap', playerId: m.playerId, to: m.to as number | null } : null
    case 'edit': { const player = typed(m.player); return isId(m.playerId) && player ? { t: 'edit', playerId: m.playerId, player } : null }
    case 'add': {
      const player = m.player === undefined ? undefined : typed(m.player)
      return isSlot(m.slot) && player !== null && (m.to === null || Number.isSafeInteger(m.to)) ? { t: 'add', slot: m.slot, to: m.to as number | null, ...(player && { player }) } : null
    }
    case 'drop': return isId(m.playerId) ? { t: 'drop', playerId: m.playerId } : null
    case 'act': { const action = cleanAction(m.action); return action ? { t: 'act', action } : null }
    case 'react': return (REACTIONS as readonly unknown[]).includes(m.emoji) ? m as ClientMsg : null
    default: return null
  }
}

/** The body of a list upload, every field checked. */
export function readList(x: Record<string, unknown>): { name: string; players: ListPlayer[]; clubs: ClubInfo[] } | { error: string } {
  if (!Array.isArray(x.players) || !x.players.length) return { error: 'The list has no players.' }
  if (x.players.length > MAX_LIST) return { error: `A list holds at most ${MAX_LIST} players.` }
  const players: ListPlayer[] = []
  for (const [i, raw] of x.players.entries()) {
    const p = checkPlayer(raw)
    if (typeof p === 'string') return { error: `Player ${i + 1}: ${p}` }
    players.push(p)
  }
  return { name: cleanText(x.name, 40) || 'My players', players, clubs: (Array.isArray(x.clubs) ? x.clubs.slice(0, 60) : []).map(checkClub).filter(c => c !== null) }
}

export interface Bucket { from: number; n: number }
export const newBucket = (): Bucket => ({ from: 0, n: 0 })
/** 10 messages a second per socket. */
export function allowMessage(b: Bucket, now: number): boolean {
  if (now - b.from >= 1000) { b.from = now; b.n = 0 }
  return ++b.n <= 10
}

export function createRoom(code: string, now: number, settings: Settings = DEFAULT_SETTINGS): RoomState {
  return {
    code, status: 'lobby', owner: '', seats: [], settings,
    list: { name: STARTER_NAME, count: STARTER.length, photos: 0 },
    game: null, autoPaused: false, there: false, nextId: 1, lastMsgAt: now,
  }
}

export class Room {
  constructor(public s: RoomState, private rng: Rng, public players: ListPlayer[] = STARTER, public infos: ClubInfo[] = STARTER_INFOS) {
    // A room from before the bench existed.
    s.settings = { ...DEFAULT_SETTINGS, ...s.settings }
    if (s.game) {
      s.game.settings = { ...DEFAULT_SETTINGS, ...s.game.settings }
      for (const m of s.game.managers) { m.subs ??= {}; m.keep ??= false; m.cover ??= {}; m.head ??= 0; m.deals ??= [] }
      s.game.season ??= null; s.game.window ??= null; s.game.reserve ??= []
      s.game.sale ??= null; s.game.fresh ??= []; s.game.cardsAt ??= []
      if (s.game.sale) { const x = s.game.sale; x.lots ??= []; x.picking ??= false; x.picks ??= {}; x.want ??= {}; x.out ??= []; x.gone ??= [] }
    }
  }
  private memo: { key: string; list: ListPlayer[]; clubs: ClubView[]; problems: string[]; money: number[]; heads: number[] } | null = null

  // ---------- messages ----------
  /** `tokenHash` is required for 'join'; the raw token is never looked at here. `group` is what the server found for a 'group' message. */
  handle(from: string | null, watcher: string, msg: ClientMsg, now: number, tokenHash?: string, group?: { code: string; name: string } | null): Outcome {
    const s = this.s
    s.lastMsgAt = now
    const me = s.seats.find(x => x.id === from)
    const out: Outcome = { seat: me?.id ?? null, changed: false }
    const fail = (error: string) => { out.error = error; return out }
    const changed = () => { out.changed = true; return out }

    switch (msg.t) {
      case 'join': {
        if (!tokenHash) return fail('Bad token.')
        let seat = s.seats.find(x => x.tokenHash === tokenHash)
        if (me && me !== seat) return fail('You already have a seat.')
        if (seat) {
          if (s.status === 'lobby') seat.name = this.freeName(cleanText(msg.name, 16) || seat.name, seat)
        } else {
          if (s.status !== 'lobby') return fail('The auction has already started. You can watch.')
          const owns = !s.seats.some(x => x.id === s.owner), hosts = owns && s.settings.host === 'owner'
          const paddle = hosts ? 0 : this.freePaddle()
          if (!paddle && !hosts) return fail('All seats are taken. You can watch.')
          seat = { id: `s${s.nextId++}`, name: this.freeName(cleanText(msg.name, 16)), paddle, bot: false, connected: true, tokenHash, awaySince: null, extra: 0 }
          if (owns) s.owner = seat.id
          s.seats.push(seat)
          this.dress()
        }
        out.seat = seat.id
        return changed()
      }
      case 'watch':
        out.seat = null
        return changed()
      case 'react':
        if (!me) return fail('Take a seat to react.')
        out.react = { from: me.id, emoji: msg.emoji }
        return out
      case 'act': {
        const g = s.game
        if (s.status !== 'playing' || !g) return fail('No auction is running.')
        const a = msg.action, who = me?.id ?? watcher
        if (a.type === 'ready' && !g.managers.some(m => m.id === who)) return fail('Take a seat first.')
        // A hammer that is due falls first, and everybody hears of it even if this move is refused.
        out.changed = tick(g, now, this.rng)
        const error = act(g, who, a, now, this.rng, !!me && me.id === s.owner)
        if (error) return fail(error)
        if (a.type === 'pause' || a.type === 'resume') s.autoPaused = false
        return changed()
      }
      case 'leave':
        if (!me) return fail('Take a seat first.')
        out.seat = null
        out.detach = me.id
        if (s.status === 'lobby') this.remove(me.id)
        return changed()
    }

    if (!me) return fail('Take a seat first.')
    if (msg.t === 'club') {
      const seat = s.seats.find(x => x.id === msg.seat)
      if (s.status !== 'lobby') return fail('Only possible in the lobby.')
      if (!seat || (me.id !== s.owner && seat !== me)) return fail('You can only choose your own team.')
      if (!this.look().clubs.some(c => c.name === msg.club)) return fail('This team is not in the player list.')
      seat.club = msg.club
      return changed()
    }
    if (me.id !== s.owner) return fail('Only the room owner can do that.')
    if (msg.t === 'options' || msg.t === 'redraw' || msg.t === 'swap' || msg.t === 'edit' || msg.t === 'add' || msg.t === 'drop') {
      const g = s.game
      if (s.status !== 'playing' || !g || !canChange(g)) return fail('The options can only change before the first player.')
      if (msg.t === 'options') { out.options = { slot: msg.slot, players: optionsFor(g, this.players, msg.slot) }; return out }
      const error = change(g, msg.t === 'redraw' ? { slot: msg.slot } : msg.t === 'add' ? { add: msg.slot, to: msg.to, ...(msg.player && { player: msg.player }) } : msg.t === 'drop' ? { drop: msg.playerId } : msg.t === 'edit' ? { playerId: msg.playerId, player: msg.player } : { playerId: msg.playerId, to: msg.to }, this.players, now, this.rng)
      if (error) return fail(error)
      return changed()
    }
    if (msg.t === 'again') {
      if (s.game?.phase !== 'done') return fail('The auction is not over.')
      s.status = 'lobby'
      s.game = null
      return changed()
    }
    if (msg.t === 'group' && (s.status === 'lobby' || s.game?.phase === 'done')) {
      if (msg.code && !group) return fail('No group has this code.')
      s.group = msg.code ? group! : null
      s.kept = false
      return changed()
    }
    if (s.status !== 'lobby') return fail('Only possible in the lobby.')

    switch (msg.t) {
      case 'settings': {
        const settings = cleanSettings(msg.settings)
        if (!settings) return fail('Bad settings.')
        if (settings.host === 'owner') me.paddle = 0
        else if (me.paddle === 0) {
          const paddle = this.freePaddle()
          if (!paddle) return fail('All four places are taken. Remove one player before you play yourself.')
          me.paddle = paddle
        }
        const before = s.settings.scenario
        s.settings = settings
        if (before !== settings.scenario) for (const x of s.seats) { delete x.club; x.extra = 0 }
        this.dress()
        return changed()
      }
      case 'addBot': {
        const paddle = this.freePaddle()
        if (!paddle) return fail('All seats are taken.')
        const names = BOT_NAMES.filter(n => !s.seats.some(x => x.name === n))
        const name = this.freeName(names[Math.floor(this.rng() * names.length)]!)
        s.seats.push({ id: `s${s.nextId++}`, name, paddle, bot: true, connected: true, awaySince: null, extra: 0 })
        this.dress()
        return changed()
      }
      case 'extra': {
        const seat = s.seats.find(x => x.id === msg.seat)
        if (!seat || Math.abs(msg.money) > 200 || msg.money % 2) return fail('Bad amount.')
        seat.extra = msg.money
        return changed()
      }
      case 'kick':
        if (msg.seat === me.id || !s.seats.some(x => x.id === msg.seat)) return fail('No such seat to remove.')
        this.remove(msg.seat)
        out.detach = msg.seat
        return changed()
      case 'start': {
        const managers = this.managers()
        if (managers.length < 2) return fail('At least 2 players are needed.')
        const problems = this.look().problems
        if (problems.length) return fail(`${s.settings.scenario === 'blank' ? 'Too few players' : 'Not ready yet'}. ${problems.join('. ')}.`)
        const who = [...managers].sort((a, b) => a.paddle - b.paddle).map(({ id, name, paddle, bot, club, extra }) => ({ id, name, paddle, bot, extra, ...(club && { club }) }))
        s.game = newGame(who, this.players, { ...s.settings }, now, this.rng, this.infos)
        s.status = 'playing'
        s.gameId = `${s.code}-${now}`
        s.kept = false
        s.autoPaused = false
        s.there = true
        return changed()
      }
      default:
        return fail('Unknown message.')
    }
  }

  /** Replaces the list. Returns an error, or null. */
  setList(tokenHash: string, name: string, players: ListPlayer[], photos: number, now: number, infos: ClubInfo[] = []): string | null {
    const error = this.mayUpload(tokenHash)
    if (error) return error
    this.players = players
    this.infos = infos
    const clubs = this.look().clubs
    for (const x of this.s.seats) if (x.club && !clubs.some(c => c.name === x.club)) delete x.club
    this.dress()
    this.s.list = { name, count: players.length, photos }
    this.s.lastMsgAt = now
    return null
  }
  mayUpload(tokenHash: string): string | null {
    const me = this.s.seats.find(x => x.tokenHash === tokenHash)
    if (!me || me.id !== this.s.owner) return 'Only the room owner can change the player list.'
    return this.s.status === 'lobby' ? null : 'The list can only change in the lobby.'
  }

  // ---------- presence and time ----------
  /** `online` = seat ids with at least one open socket. Returns true if something changed. */
  presence(online: ReadonlySet<string>, now: number): boolean {
    const s = this.s, g = s.game
    let changed = false
    for (const x of s.seats) {
      if (x.bot) continue
      const is = online.has(x.id)
      if (is === x.connected) continue
      x.connected = is
      x.awaySince = is ? null : now
      changed = true
    }
    if (!g) return changed
    const people = g.managers.filter(m => !m.bot)
    // With only computers bidding, the person hosting counts.
    const there = people.length ? people.some(m => online.has(m.id)) : online.size > 0
    if (there !== s.there) {
      s.there = there
      if (!there && g.pausedAt === null && g.phase !== 'done') { pause(g, now); s.autoPaused = true; changed = true }
      else if (there && s.autoPaused) { resume(g, now); s.autoPaused = false; changed = true }
    }
    // A selling round can lead straight into the next one: the phase is the same, the game is not.
    return skipIfReady(g, online, now, this.rng) || changed
  }

  nextWake(now: number): number {
    const s = this.s
    const at = [s.lastMsgAt + TTL_MS]
    const heir = this.heirAt()
    if (heir !== null) at.push(heir)
    const next = s.game && nextAt(s.game)
    if (next !== null) at.push(next)
    return Math.max(now + 20, Math.min(...at))
  }

  tick(now: number): { changed: boolean; deleted?: boolean } {
    const s = this.s
    if (now >= s.lastMsgAt + TTL_MS) return { changed: false, deleted: true }
    let changed = false
    const heir = this.heirAt()
    if (heir !== null && now >= heir) {
      s.owner = this.heirs()[0]!.id
      changed = true
    }
    if (s.game && tick(s.game, now, this.rng)) changed = true
    return { changed }
  }

  /** The finished game that the group does not have yet. */
  toKeep(now: number): { code: string; game: PastGame } | null {
    const s = this.s
    if (!s.group || s.kept || !s.gameId || !s.game) return null
    const game = pastGame(s.game, s.gameId, now)
    return game && { code: s.group.code, game }
  }

  // ---------- view ----------
  view(you: string | null, watcherId: string, watchers: number, now: number): RoomView {
    const s = this.s
    const me = s.seats.some(x => x.id === you) ? you : null, look = s.status === 'lobby' ? this.look() : null
    return {
      protocol: PROTOCOL, code: s.code, you: me, watcherId, owner: s.owner, status: s.status,
      seats: s.seats.map(({ id, name, paddle, bot, connected, club, extra }) => ({ id, name, paddle, bot, connected, extra, ...(club && { club }) })),
      watchers, settings: s.settings, list: s.list,
      group: s.group ? { name: s.group.name, code: me ? s.group.code : null } : null, kept: !!s.kept,
      clubs: look?.clubs ?? [], money: look?.money ?? [], heads: look?.heads ?? [], listProblems: look?.problems ?? [],
      game: s.game && viewGame(s.game, me ?? watcherId), serverNow: now,
    }
  }

  // ---------- internals ----------
  /** What the lobby shows about clubs and money. Only worked out again when something it depends on changed. */
  private look() {
    const s = this.s, who = this.managers().sort((a, b) => a.paddle - b.paddle)
    const key = JSON.stringify([s.settings, who.map(w => [w.id, w.name, w.club, w.extra])])
    if (this.memo?.key !== key || this.memo.list !== this.players) this.memo = {
      key, list: this.players, clubs: clubsOf(this.players, s.settings, this.infos),
      problems: gameProblems(this.players, who, s.settings), money: startMoney(who, this.players, s.settings, this.infos), heads: headStarts(who, this.players, s.settings, this.infos),
    }
    return this.memo
  }
  /** Gives everybody without a club the one the scenario has in mind. */
  private dress() {
    const s = this.s, who = this.managers().sort((a, b) => a.paddle - b.paddle)
    if (s.settings.scenario === 'blank' || who.every(w => w.club)) return
    const plan = clubsFor(s.settings.scenario, clubsOf(this.players, s.settings), MAX_MANAGERS)
    const same = plan[0] !== undefined && plan[0] === plan[1]
    for (const w of who) if (!w.club) {
      const club = plan.find(c => c !== undefined && (same || !who.some(x => x.club === c)))
      if (club) w.club = club
    }
  }
  private managers() { return this.s.seats.filter(x => x.paddle > 0) }
  private freePaddle(): number {
    for (let p = 1; p <= MAX_MANAGERS; p++) if (!this.s.seats.some(x => x.paddle === p)) return p
    return 0
  }
  private heirs() { return this.s.seats.filter(x => !x.bot && x.connected && x.id !== this.s.owner) }

  /** When the owner may be replaced, or null. */
  private heirAt(): number | null {
    const s = this.s
    if (s.settings.host !== 'computer') return null
    const owner = s.seats.find(x => x.id === s.owner)
    if (!owner || owner.connected || owner.awaySince === null || !this.heirs().length) return null
    return owner.awaySince + HOST_AWAY_MS
  }

  private remove(id: string) {
    const s = this.s
    s.seats = s.seats.filter(x => x.id !== id)
    if (s.owner !== id) return
    const humans = s.seats.filter(x => !x.bot)
    const next = humans.find(x => x.connected) ?? humans[0]
    s.owner = next?.id ?? ''
    if (next && s.settings.host === 'owner') next.paddle = 0
  }

  private freeName(wanted: string, self?: SeatRec): string {
    const base = wanted || 'New manager'
    const taken = new Set(this.s.seats.filter(x => x !== self).map(x => x.name.toLowerCase()))
    let name = base
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = [...base].slice(0, 15 - String(n).length).join('') + ' ' + n
    return name
  }
}
