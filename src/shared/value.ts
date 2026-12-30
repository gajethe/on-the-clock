// What a player is worth, and what he costs in this game. The worth itself comes with the list: four seasons, the newest heaviest,
// class before form, injuries left out (see data/README.md). Contracts say little: a rookie star earns less than an old sixth man.
import { isPlace, type ListPlayer, type Player, type Settings, type Stats } from './types'

/** Every price is even: bids go in steps of two. */
export const even = (x: number) => Math.round(x / 2) * 2
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** How good he is. His worth already holds form, class and awards. */
export const strength = (p: ListPlayer): number => Math.max(1, p.value)
/** What a gem may become: potential 80 is a $22m player, 88 a $52m one. Potential is a promise, so it counts for 60%. */
export function promise(p: ListPlayer): number {
  const now = strength(p)
  return p.gem?.potential ? Math.max(now, .6 * 22 * Math.exp((p.gem.potential - 80) * .107)) : now
}

// ---------- a missing worth ----------
/** Fitted on the built-in list. A guess from one season is rough, and marked as a guess. */
export function guessValue(p: { salary?: number; stats?: Stats }): number {
  const s = p.stats
  if (s?.pts !== undefined) {
    const x = s.pts * .55 + (s.reb ?? s.pts * .3) * .6 + (s.ast ?? s.pts * .2) * .9 + (s.stl ?? .8) * 2 + (s.blk ?? .4) * 2 + (s.impact ?? 0) * 1.6
    return clamp(Math.round(2 + (Math.max(0, x) / 6) ** 2.1 * 1.9), 2, 90)
  }
  return p.salary !== undefined ? clamp(Math.round(p.salary * .6), 2, 45) : 6
}

// ---------- the best of every position ----------
const BEST = 4
const done = new WeakMap<readonly ListPlayer[], ListPlayer[]>()
/** The list with the best four of every position marked. What the host says by hand goes first. In a short list it is one in six. */
export function ranked(list: readonly ListPlayer[]): ListPlayer[] {
  const had = done.get(list)
  if (had) return had
  const best = new Set<ListPlayer>()
  for (const pos of new Set(list.map(p => p.position))) {
    const here = list.filter(p => p.position === pos)
    here.filter(p => p.value >= 20).sort((a, b) => b.value - a.value).slice(0, Math.min(BEST, Math.ceil(here.length / 6))).forEach(p => best.add(p))
  }
  const out = list.map(p => ({ ...p, top: p.star ?? best.has(p) }))
  done.set(list, out)
  done.set(out, out)
  return out
}

/** A part of a ranked list that keeps its marks. */
export function asRanked(part: ListPlayer[]): ListPlayer[] { done.set(part, part); return part }

// ---------- trades of your own players ----------
/** The salary a trade frees. For an overpaid player the other team wants something back: half of what he earns too much. */
export const frees = (p: { value?: number; salary?: number }) => { const pay = p.salary ?? (p.value ?? 0) * .8; return pay - Math.max(0, pay - (p.value ?? 0)) / 2 }
export const offerFor = (p: { value?: number; salary?: number }, s: Settings) => Math.max(2, even(frees(p) * s.resale / 100))
/** Replaced in the bench auction: half of it. */
export const lateOffer = (p: { value?: number; salary?: number }, s: Settings) => Math.max(2, even(offerFor(p, s) / 2))

// ---------- prices ----------
const BIG = /\b(lakers|knicks|celtics|warriors)\b/i
export const bigMarket = (club = '') => BIG.test(club)
/** A tenth more, and at least one step, when the house rule is on. */
const taxed = (p: Player, x: number, s: Settings) => s.tax && bigMarket(p.club) && p.startingPrice === undefined ? Math.max(x + 2, even(x * 1.1)) : x

/** The price of a last option, and the lowest price. */
export const feeAt = (_: Player['slot'], s: Settings) => s.lastFee
/** Classic opens at 60% of his worth. Nobody opens above what a whole team can still be built around. */
const OPEN = .6, MOST = .4
/** The Nail-Biter starts above his worth and falls. */
const HIGH = 1.5

function setOne(p: Player, rich: number, s: Settings) {
  if (p.last) { p.fair = p.start = s.lastFee; return }
  const own = p.startingPrice
  p.fair = Math.max(s.lastFee, taxed(p, even(p.asking), s))
  p.start = s.mode === 'classic'
    ? Math.max(s.lastFee, own !== undefined ? even(own) : taxed(p, even(OPEN * Math.min(p.asking, MOST * rich)), s))
    : Math.max(s.lastFee + 6, own !== undefined ? even(own) : taxed(p, even(Math.min(p.asking * HIGH, rich * .7)), s))
}
/** Sets fair and start for everybody on offer for the starting five. */
export function setPrices(all: Player[], money: number[], s: Settings): void {
  for (const p of all) if (!isPlace(p.slot) && !p.owner) setOne(p, Math.max(...money), s)
}
/** The same for the bench, from the money that is left. */
export function setBenchPrices(all: Player[], money: number[], s: Settings): void {
  for (const p of all) if (isPlace(p.slot) && !p.owner) setOne(p, Math.max(20, ...money), s)
}
const DEAR = 1.2
/** A team story: the players offered for one place. They open a little under what they are worth, and never above what the richest buyer can pay.
 *  The best of them, if he is among the best at his position, opens above his worth: his team does not want to let him go. */
export function setLotPrices(lots: Player[], rich: number, s: Settings): void {
  const best = [...lots].sort((a, b) => b.asking - a.asking)[0]
  for (const p of lots) {
    p.dear = p === best && !!p.top
    const own = p.startingPrice
    p.fair = Math.max(s.lastFee, even(p.asking * (p.dear ? DEAR : 1)))
    p.low = own !== undefined ? Math.max(2, even(own)) : taxed(p, Math.max(s.lastFee, Math.min(even(p.fair * .85), Math.floor(rich * .85 / 2) * 2)), s)
    p.fair = Math.max(p.low, taxed(p, p.fair, s))
    p.start = s.mode === 'classic' ? p.low : Math.max(p.low + 6, even(p.fair * HIGH))
  }
}
