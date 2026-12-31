// The midseason window: what players cost by their form, and what a team of the league says to an offer. Pure.
import type { Rng } from './draw'
import type { SeasonForm } from './types'
import { even } from './value'

/** Your own player goes for 80% of his worth, a little more or less by his form. */
export const SHARE = .8
export const FORM_PRICE: Record<SeasonForm, number> = { hot: 1.2, good: 1.1, steady: 1, poor: .9, cold: .8 }
export const saleOf = (p: { value: number }, form: SeasonForm = 'steady') => Math.max(2, even(p.value * SHARE * FORM_PRICE[form]))
/** What he is worth in this window. */
export const nowWorth = (p: { value: number }, form: SeasonForm = 'steady') => p.value * FORM_PRICE[form]
export const TRIES = 3
/** The lowest price of his team, which it never says, and the price it starts with. */
export function pricesFor(p: { value: number }, form: SeasonForm, rng: Rng): { floor: number; ask: number } {
  const w = nowWorth(p, form), floor = Math.max(2, even(w * (.9 + rng() * .2)))
  return { floor, ask: Math.max(floor + 2, even(w * (1.2 + rng() * .15))) }
}
/** The answer to an offer: a deal, or a new price. An offer far below makes them stubborn. */
export function haggle(ask: number, floor: number, offer: number): { yes: true } | { yes: false; ask: number } {
  if (offer >= floor || offer >= ask) return { yes: true }
  const step = offer < floor * .7 ? .1 : .45
  return { yes: false, ask: Math.max(floor, even(ask - (ask - floor) * step)) }
}
/** The league stops a trade between two managers when one side gives up over 40% more than it gets. */
export const lopsided = (a: number, b: number) => Math.min(a, b) < .6 * Math.max(a, b)
