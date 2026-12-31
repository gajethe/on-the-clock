// Draws the players of one game from a list of any size.
import { plays } from './clubs'
import { isPlace, POSITIONS, POSITION_NAME, type ListPlayer, type Place, type Player, type Position, type Slot } from './types'
import { promise, strength, ranked } from './value'

export type Rng = () => number
/** Under this somebody is a last option, from here up he can be put on sale. */
export const CHEAP = 7
const GEM_CHANCE = .35

export function shuffle<T>(list: readonly T[], rng: Rng): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!] }
  return a
}

/** Empty when the list has `need` players for every position. */
export function listProblems(list: readonly ListPlayer[], need: number): string[] {
  return POSITIONS.map(p => ({ p, have: list.filter(x => x.position === p).length })).filter(x => x.have < need).map(x => `${x.p}: ${x.have} of ${need} players`)
}

export interface Rated { p: ListPlayer; s: number }

/** The one nobody wants: anybody on about the minimum, a kid or a fading star, at random. Otherwise the cheapest. */
export function pickLast(pool: readonly Rated[], goods: number, rng: Rng): Rated {
  const better = (x: Rated) => pool.filter(y => y !== x && y.s >= x.s).length
  const weak = pool.filter(x => better(x) >= goods)
  const cheap = weak.filter(x => x.p.value < CHEAP && !x.p.gem)
  if (cheap.length) return shuffle(cheap, rng)[0]!
  return [...weak].sort((a, b) => a.p.value - b.p.value || a.p.age - b.p.age)[0]!
}
/** The good ones: at random from everybody who is close enough to the best. */
export function pickGood(pool: readonly Rated[], last: Rated, goods: number, rng: Rng, deep = false): Rated[] {
  const rest = pool.filter(x => x !== last).sort((a, b) => b.s - a.s)
  const close = rest.filter(x => x.s >= rest[0]!.s * .1 && x.s >= last.s && (x.p.value >= CHEAP || last.p.value >= CHEAP)).length
  const top = shuffle(rest.slice(0, Math.max(deep ? close : Math.min(close, Math.max(goods * 5, 14)), goods)), rng).slice(0, goods)
  // Now and then a gem takes one of the places. Nobody says so.
  const gems = rest.filter(x => x.p.gem && !top.includes(x))
  if (gems.length && rng() < GEM_CHANCE) top[Math.floor(rng() * goods)] = shuffle(gems, rng)[0]!
  return top
}
/** Who may be put on sale for the starting five. `half` = every second one comes from these, the others from the rest. */
export interface Good { ok: (p: ListPlayer) => boolean; deep: boolean; half?: (p: ListPlayer) => boolean }
export function pickFor(pool: readonly Rated[], last: Rated, goods: number, rng: Rng, good: Good): Rated[] {
  if (!good.half) return pickGood(pool, last, goods, rng, good.deep)
  const a = pool.filter(x => good.half!(x.p)), b = pool.filter(x => !good.half!(x.p) && x !== last)
  const want = goods % 2 && rng() < .5 ? (goods + 1) / 2 : Math.floor(goods / 2), n = Math.min(a.length, Math.max(want, goods - b.length))
  return shuffle([...(n ? pickGood(a, last, n, rng, true) : []), ...(goods - n ? pickGood(b, last, goods - n, rng) : [])], rng)
}
const KID: Record<Place, [Position, string]> = { BGU: ['SG', 'guard'], BWI: ['SF', 'wing'], BBI: ['PF', 'big'], BF1: ['SF', 'forward'], BF2: ['SG', 'guard'] }
/** The team of everybody who is called up because nobody else is left. */
export const CALLUP = 'G League'
export const academy = (slot: Slot): ListPlayer => ({ name: `Two-way ${isPlace(slot) ? KID[slot][1] : POSITION_NAME[slot].toLowerCase()}`, position: isPlace(slot) ? KID[slot][0] : slot, club: CALLUP, colors: ['#8a8f98', '#ffffff'], value: 2, salary: 2, age: 22 })

/** `goods` players to auction and `lasts` last options for every position. Prices are set later. */
export function drawPlayers(list: readonly ListPlayer[], goods: number, lasts: number, rng: Rng, good: Good = { ok: () => true, deep: false }): Player[] {
  const problems = listProblems(list, goods + (lasts === 1 ? 1 : 0))
  if (problems.length) throw new Error(problems.join('. '))
  const rated = shuffle(ranked(list), rng).map(p => ({ p, s: strength(p) }))
  const pools = Object.fromEntries(POSITIONS.map(p => [p, rated.filter(x => x.p.position === p)])) as Record<Position, Rated[]>
  const players: Player[] = []
  const add = (x: Rated, slot: Position, last: boolean) => players.push({ ...x.p, id: '', slot, last, strength: promise(x.p), asking: x.s, fair: 0, start: 0 })
  for (const slot of POSITIONS) {
    let pool = pools[slot]
    const bad: Rated[] = []
    while (bad.length < lasts) {
      if (pool.length <= goods) { bad.push({ p: academy(slot), s: strength(academy(slot)) }); continue }
      const x = pickLast(pool, goods, rng)
      if (bad.length && (x.p.value >= CHEAP || x.p.gem)) { bad.push({ p: academy(slot), s: strength(academy(slot)) }); continue }
      bad.push(x); pool = pool.filter(y => y !== x)
    }
    const top = [...bad].sort((a, b) => b.s - a.s)[0] ?? { p: academy(slot), s: 0 }   // no last option: everybody on offer is worth something
    const fine = pool.filter(x => good.ok(x.p))
    for (const x of pickFor(fine.length >= goods ? fine : pool, top, goods, rng, good)) add(x, slot, false)
    for (const x of bad) add(x, slot, true)
  }
  // Ids must not tell which one is the last option.
  const ids = shuffle(players.map((_, i) => `p${i + 1}`), rng)
  players.forEach((p, i) => { p.id = ids[i]! })
  return players
}

const names = (p: ListPlayer) => [p.name.toLowerCase()]
/** No stars on the bench: players worth $7m to $16m. In a list that has too few of them, whoever is no better than the usual player on sale for the starting five. */
export const BENCH_VALUE = [CHEAP, 16] as const
export function benchPool(rated: readonly Rated[], main: readonly Player[], slot: Place, need: number): Rated[] {
  const usual = main.filter(p => !p.last && !p.owner && !isPlace(p.slot) && plays(p, slot)).map(p => p.asking).sort((a, b) => a - b)
  const cap = usual[usual.length >> 1] ?? Infinity
  for (const test of [(x: Rated) => !x.p.top && x.p.value >= BENCH_VALUE[0] && x.p.value <= BENCH_VALUE[1], (x: Rated) => !x.p.top && x.s <= cap && x.p.value >= CHEAP, (x: Rated) => x.p.value >= CHEAP]) { const some = rated.filter(test); if (some.length >= need) return some }
  return [...rated]
}
/** Players for the bench, from those who are not up for the starting five. A short list is filled up from the G League. */
export function drawBench(list: readonly ListPlayer[], main: readonly Player[], places: readonly Place[], goods: number, managers: number, lastForAll: boolean, rng: Rng): Player[] {
  const taken = new Set(main.filter(p => p.club !== CALLUP).flatMap(names)), out: Player[] = []
  const all = ranked(list).map(p => ({ p, s: strength(p) }))
  for (const slot of places) {
    const free = shuffle(all.filter(x => plays(x.p, slot) && !names(x.p).some(k => taken.has(k))), rng), kid: Rated = { p: academy(slot), s: strength(academy(slot)) }
    const pool = benchPool(free, main, slot, goods), top = pool.length ? pickGood(pool, { ...kid, s: 0 }, Math.min(goods, pool.length), rng) : []
    const low = Math.min(Infinity, ...top.map(x => x.s)), cheap = free.filter(x => !top.includes(x) && x.p.value < CHEAP && !x.p.gem && x.s <= low)
    const last = Array.from({ length: lastForAll ? managers : managers - top.length }, (_, i) => cheap[i] ?? { ...kid, s: Math.min(low, kid.s) })
    for (const [xs, bad] of [[top, false], [last, true]] as const) for (const x of xs) {
      names(x.p).forEach(k => x.p.club !== CALLUP && taken.add(k))
      out.push({ ...x.p, id: '', slot, last: bad, strength: promise(x.p), asking: x.s, fair: 0, start: 0 })
    }
  }
  const ids = shuffle(out.map((_, i) => `b${i + 1}`), rng)
  out.forEach((p, i) => { p.id = ids[i]! })
  return out
}
