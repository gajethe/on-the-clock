// The part after the auction: the first half, the trade window, the second half and the playoffs. Works on the game state like game.ts.
import { fits, suits } from './clubs'
import { shuffle, type Rng } from './draw'
import { rate, type Rating } from './rating'
import { CROWD, formOfSquad, HALF, lineOf, nightsOf, playoffs, winsIn, type Side } from './season'
import { haggle, lopsided, nowWorth, pricesFor, saleOf, TRIES } from './trade'
import { isPlace, placesFor, POSITIONS, type Action, type Deal, type GameState, type Manager, type Offer, type Player, type Position, type Signing, type Slot } from './types'

export const HALF_SHOWN = 12_000, TRADE = 180_000, SEASON_SHOWN = 12_000, NIGHT = 5000, FINAL_NIGHT = 6500, LOTS = 12
const byId = (g: GameState, id: string) => g.players.find(p => p.id === id)!
const boss = (g: GameState, id: string) => g.managers.find(m => m.id === id)!

export function ratingOf(g: GameState, m: Pick<Manager, 'team' | 'subs'>): Rating {
  const who = (x: Signing) => byId(g, x.playerId)
  return rate(Object.fromEntries(Object.entries(m.team).map(([slot, x]) => [slot, who(x!)])), Object.values(m.subs).map(x => who(x!)), g.settings.bench)
}
/** The strength the season is played with. */
const netOf = (g: GameState, m: Manager, late: boolean) => ratingOf(g, m).net + m.head + formOfSquad(m, g.season!.lines as Record<string, { z: number }>, late) + (g.season!.crowd[m.id] ?? 0)

/** Where somebody of this team sits. */
export function seatOf(m: Pick<Manager, 'team' | 'subs'>, id: string): Slot | undefined {
  return POSITIONS.find(s => m.team[s]?.playerId === id) ?? placesFor(5).find(s => m.subs[s]?.playerId === id)
}
export const squadIds = (m: Pick<Manager, 'team' | 'subs'>) => [...POSITIONS.map(s => m.team[s]), ...placesFor(5).map(s => m.subs[s])].filter(x => x !== undefined).map(x => x.playerId)
/** May he play there? */
export const sits = (p: { position?: string }, at: Slot) => isPlace(at) ? suits(p, at) : fits(p, at)
const put = (m: Manager, at: Slot, x: Signing) => { if (isPlace(at)) m.subs[at] = x; else m.team[at as Position] = x }

export function startSeason(g: GameState, now: number, rng: Rng) {
  g.season = { lines: {}, half: null, table: null, crowd: {}, series: [], night: 0, mvp: null, order: [] }
  for (const m of g.managers) for (const id of squadIds(m)) g.season.lines[id] = lineOf(byId(g, id), rng)
  g.season.half = Object.fromEntries(g.managers.map(m => { const w = winsIn(HALF, netOf(g, m, false), rng); return [m.id, { w, l: HALF - w }] }))
  g.phase = 'half'; g.until = now + HALF_SHOWN; g.ready = []
}

// ---------- the trade window ----------
export function openWindow(g: GameState, now: number, rng: Rng) {
  const have = new Set(g.managers.flatMap(m => [...squadIds(m), ...m.sold.map(x => x.playerId)]).map(id => byId(g, id).name)), free = g.reserve.filter(p => !have.has(p.name)), picked: Player[] = []
  // Two for every position, then whoever comes first.
  for (const pos of POSITIONS) picked.push(...free.filter(p => p.position === pos).slice(0, 2))
  picked.push(...free.filter(p => !picked.includes(p)).slice(0, Math.max(0, LOTS - picked.length)))
  const lots = picked.map((p, i): Player => ({ ...p, id: `t${i + 1}`, slot: p.position, last: false, midseason: true }))
  g.players.push(...lots)
  const w: NonNullable<GameState['window']> = { lots: [], asks: {}, floors: {}, talks: {}, offers: [], news: [], next: 1, bots: [] }
  for (const p of lots) {
    const line = g.season!.lines[p.id] = lineOf(p, rng), { ask, floor } = pricesFor(p, line.form, rng)
    w.lots.push(p.id); w.asks[p.id] = ask; w.floors[p.id] = floor
  }
  for (const m of g.managers) if (m.bot) for (let i = 0; i < 3; i++) w.bots.push({ id: m.id, at: now + 15_000 + i * 40_000 + Math.floor(rng() * 30_000) })
  g.window = w
  g.phase = 'trade'; g.until = now + TRADE; g.ready = []
}
const dealsLeft = (g: GameState, m: Manager) => g.settings.deals - m.deals.length
const formAt = (g: GameState, id: string) => g.season!.lines[id]?.form ?? 'steady'
/** What he brings in now. */
const sale = (g: GameState, id: string) => saleOf(byId(g, id), formAt(g, id))
/** Offers that are no longer possible fall away. */
function prune(g: GameState) {
  const w = g.window!
  w.offers = w.offers.filter(o => { const a = boss(g, o.from), b = boss(g, o.to); return dealsLeft(g, a) > 0 && dealsLeft(g, b) > 0 && !swapError(g, o) })
}
function landError(g: GameState, m: Manager, id: string, price: number, out: string): string | null {
  const at = seatOf(m, out)
  if (!at) return 'He is not in your team.'
  if (m.locked.includes(out)) return 'He cannot be traded.'
  if (!sits(byId(g, id), at)) return 'The new player cannot play there.'
  if (m.money + sale(g, out) < price) return 'That does not bring in enough money.'
  return null
}
function land(g: GameState, m: Manager, id: string, price: number, out: string) {
  const at = seatOf(m, out)!, got = sale(g, out), w = g.window!
  put(m, at, { playerId: id, price, how: 'trade' })
  m.sold.push({ playerId: out, price: got, why: 'trade' })
  m.money += got - price
  m.deals.push({ with: null, in: id, out, paid: price, got })
  w.lots = w.lots.filter(x => x !== id)
  w.news.push({ from: m.id, with: null, in: id, out })
  for (const t of Object.values(w.talks)) delete t[id]
  prune(g)
}
/** Why this trade between two managers cannot happen, or null. */
export function swapError(g: GameState, o: Omit<Offer, 'id'>): string | null {
  const a = boss(g, o.from), b = boss(g, o.to), at = seatOf(a, o.give), to = seatOf(b, o.get)
  if (!at || !to) return 'Somebody in this trade has left.'
  if (a.locked.includes(o.give) || b.locked.includes(o.get)) return 'He cannot be traded.'
  if (!sits(byId(g, o.get), at) || !sits(byId(g, o.give), to)) return 'They cannot take each other’s place.'
  if (o.cash > a.money || -o.cash > b.money) return 'There is not enough money for that.'
  const give = nowWorth(byId(g, o.give), formAt(g, o.give)) + Math.max(0, o.cash), get = nowWorth(byId(g, o.get), formAt(g, o.get)) + Math.max(0, -o.cash)
  return lopsided(give, get) ? 'The league stops this trade: it is too one-sided.' : null
}
function swap(g: GameState, o: Omit<Offer, 'id'>) {
  const a = boss(g, o.from), b = boss(g, o.to), at = seatOf(a, o.give)!, to = seatOf(b, o.get)!
  put(a, at, { playerId: o.get, price: Math.max(0, o.cash), how: 'trade' }); put(b, to, { playerId: o.give, price: Math.max(0, -o.cash), how: 'trade' })
  a.money -= o.cash; b.money += o.cash
  const deal = (w: string, i: string, out: string, cash: number): Deal => ({ with: w, in: i, out, paid: Math.max(0, cash), got: Math.max(0, -cash) })
  a.deals.push(deal(b.id, o.get, o.give, o.cash)); b.deals.push(deal(a.id, o.give, o.get, -o.cash))
  g.window!.news.push({ from: a.id, with: b.id, in: o.get, out: o.give })
  prune(g)
}
const evenly = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) % 2 === 0

/** What a manager does in the window. Returns an error, or null. */
export function trade(g: GameState, m: Manager | undefined, a: Action, now: number, rng: Rng): string | null {
  const w = g.window
  if (!m || g.phase !== 'trade' || !w) return 'The trade window is closed.'
  if (a.type !== 'answer' && dealsLeft(g, m) < 1) return 'You have made all your trades.'
  switch (a.type) {
    case 'haggle': {
      if (!w.lots.includes(a.playerId)) return 'He is gone.'
      if (!evenly(a.price) || a.price < 2) return 'Prices go in steps of $2m.'
      const talk = (w.talks[m.id] ??= {})[a.playerId] ??= { ask: w.asks[a.playerId]!, tries: 0 }
      if (talk.over) return 'They do not want to talk any more.'
      if (talk.agreed !== undefined) return 'You already agreed.'
      const p = byId(g, a.playerId), rich = Math.max(0, ...squadIds(m).filter(id => !m.locked.includes(id) && sits(p, seatOf(m, id)!)).map(id => sale(g, id)))
      if (a.price > m.money + rich) return 'You cannot pay that.'
      const answer = haggle(talk.ask, w.floors[a.playerId]!, a.price)
      talk.tries++
      if (answer.yes) talk.agreed = a.price
      else if (talk.tries >= TRIES) talk.over = true
      else talk.ask = answer.ask
      g.ready = g.ready.filter(x => x !== m.id)
      return null
    }
    case 'land': {
      const price = w.talks[m.id]?.[a.playerId]?.agreed
      if (price === undefined || !w.lots.includes(a.playerId)) return 'He is gone.'
      const error = landError(g, m, a.playerId, price, a.out)
      if (!error) land(g, m, a.playerId, price, a.out)
      return error
    }
    case 'offer': {
      const to = g.managers.find(x => x.id === a.to)
      if (!to || to === m) return 'No such team.'
      if (dealsLeft(g, to) < 1) return 'They have made all their trades.'
      if (!evenly(a.cash) || Math.abs(a.cash) > 1000) return 'Prices go in steps of $2m.'
      const o: Offer = { id: w.next, from: m.id, to: to.id, give: a.give, get: a.get, cash: a.cash }, error = swapError(g, o)
      if (error) return error
      w.next++
      // A new offer is the answer to the last one between these two.
      w.offers = [...w.offers.filter(x => !(x.from === m.id && x.to === to.id) && !(x.from === to.id && x.to === m.id)), o]
      g.ready = g.ready.filter(x => x !== to.id)
      if (to.bot) w.bots.push({ id: to.id, at: now + 2500 + Math.floor(rng() * 3500) })
      return null
    }
    case 'answer': {
      const o = w.offers.find(x => x.id === a.id)
      if (!o || (o.to !== m.id && (o.from !== m.id || a.yes))) return 'This offer is gone.'
      const error = a.yes ? swapError(g, o) : null
      if (error) return error
      w.offers = w.offers.filter(x => x !== o)
      if (a.yes) swap(g, o)
      return null
    }
  }
  return null
}

// ---------- computers in the window ----------
const NEED = .3
/** How much better the squad gets when `id` takes the place of `out`. Form is felt too. */
function gain(g: GameState, m: Manager, id: string, out: string): number {
  const at = seatOf(m, out)!, next: Manager = { ...m, team: { ...m.team }, subs: { ...m.subs } }
  put(next, at, { playerId: id, price: 0, how: 'trade' })
  return netOf(g, next, true) - netOf(g, m, true)
}
/** A price for a computer in a trade: a million is worth a little, more when it can still buy somebody. */
const cashValue = (g: GameState, m: Manager) => dealsLeft(g, m) > 1 ? .03 : .01
function botMove(g: GameState, m: Manager, rng: Rng) {
  const w = g.window!
  const asked = w.offers.filter(o => o.to === m.id)
  if (asked.length) {
    for (const o of asked) {
      if (!w.offers.includes(o)) continue
      w.offers = w.offers.filter(x => x !== o)
      const good = gain(g, m, o.give, o.get) + o.cash * cashValue(g, m)
      if (good > .1 && !swapError(g, o)) { swap(g, o); continue }
      // Not enough yet: the same trade for more money, if that can work.
      const more = Math.ceil((.15 - good) / cashValue(g, m) / 2) * 2, back: Offer = { id: w.next, from: m.id, to: o.from, give: o.get, get: o.give, cash: -(o.cash + more) }
      if (more <= 40 && !swapError(g, back)) { w.next++; w.offers.push(back) }
    }
    return
  }
  if (dealsLeft(g, m) < 1) return
  const mine = squadIds(m).filter(id => !m.locked.includes(id))
  let best: { id: string; out: string; price: number; up: number } | null = null
  for (const id of w.lots) for (const out of mine) {
    if (!sits(byId(g, id), seatOf(m, out)!)) continue
    const price = Math.min(w.asks[id]!, w.floors[id]! + 2 * Math.floor(rng() * 3))
    if (landError(g, m, id, price, out)) continue
    const up = gain(g, m, id, out)
    if (up > NEED && up > (best?.up ?? 0)) best = { id, out, price, up }
  }
  if (best) { land(g, m, best.id, best.price, best.out); return }
  // Nobody on the market helps: maybe another manager has somebody who fits better, for both.
  for (const other of shuffle(g.managers.filter(x => x !== m && dealsLeft(g, x) > 0 && !w.offers.some(o => o.from === m.id && o.to === x.id)), rng)) {
    let deal: Omit<Offer, 'id'> | null = null, sum = 0
    for (const give of mine) for (const get of squadIds(other)) {
      const o = { from: m.id, to: other.id, give, get, cash: 0 }
      if (swapError(g, o)) continue
      const a = gain(g, m, get, give), b = gain(g, other, give, get)
      if (a > NEED && b > .1 && a + b > sum) { sum = a + b; deal = o }
    }
    if (deal) { if (other.bot) swap(g, deal); else w.offers.push({ ...deal, id: w.next++ }); return }
  }
}
export const nextBot = (g: GameState) => g.phase === 'trade' ? Math.min(Infinity, ...(g.window?.bots ?? []).map(b => b.at)) : Infinity
/** One move that is due. True if there was one. */
export function runBot(g: GameState, now: number, rng: Rng): boolean {
  const w = g.window!, b = [...w.bots].sort((x, y) => x.at - y.at)[0]
  if (!b || b.at > now) return false
  w.bots = w.bots.filter(x => x !== b)
  botMove(g, boss(g, b.id), rng)
  return true
}

// ---------- the second half and the playoffs ----------
export function finishSeason(g: GameState, now: number, rng: Rng) {
  const s = g.season!, { votes, most } = countVotes(g)
  if (g.managers.length > 2) s.crowd = Object.fromEntries(g.managers.map(m => [m.id, CROWD * votes[m.id]! / most]))
  s.table = Object.fromEntries(g.managers.map(m => { const w = winsIn(HALF, netOf(g, m, true), rng), h = s.half![m.id]!; return [m.id, { w: h.w + w, l: h.l + HALF - w }] }))
  g.phase = 'season'; g.until = now + SEASON_SHOWN; g.ready = []
}
export function startPlayoffs(g: GameState, now: number, rng: Rng) {
  const s = g.season!, net = new Map(g.managers.map(m => [m.id, netOf(g, m, true)]))
  const seeds: Side[] = [...g.managers].sort((a, b) => s.table![b.id]!.w - s.table![a.id]!.w || net.get(b.id)! - net.get(a.id)!).map(m => ({ id: m.id, net: net.get(m.id)!, five: POSITIONS.map(x => byId(g, m.team[x]!.playerId)) }))
  const p = playoffs(seeds, s.lines as Record<string, { z: number }>, rng)
  s.series = p.series; s.mvp = p.mvp; s.order = p.order; s.night = 0
  g.phase = 'playoffs'; g.until = now + NIGHT; g.ready = []
}
/** One more night. False when all games are over. */
export function nextNight(g: GameState, now: number): boolean {
  const s = g.season!, n = nightsOf(s.series)
  if (s.night >= n.semis + n.final) return false
  s.night++
  // Before the Finals and after the last buzzer there is a breath.
  g.until = now + (s.night === n.semis ? NIGHT * 1.6 : s.night > n.semis ? FINAL_NIGHT : NIGHT)
  return true
}
/** Votes for every team, and how many one team could get. */
export function countVotes(g: GameState): { votes: Record<string, number>; most: number } {
  const votes = Object.fromEntries(g.managers.map(m => [m.id, 0]))
  for (const [from, to] of Object.entries(g.votes)) if (from !== to) votes[to]!++
  const crowd = g.managers.map(m => ({ id: m.id, n: Object.values(g.crowd).filter(x => x === m.id).length })).sort((a, b) => b.n - a.n)
  const watched = g.managers.length > 2 && crowd[0]!.n > crowd[1]!.n
  if (watched) votes[crowd[0]!.id]!++
  return { votes, most: g.managers.length - 1 + (watched ? 1 : 0) }
}
