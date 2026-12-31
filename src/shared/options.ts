// The room owner changes who is on offer, before the first player. There are never fewer options than the game needs.
import { goodsFor, marketOf, plain, plays } from './clubs'
import { academy, CALLUP, benchPool, CHEAP, pickFor, pickGood, pickLast, shuffle, type Rated, type Rng } from './draw'
import { drawAll, price, tick, withClubs } from './game'
import { LEGENDS } from './legends'
import { goodFor, themed } from './themes'
import { isPlace, type GameState, type ListPlayer, type OptionRow, type Player, type Slot } from './types'
import { promise, strength, ranked } from './value'

/** Everybody gets at least this long to look at the new names. */
const LOOK = 30_000
/** No position has more players on sale than this. */
export const MOST = 8
const keys = (p: { name: string }) => [plain(p.name)]
const onOffer = (g: GameState) => g.players.filter(p => !p.owner)
const market = (g: GameState, list: readonly ListPlayer[]) => withClubs(g) ? marketOf(ranked(list), g.managers.map(m => m.club!)) : themed(marketOf(ranked(list), []), g.settings)

/** In a team story the options stay secret until their round, so nobody changes them. */
export const canChange = (g: Pick<GameState, 'phase' | 'results' | 'returned' | 'settings'> & { round: unknown }) =>
  !g.round && !g.results.length && !g.returned.length && g.phase === 'study' && g.settings.scenario === 'blank'

/** Who could come in for this position: not in the draw yet, not at one of the clubs in play. `at` is his place in the room's list. */
function pool(g: GameState, list: readonly ListPlayer[], slot: Slot): (Rated & { at: number })[] {
  const taken = new Set(onOffer(g).flatMap(keys)), all = market(g, list), at = new Map([...ranked(list), ...LEGENDS].map((p, i) => [p, i]))
  return ranked(all).map((p, i) => ({ p, s: strength(p), at: at.get(all[i]!)! })).filter(x => plays(x.p, slot) && !keys(x.p).some(k => taken.has(k)))
}
export function optionsFor(g: GameState, list: readonly ListPlayer[], slot: Slot): OptionRow[] {
  return pool(g, list, slot).sort((a, b) => b.p.value - a.p.value).slice(0, 300)
    .map(({ p, at }) => ({ at, name: p.name, club: p.club, colors: p.colors, age: p.age, value: p.value }))
}

const made = (x: Rated) => ({ ...x.p, strength: promise(x.p), asking: x.s, fair: 0, start: 0 })
const like = (g: GameState, id: string, rng: Rng) => { for (const m of g.managers) if (m.bot) g.taste[`${m.id}:${id}`] = .75 + rng() * .6 }
function put(g: GameState, p: Player, x: Rated, rng: Rng) {
  const next: Player = { ...made(x), id: p.id, slot: p.slot, last: p.last }
  g.players = g.players.map(y => y === p ? next : y)
  like(g, p.id, rng)
}
/** A last option must stay the one nobody wants: no better than the weakest player on sale there, or cheap. */
function weakLast(g: GameState, list: readonly ListPlayer[], p: Player, rng: Rng): boolean {
  const low = Math.min(...onOffer(g).filter(x => x.slot === p.slot && !x.last).map(x => x.asking))
  const free = pool(g, list, p.slot).filter(x => !x.p.gem)
  const cheap = free.filter(x => x.p.value < CHEAP && x.s <= low)
  if (!cheap.length && p.asking <= low) return false   // nobody better suited: he stays
  const kid = academy(p.slot)
  put(g, p, cheap.length ? pickLast(cheap, 0, rng) : { p: kid, s: Math.min(low, strength(kid)) }, rng)
  return true
}
function repair(g: GameState, list: readonly ListPlayer[], slot: Slot, rng: Rng) {
  for (const p of onOffer(g)) if (p.slot === slot && p.last && p.asking > Math.min(...onOffer(g).filter(x => x.slot === slot && !x.last).map(x => x.asking))) weakLast(g, list, p, rng)
}

/** Rated against the whole list, so that a season counts for him as for everybody. */
const rate = (list: readonly ListPlayer[], p: ListPlayer): Rated => { const x = ranked([...list.filter(x => plain(x.name) !== plain(p.name)), p]).at(-1)!; return { p: x, s: strength(x) } }
/** Somebody at random: not a cheap one, and for the bench not a star. */
function anybody(g: GameState, list: readonly ListPlayer[], slot: Slot, n: number, rng: Rng): Rated[] | null {
  const free = pool(g, list, slot), theme = goodFor(market(g, list), g.settings), good = free.filter(x => x.p.value >= CHEAP && (isPlace(slot) || theme.ok(x.p)))
  if (free.length < n) return null
  const none = { p: academy(slot), s: 0 }
  return isPlace(slot) ? pickGood(benchPool(free, onOffer(g), slot, n), none, n, rng) : pickFor(good.length >= n ? good : free, none, n, rng, theme)
}
const NOBODY = 'The player list has nobody else for this position.'

export type Change = { slot: Slot | null } | { playerId: string; to: number | null } | { playerId: string; player: ListPlayer }
  | { add: Slot; to: number | null; player?: ListPlayer } | { drop: string }
/** Draws everything again, one position again, or changes, adds or takes out one player. Returns an error, or null. */
export function change(g: GameState, a: Change, list: readonly ListPlayer[], now: number, rng: Rng): string | null {
  tick(g, g.pausedAt ?? now, rng)
  if (!canChange(g)) return 'The options can only change before the first player.'
  const goods = goodsFor(g.settings, g.managers.length), sales = (slot: Slot) => onOffer(g).filter(p => p.slot === slot && !p.last)
  /** Somebody new must not be in the game already. */
  const twice = (p: ListPlayer, but?: Player) => g.players.some(x => x !== but && !(x.last && x.club === CALLUP) && keys(x).some(k => keys(p).includes(k)))
  if ('slot' in a && a.slot === null) {
    const fresh = drawAll(list, g.managers, g.settings, rng)
    for (const p of fresh) like(g, p.id, rng)
    g.players = [...fresh, ...g.players.filter(p => p.owner)]
    g.queue = shuffle(fresh.filter(p => !p.last && !isPlace(p.slot)).map(p => p.id), rng)
  } else if ('slot' in a) {
    const slot = a.slot!, old = onOffer(g).filter(p => p.slot === slot), sale = sales(slot)
    const top = anybody(g, list, slot, sale.length, rng)
    if (!top) return NOBODY
    sale.forEach((p, i) => put(g, p, top[i]!, rng))
    for (const p of old) if (p.last) weakLast(g, list, p, rng)
  } else if ('add' in a) {
    if (sales(a.add).length >= MOST) return `At most ${MOST} players for one position.`
    if (a.player && !plays(a.player, a.add)) return 'He does not play here.'
    if (a.player && twice(a.player)) return 'He is in this game already.'
    const x = a.player ? rate(list, a.player) : a.to !== null ? pool(g, list, a.add).find(x => x.at === a.to) : anybody(g, list, a.add, 1, rng)?.[0]
    if (!x) return NOBODY
    // The number is as good as any other: it says nothing about him.
    const id = `x${Math.max(0, ...g.players.map(p => Number(/^x(\d+)$/.exec(p.id)?.[1] ?? 0))) + 1}`, at = g.players.map(p => !p.owner && p.slot === a.add).lastIndexOf(true)
    g.players.splice(at + 1, 0, { ...made(x), id, slot: a.add, last: false })
    if (!isPlace(a.add)) g.queue.splice(Math.floor(rng() * (g.queue.length + 1)), 0, id)
    like(g, id, rng)
    repair(g, list, a.add, rng)
  } else {
    const id = 'drop' in a ? a.drop : a.playerId, p = onOffer(g).find(x => x.id === id)
    if (!p) return 'He is not one of the options.'
    if (p.last) {
      if ('player' in a || ('to' in a && a.to !== null)) return 'A last option is always drawn at random.'
      if (!weakLast(g, list, p, rng)) return 'The player list has no other last option here.'
    } else if ('player' in a) {
      if (!plays(a.player, p.slot)) return 'He would not play here any more. Add him to his new position instead.'
      if (twice(a.player, p)) return 'He is in this game already.'
      // What the form does not show stays as it was.
      const { photo, gem } = p, sent = a.player.photo
      put(g, p, rate(list, { ...(gem && { gem }), ...a.player, ...(!sent && photo?.startsWith('/') && { photo }) }), rng)
      repair(g, list, p.slot, rng)
    } else if ('drop' in a && sales(p.slot).length > goods) {
      g.players = g.players.filter(x => x !== p)
      g.queue = g.queue.filter(x => x !== p.id)
    } else {
      const to = 'to' in a ? a.to : null
      const x = to !== null ? pool(g, list, p.slot).find(x => x.at === to) : anybody(g, list, p.slot, 1, rng)?.[0]
      if (!x) return to !== null ? 'He cannot play here, or he is an option already.' : NOBODY
      put(g, p, x, rng)
      repair(g, list, p.slot, rng)
    }
  }
  if (g.stage === 'auction') price(g)
  g.changes++
  g.ready = []
  if (g.until !== null) g.until = Math.max(g.until, (g.pausedAt ?? now) + LOOK)
  return null
}
