// The whole game as pure functions on a plain object. Time and randomness are passed in.
import {
  isFree, isPlace, placesFor, POSITIONS, SLOT_NAME, type Action, type ClubInfo, type GameState, type GameView, type How, type ListPlayer, type Manager, type Outcome,
  type Place, type Player, type Position, type PublicPlayer, type Result, type Sale, type Settings, type Signing, type Slot,
} from './types'
import { draw, earns, type Effect, type Target } from './cards'
import { fitSoFar, RATING, ratingPoints, VOTES } from './rating'
import { countVotes, finishSeason, nextBot, nextNight, openWindow, ratingOf, runBot, startPlayoffs, startSeason, trade } from './midseason'
import { seenAt } from './season'
import { goodFor, themed } from './themes'
import { fameOf, fits, goodsFor, headStarts, makeSquad, poolFor, marketOf, seat, startMoney, suits } from './clubs'
import { academy, drawBench, drawPlayers, shuffle, type Rng } from './draw'
import { feeAt, lateOffer, offerFor, promise, strength, setBenchPrices, setLotPrices, setPrices, even, ranked } from './value'

/** How much of the old team counts against you when progress is judged. Measured: rich and poor clubs then win about equally often. */
const IMPROVED = .6
/** A little under one: a deep team gains slightly on one star and four passengers. */
const DEPTH = .85
export const BENCH_BID = 15_000
export const CARDS_MS = 25_000
/** The selling rounds: the starting five in a random order, then the spare players line by line, also in a random order. */
export const SALES: readonly Slot[] = [...POSITIONS, 'BGU', 'BWI', 'BBI']
export const SOLD_SHOWN = 5000, SHOWN_AT_LEAST = 4000
export const COUNTDOWN = 3000, WHEEL = 4000, SOLD = 5500, FLOOR_WAIT = 3000, SHOW = 60_000, VOTE = 90_000
export const LATE = 10_000, EXTRA = 5000, STEP = 2, DROP = 2, MAX_FALL = 45_000, REPLAY = 1500

const WAITS: string[] = ['cards', 'market', 'study', 'teams', 'show', 'half', 'trade', 'season']

export const playerOf = (g: { players: Player[] }, id: string) => g.players.find(p => p.id === id)!
export const managerOf = (g: { managers: Manager[] }, id: string) => g.managers.find(m => m.id === id)
const signed = (m: Pick<Manager, 'team'>) => Object.keys(m.team).length
export const signingAt = (m: Pick<Manager, 'team' | 'subs'>, slot: Slot): Signing | undefined => isPlace(slot) ? m.subs[slot] : m.team[slot]
const putAt = (m: Manager, slot: Slot, x: Signing) => { if (isPlace(slot)) m.subs[slot] = x; else m.team[slot] = x }

export interface Entrant { id: string; name: string; paddle: number; bot: boolean; club?: string; extra?: number }
export const withClubs = (g: { settings: Settings }) => g.settings.scenario !== 'blank'

/** Everybody on offer, for the starting five and for the bench. */
export function drawAll(list: readonly ListPlayer[], who: { club?: string }[], s: Settings, rng: Rng): Player[] {
  const clubs = s.scenario !== 'blank', all = marketOf(ranked(list), clubs ? who.map(w => w.club!) : []), market = clubs ? all : themed(all, s), goods = goodsFor(s, who.length)
  const main = drawPlayers(market, clubs ? poolFor(market, s, who.length) : goods, clubs ? 0 : 1, rng, goodFor(market, s))
  return [...main, ...drawBench(market, main, placesFor(s.bench), clubs ? who.length : goods, who.length, clubs, rng)]
}
/** One bench option for every position, nobody twice: the best of the bench there, by worth, then games. Who it is stays unknown until he steps in. */
function drawCover(bench: Player[], rng: Rng): Manager['cover'] {
  const out: Manager['cover'] = {}, used = new Set<string>()
  for (const slot of shuffle(POSITIONS, rng)) {
    const p = bench.filter(x => !used.has(x.id) && fits(x, slot)).sort((a, b) => b.value - a.value || (b.seasons?.[0]?.games ?? 0) - (a.seasons?.[0]?.games ?? 0))[0]
    if (p) { out[slot] = p.id; used.add(p.id) }
  }
  return out
}
/** Who may come on the market at midseason: for every position two of the best, three good ones and three for little money. */
function drawReserve(list: readonly ListPlayer[], who: { club?: string }[], s: Settings, rng: Rng): Player[] {
  const clubs = s.scenario !== 'blank', all = marketOf(ranked(list), clubs ? who.map(w => w.club!) : []), pool = clubs ? all : themed(all, s), out: ListPlayer[] = []
  for (const pos of POSITIONS) {
    const here = pool.filter(p => p.position === pos && p.value >= 7).sort((a, b) => b.value - a.value), some = (a: number, b: number, n: number) => shuffle(here.slice(a, b), rng).slice(0, n)
    out.push(...some(0, 8, 2), ...some(8, 24, 3), ...some(24, 48, 3))
  }
  return shuffle(out, rng).map(p => ({ ...p, id: '', slot: p.position, last: false, midseason: true, strength: promise(p), asking: strength(p), fair: Math.max(s.lastFee, even(strength(p))), start: 0 }))
}
export function newGame(who: Entrant[], list: readonly ListPlayer[], settings: Settings, now: number, rng: Rng, infos: readonly ClubInfo[] = []): GameState {
  const clubs = settings.scenario !== 'blank', money = startMoney(who, list, settings, infos), heads = headStarts(who, list, settings, infos)
  const squads = who.map(w => clubs ? makeSquad(list, w.club!, w.id) : null)
  const players = drawAll(list, who, settings, rng)
  const taste: Record<string, number> = {}
  for (const w of who) if (w.bot) for (const p of players) taste[`${w.id}:${p.id}`] = .75 + rng() * .6
  const g: GameState = {
    settings, stage: 'setup', shocked: false, sale: null, fresh: [],
    // In a club story the finance cards come during the rounds: one early, one in the later half. Nobody knows when.
    cardsAt: clubs && settings.cards !== 'off' ? [1 + Math.floor(rng() * 2), ...(settings.cards === 'both' ? [3 + Math.floor(rng() * 2)] : [])] : [], phase: 'cards', until: null, pausedAt: null,
    managers: who.map((w, i) => ({
      id: w.id, name: w.name, paddle: w.paddle, bot: w.bot, money: money[i]!, startMoney: money[i]!, startStrength: 0,
      team: Object.fromEntries(Object.entries(squads[i]?.team ?? {}).map(([slot, playerId]) => [slot, { playerId, price: 0, how: 'squad' }])),
      ...(clubs && { club: w.club!, fame: fameOf(list, w.club!) }), bench: squads[i]?.bench ?? [], cover: squads[i] ? drawCover(squads[i]!.players.filter(p => squads[i]!.bench.includes(p.id)), rng) : {}, subs: {}, keep: false, sold: [], plan: { sell: [], use: [] }, locked: [], head: heads[i]!, deals: [], minSales: Math.min(settings.minSales, settings.maxSales), maxSales: settings.maxSales, cards: [],
    })),
    players: [...players, ...squads.flatMap(q => q?.players ?? [])],
    queue: shuffle(players.filter(p => !p.last && !isPlace(p.slot)).map(p => p.id), rng), returned: [],
    round: null, results: [], ready: [], votes: {}, crowd: {}, outcome: null, bot: null, taste, season: null, window: null, reserve: settings.winner === 'playoffs' && settings.deals ? drawReserve(list, who, settings, rng) : [], seq: 0, changes: 0,
  }
  for (const m of g.managers) m.startStrength = teamStrength(g, { ...m, subs: benchOf(g, m) })
  if (settings.cards !== 'off') {
    if (!clubs) deal(g, 'money', rng)
    deal(g, 'board', rng)
    enter(g, 'cards', now + CARDS_MS)
  } else afterCards(g, now, rng)
  return g
}

// ---------- cards ----------
const openPlaces = (m: Pick<Manager, 'team'>) => POSITIONS.length - signed(m)
const openSubs = (g: { settings: Settings }, m: Manager) => placesFor(g.settings.bench).filter(p => !m.subs[p])
/** Who of his own spare players would sit where, best first. */
function benchOf(g: GameState, m: Manager): Manager['subs'] {
  const best = m.bench.map(id => playerOf(g, id)).sort((a, b) => b.strength - a.strength)
  return Object.fromEntries(Object.entries(seat(best, openSubs(g, m))).map(([place, p]) => [place, { playerId: p!.id, price: 0, how: 'squad' }]))
}
/** Bench places nobody of his own can take. */
const emptyBench = (g: { settings: Settings; players: { id: string; position?: string }[] }, bench: string[], free = placesFor(g.settings.bench)) =>
  free.length - Object.keys(seat(bench.map(id => g.players.find(p => p.id === id)!), free)).length
/** What has to stay in the bank: a last option for every hole in the team and on the bench. A club story has no last options for the team. */
const need = (g: GameState, m: Manager) => (withClubs(g) ? 0 : openPlaces(m) * g.settings.lastFee) + emptyBench(g, g.stage === 'setup' ? m.bench : [], openSubs(g, m)) * feeAt('BF1', g.settings)
/** Deals one card to everybody. A card changes only the club of the manager who holds it. */
function deal(g: GameState, kind: 'board' | 'money', rng: Rng) {
  const s = g.settings
  const target = (m: Manager): Target => {
    const owned = [...Object.values(m.team).filter(x => x!.how === 'squad').map(x => x!.playerId), ...m.bench].filter(id => !m.locked.includes(id)).map(id => playerOf(g, id))
    const worth = owned.reduce((sum, p) => sum + offerFor(p, s), 0)
    return {
      ...(m.club && { club: m.club }), money: m.money, owned: g.stage === 'setup' ? owned : [],
      scale: withClubs(g) ? Math.min(70, Math.max(40, Math.round(worth * .35))) : s.budget * .4,
      mustKeep: withClubs(g) && g.stage === 'setup' ? -Infinity : need(g, m),
    }
  }
  const give = (m: Manager, e: Effect) => {
    const first = Object.values(m.team).map(x => x!.playerId)
    for (const x of e.sell) leave(m, x.playerId, x.price, 'board')
    m.money += e.card.money - e.sell.reduce((sum, x) => sum + x.price, 0)
    m.locked.push(...e.lock)
    m.minSales = Math.max(0, m.minSales - e.sell.filter(x => first.includes(x.playerId)).length)
    if (e.cap !== undefined) { m.maxSales = e.cap; m.minSales = Math.min(m.minSales, e.cap) }
    m.cards.push(e.card)
    g.fresh.push(e.card.id)
  }
  const used = new Set(g.managers.flatMap(m => m.cards.map(c => c.id)))
  if (s.sameCards) { draw(kind, g.managers.map(target), s, used, rng).forEach((e, i) => give(g.managers[i]!, e)); return }
  for (const m of g.managers) {
    const [e] = draw(kind, [target(m)], s, used, rng)
    if (!e) continue
    used.add(e.card.id)
    give(m, e)
  }
}
/** A squad player goes and the money comes in. */
function leave(m: Manager, playerId: string, price: number, why: Sale['why']) {
  for (const slot of POSITIONS) if (m.team[slot]?.playerId === playerId) delete m.team[slot]
  for (const place of placesFor(5)) if (m.subs[place]?.playerId === playerId) delete m.subs[place]
  m.bench = m.bench.filter(x => x !== playerId)
  m.sold.push({ playerId, price, why })
  m.money += price
}

// ---------- the market window ----------
function afterCards(g: GameState, now: number, rng: Rng) {
  if (!withClubs(g)) { if (g.stage !== 'setup') afterBreak(g, now, rng); else closeMarket(g, now); return }
  // A computer makes up its mind at once; every round then takes its part of the plan.
  if (!g.sale) for (const m of g.managers) if (m.bot) planSales(g, m, rng)
  nextSale(g, now, rng)
}
type Seen = { sale: GameState['sale']; players: { id: string; position?: string }[] }
type Seller = Pick<Manager, 'team' | 'bench' | 'cover' | 'plan' | 'locked' | 'minSales' | 'maxSales'>
/** Whom he decides about in this round. */
export function onSale(g: Seen, m: Pick<Manager, 'team' | 'bench'>, slot = g.sale!.slot): string[] {
  if (!isPlace(slot)) return m.team[slot]?.how === 'squad' ? [m.team[slot]!.playerId] : []
  return m.bench.filter(id => SALES.find(x => isPlace(x) && suits(g.players.find(p => p.id === id)!, x)) === slot)
}
/** His bench option for this place, if he is still there. */
export const covers = (g: Seen, m: Pick<Manager, 'bench' | 'cover'>, slot = g.sale!.slot): string[] => isPlace(slot) ? [] : [m.cover[slot]].filter((id): id is string => !!id && m.bench.includes(id))
/** Must this starter go, because too few are left after him to sell as many as the house rules ask? */
export function mustSell(g: Seen, m: Seller): boolean {
  const { slot, past } = g.sale!, mine = (s: Slot) => onSale(g, m, s)[0]
  if (isPlace(slot) || !mine(slot) || m.maxSales < 1 || m.locked.includes(mine(slot)!)) return false
  const later = POSITIONS.filter(s => s !== slot && !past.includes(s)).map(mine).filter((id): id is string => !!id && !m.locked.includes(id))
  return m.minSales > later.length
}
function nextSale(g: GameState, now: number, rng: Rng) {
  const past = g.sale ? [...new Set([...g.sale.past, g.sale.slot])] : []
  g.round = null
  if (g.cardsAt.length && past.filter(x => !isPlace(x)).length >= g.cardsAt[0]!) {
    g.cardsAt.shift()
    g.fresh = []
    deal(g, 'money', rng)
    enter(g, 'cards', now + CARDS_MS * .6)
    return
  }
  // A round for every place where somebody has a player to decide about, or a hole to fill.
  const still = SALES.filter(x => !past.includes(x) && g.managers.some(m => onSale(g, m, x).length || (!isPlace(x) && !m.team[x])))
  const team = still.filter(x => !isPlace(x)), from = team.length ? team : still
  if (!from.length) { endSales(g, now, rng); return }
  g.sale = { slot: from[Math.floor(rng() * from.length)]!, past, open: true, done: [], lots: [], picking: false, picks: {}, want: {}, out: [], gone: [] }
  for (const m of g.managers) if (mustSell(g, m) && !m.plan.sell.includes(onSale(g, m)[0]!)) {
    m.plan.sell.push(onSale(g, m)[0]!)
    // A computer had other plans: one of its bench stays instead.
    if (m.plan.sell.length > m.maxSales) { const last = m.plan.sell.filter(id => m.bench.includes(id)).at(-1); m.plan.sell = m.plan.sell.filter(id => id !== last) }
  }
  enter(g, 'market', now + g.settings.sellSec * (isPlace(g.sale.slot) ? 1500 : 1000))
  // Whoever has nothing to choose keeps nobody waiting.
  g.ready = g.managers.filter(m => !m.bot && !hasChoice(g, m)).map(m => m.id)
  if (g.ready.length && g.managers.every(m => m.bot || g.ready.includes(m.id))) closeSale(g, now, rng)
}
/** Is there anything to decide for him in this round? */
export function hasChoice(g: Seen, m: Seller): boolean {
  const mine = onSale(g, m).filter(id => !m.locked.includes(id)), ins = covers(g, m).length > 0
  if (isPlace(g.sale!.slot)) return mine.length > 0 && m.maxSales > 0
  return mine.length ? m.maxSales > 0 && (ins || !mustSell(g, m)) : ins && !m.team[g.sale!.slot as Position]
}
/** Time is up or all have decided: what was planned happens, and everybody sees it. */
function closeSale(g: GameState, now: number, rng: Rng) {
  const { slot } = g.sale!
  g.sale!.open = false
  for (const m of g.managers) {
    const mine = onSale(g, m), go = mine.filter(id => m.plan.sell.includes(id)), sold = go.map(playerId => ({ playerId, price: offerFor(playerOf(g, playerId), g.settings) }))
    for (const x of sold) { leave(m, x.playerId, x.price, 'market'); m.maxSales--; if (!isPlace(slot)) m.minSales = Math.max(0, m.minSales - 1) }
    const use = !isPlace(slot) && !m.team[slot] ? covers(g, m).find(id => m.plan.use.includes(id)) : undefined
    if (use) { m.team[slot as Position] = { playerId: use, price: 0, how: 'squad' }; m.bench = m.bench.filter(x => x !== use) }
    m.plan = { sell: m.plan.sell.filter(id => !go.includes(id)), use: [] }
    g.sale!.done.push({ managerId: m.id, kept: mine.filter(id => !go.includes(id)), sold, ...(use && { use }) })
  }
  if (!isPlace(slot)) g.sale!.lots = lotsFor(g, slot, rng)
  g.sale!.since = now
  offer(g, now, rng)
}
/** Who still looks for a player here and can pay one of the lots. */
const pickers = (g: GameState) => { const { slot, lots, out } = g.sale!; return isPlace(slot) ? [] : g.managers.filter(m => !m.team[slot] && !out.includes(m.id) && lots.some(id => canPay(g, m, slot, playerOf(g, id).low!))) }
/** The lots are on the table. Everybody with the place open picks one in secret, or lets it pass. */
function offer(g: GameState, now: number, rng: Rng) {
  const sale = g.sale!
  g.round = null; sale.picks = {}; sale.want = {}
  const who = sale.lots.length ? pickers(g) : []
  sale.picking = who.length > 0
  if (!sale.picking) { enter(g, 'market', now + SOLD_SHOWN); return }
  enter(g, 'market', now + g.settings.sellSec * 1500)
  for (const m of who) if (m.bot) sale.picks[m.id] = botPick(g, m)
  // Whoever has nothing to pick keeps nobody waiting.
  g.ready = g.managers.filter(m => !m.bot && !who.includes(m)).map(m => m.id)
  void rng
}
/** All have picked. Alone on a player he is his at the opening price; two or more bid for him. */
function closePicks(g: GameState, now: number, rng: Rng) {
  const sale = g.sale!, slot = sale.slot
  for (const m of pickers(g)) {
    const id = sale.picks[m.id]
    if (id && sale.lots.includes(id) && canPay(g, m, slot, playerOf(g, id).low!)) (sale.want[id] ??= []).push(m.id)
    else sale.out.push(m.id)
  }
  sale.picking = false; sale.picks = {}
  // The quiet deals first, the fights after.
  g.queue = shuffle(Object.keys(sale.want), rng).sort((a, b) => sale.want[a]!.length - sale.want[b]!.length)
  afterBreak(g, now, rng)
}
/** The lots that were picked are through. Whoever lost a fight picks again from what is left. */
function again(g: GameState, now: number, rng: Rng) {
  const sale = g.sale!
  g.round = null
  sale.lots = sale.lots.filter(id => !playerOf(g, id).owner && !sale.gone.includes(id))
  sale.want = {}
  if (sale.lots.length && pickers(g).length) { offer(g, now, rng); return }
  if (sale.call) nextCall(g, now, rng); else nextSale(g, now, rng)
}
function botPick(g: GameState, m: Manager): string | null {
  const best = g.sale!.lots.map(id => playerOf(g, id)).filter(p => botPrice(g, m, p) >= p.low!)
    .sort((a, b) => (b.fair * g.taste[`${m.id}:${b.id}`]! - b.low!) - (a.fair * g.taste[`${m.id}:${a.id}`]! - a.low!))[0]
  return best?.id ?? null
}
/** Who is offered for a place: as many as there are managers, all of them good players. A famous club draws from the best, a small one from further down. Empty when no buyer could pay. */
function lotsFor(g: GameState, slot: Position, rng: Rng): string[] {
  const buyers = shuffle(g.managers.filter(m => !m.team[slot]), rng)
  const all = g.players.filter(p => p.slot === slot && !p.owner && !p.last && !g.results.some(x => x.playerId === p.id && x.result.managerId)).sort((a, b) => b.asking - a.asking)
  // A superstar nobody can pay is not on the phone. Cutting his price down to what they have would make him a gift.
  const reach = Math.max(0, ...buyers.map(m => limit(g, m, slot))), paid = all.filter(p => p.startingPrice !== undefined || p.asking * .75 <= reach), pool = paid.length >= g.managers.length + 1 ? paid : all.slice(-g.managers.length - 1)
  if (!buyers.length || !pool.length) return []
  const lots: Player[] = [], n = Math.min(pool.length, Math.max(2, g.managers.length)), width = Math.max(4, Math.ceil(pool.length / 2))
  for (let i = 0; lots.length < n; i++) {
    const m = buyers[i % buyers.length]!, rest = pool.filter(p => !lots.includes(p))
    const from = Math.min(Math.max(0, rest.length - 3), Math.floor((1 - Math.sqrt(m.fame ?? 1)) * .8 * rest.length)), band = rest.slice(from, from + width)
    lots.push(band[Math.floor(rng() * band.length)]!)
  }
  setLotPrices(lots, reach, g.settings)
  return buyers.some(m => lots.some(p => canPay(g, m, slot, p.low!))) ? lots.map(p => p.id) : []
}
/** Selling is over. The bank clears debts, the bench sits down, and whoever still has a hole gets a last call. */
function endSales(g: GameState, now: number, rng: Rng) {
  const s = g.settings
  for (const m of g.managers) {
    while (m.money < need(g, m)) {
      const mine = [...m.bench, ...Object.values(m.team).filter(x => x!.how === 'squad').map(x => x!.playerId)].map(id => playerOf(g, id))
      const gain = (p: Player) => offerFor(p, s) - (!m.bench.includes(p.id) ? s.lastFee : s.bench ? feeAt('BF1', s) : 0)
      const best = mine.sort((a, b) => gain(b) - gain(a))[0]
      if (!best || gain(best) <= 0) { m.money = need(g, m); break }   // nothing left to sell: an emergency loan
      leave(m, best.id, offerFor(best, s), 'debt')
    }
  }
  for (const m of g.managers) {
    Object.assign(m.subs, benchOf(g, m))
    m.bench = m.bench.filter(id => !Object.values(m.subs).some(x => x!.playerId === id))
  }
  g.stage = 'auction'
  for (const p of g.players) if (!p.owner && !p.last && !isPlace(p.slot) && !p.fair) p.fair = Math.max(s.lastFee, even(p.asking))   // the bench prices lean on them
  nextCall(g, now, rng, [])
}
function nextCall(g: GameState, now: number, rng: Rng, past = [...g.sale!.past, g.sale!.slot]) {
  g.round = null
  for (const slot of shuffle(POSITIONS.filter(x => !past.includes(x) && g.managers.some(m => !m.team[x])), rng)) {
    const lots = lotsFor(g, slot, rng)
    if (lots.length) { g.sale = { slot, past, open: false, done: [], lots, call: true, picking: false, picks: {}, want: {}, out: [], gone: [], since: now }; offer(g, now, rng); if (g.sale.picking) return }
    past = [...past, slot]
  }
  // Nobody could or would buy: somebody from the G League plays there.
  for (const m of g.managers) for (const slot of POSITIONS) if (!m.team[slot]) {
    const kid = academy(slot), id = `${m.id}-kid-${slot}`
    g.players.push({ ...kid, id, slot, last: true, owner: m.id, strength: promise(kid), asking: 0, fair: 0, start: 0 })
    m.team[slot] = { playerId: id, price: 0, how: 'last' }
  }
  g.sale = null
  if (g.settings.bench) openBench(g, now, rng)
  else enter(g, 'show', now + SHOW)
}
/** Money and open places if the window closed now. The browser shows the same numbers. */
export function preview(g: { settings: Settings; sale: GameState['sale']; players: { id: string; value?: number; salary?: number; position?: string }[] }, m: Omit<Manager, 'money'> & { money: number | null }): { money: number; open: Position[]; bench: number; need: number; toGo: number; ok: boolean } {
  const price = (id: string) => offerFor(g.players.find(p => p.id === id) ?? {}, g.settings)
  const money = (m.money ?? 0) + m.plan.sell.reduce((sum, id) => sum + price(id), 0)
  const stepsIn = m.plan.use.length && g.sale && !isPlace(g.sale.slot) ? g.sale.slot : null
  const open = POSITIONS.filter(s => s !== stepsIn && !(m.team[s] && !m.plan.sell.includes(m.team[s]!.playerId)))
  const bench = emptyBench(g, m.bench.filter(id => !m.plan.sell.includes(id) && !m.plan.use.includes(id)))
  const need = bench * feeAt('BF1', g.settings)
  const toGo = Math.max(0, m.minSales - m.plan.sell.filter(id => !m.bench.includes(id)).length)
  return { money, open, bench, need, toGo, ok: money >= need && !toGo }
}
function closeMarket(g: GameState, now: number) {
  const s = g.settings
  for (const m of g.managers) {
    // Still in debt: the bank sells, dearest first. Bench players go before a hole is torn into the team.
    while (m.money < need(g, m)) {
      const mine = [...m.bench, ...Object.values(m.team).filter(x => x!.how === 'squad').map(x => x!.playerId)].map(id => playerOf(g, id))
      const gain = (p: Player) => offerFor(p, s) - (!m.bench.includes(p.id) ? s.lastFee : s.bench ? feeAt('BF1', s) : 0)
      const best = mine.sort((a, b) => gain(b) - gain(a))[0]
      if (!best || gain(best) <= 0) { m.money = need(g, m); break }   // nothing left to sell: an emergency loan
      leave(m, best.id, offerFor(best, s), 'debt')
    }
  }
  for (const m of g.managers) {
    Object.assign(m.subs, benchOf(g, m))
    m.bench = m.bench.filter(id => !Object.values(m.subs).some(x => x!.playerId === id))
  }
  g.stage = 'auction'
  g.sale = null
  price(g)
  if (s.studySec) enter(g, 'study', now + s.studySec * 1000)
  else enter(g, 'teams', now + 3000)
}

export const price = (g: GameState) => setPrices(g.players, g.managers.map(m => m.money), g.settings)

// ---------- money ----------
/** May he still get somebody here? A bought player is final, and so is a starter he chose to keep. On the bench a player who came with the club can be replaced. */
const mayBuy = (m: Manager, slot: Slot) => { const at = signingAt(m, slot); return !at || (at.how === 'squad' && isPlace(slot)) }
/** The free bench place for the squad player who would be replaced here, when his manager wants to keep him. */
export function home(g: { settings: Settings; players: { id: string; position?: string }[] }, m: Pick<Manager, 'team' | 'subs' | 'keep'>, slot: Slot): Place | undefined {
  const at = signingAt(m, slot)
  if (!m.keep || isPlace(slot) || at?.how !== 'squad') return undefined
  const p = g.players.find(x => x.id === at.playerId)!, free = placesFor(g.settings.bench).filter(x => !m.subs[x] && suits(p, x))
  return free.find(x => !isFree(x)) ?? free[0]
}
const credit = (g: GameState, m: Manager, slot: Slot) => { const at = signingAt(m, slot); return at?.how === 'squad' && !home(g, m, slot) ? lateOffer(playerOf(g, at.playerId), g.settings) : 0 }
/** What must stay in the bank after this signing: a last option for every other open position. */
const keep = (g: GameState, m: Manager, slot: Slot) => need(g, m) - (signingAt(m, slot) || (withClubs(g) && !isPlace(slot)) ? 0 : feeAt(slot, g.settings)) - (home(g, m, slot) ? feeAt('BF1', g.settings) : 0)
export function limit(g: GameState, m: Manager, slot: Slot): number {
  if (!mayBuy(m, slot)) return 0
  const x = m.money + credit(g, m, slot) - keep(g, m, slot)
  return g.settings.mode === 'classic' ? Math.floor(x / STEP) * STEP : x
}
export const reserved = (g: GameState, m: Manager) => g.phase === 'market' ? preview(g, m).need : need(g, m)
/** In a club story only the managers who picked a player bid for him. */
const invited = (g: GameState, m: Manager) => !g.round?.only || g.round.only.includes(m.id)
const canPay = (g: GameState, m: Manager, slot: Slot, x: number) => mayBuy(m, slot) && invited(g, m) && x <= limit(g, m, slot)

function sign(g: GameState, m: Manager, p: Player, price: number, how: How): Result['replaced'] {
  if (!mayBuy(m, p.slot) || m.money + credit(g, m, p.slot) - price < keep(g, m, p.slot)) throw new Error('Rule broken: this signing is not allowed.')
  const old = signingAt(m, p.slot), late = credit(g, m, p.slot), place = home(g, m, p.slot)
  if (place) m.subs[place] = old
  else if (old) leave(m, old.playerId, late, 'replaced')
  m.money -= price
  putAt(m, p.slot, { playerId: p.id, price, how })
  if (how !== 'last') for (const c of m.cards) if (c.bonus && earns(c.bonus.on, p)) { m.money += c.bonus.pay; c.bonus.paid += c.bonus.pay }
  return old && { playerId: old.playerId, price: late, ...(place && { place }) }
}
/** No more players for this position: whoever still has a hole takes a last option. */
function settle(g: GameState, slot: Slot): Result['lasts'] {
  if (withClubs(g) && !isPlace(slot)) return undefined   // no last options there: the last call and the academy see to it
  if (g.queue.some(id => playerOf(g, id).slot === slot)) return undefined
  const fee = feeAt(slot, g.settings), taken = new Set(g.managers.map(m => signingAt(m, slot)?.playerId))
  const lasts = g.managers.filter(m => !signingAt(m, slot)).map(m => {
    const p = g.players.find(x => x.slot === slot && x.last && !taken.has(x.id))!
    taken.add(p.id)
    sign(g, m, p, fee, 'last')
    return { managerId: m.id, playerId: p.id, price: fee }
  })
  return lasts.length ? lasts : undefined
}
/** The one and only way a round ends. A result never changes afterwards. `m` null = nobody buys him. */
function sell(g: GameState, m: Manager | null, price: number, how: How, now: number) {
  const r = g.round!
  if (r.result) return
  const p = playerOf(g, r.playerId)
  const replaced = m ? sign(g, m, p, price, how) : undefined
  const lasts = settle(g, r.slot)
  const result: Result = { managerId: m?.id ?? null, price, how, ...(r.bids.length > 1 && { bids: r.bids.length }), ...(replaced && { replaced }), ...(lasts && { lasts }) }
  r.price = price; r.leaderId = m?.id ?? null; r.result = result
  g.results.push({ playerId: p.id, result })
  g.bot = null
  enter(g, 'sold', now + SOLD)
}

// ---------- phases ----------
function enter(g: GameState, phase: GameState['phase'], until: number | null) { g.phase = phase; g.until = until; g.ready = [] }

/** The lowest price he can go for. */
const lowest = (g: GameState, p: Player) => withClubs(g) && !isPlace(p.slot) ? p.low ?? p.start : feeAt(p.slot, g.settings)
function openRound(g: GameState, now: number, rng: Rng) {
  const p = playerOf(g, g.queue.shift()!), s = g.settings, floor = lowest(g, p), only = withClubs(g) && g.sale && !isPlace(p.slot) ? g.sale.want[p.id] : undefined, bidMs = isPlace(p.slot) ? Math.min(BENCH_BID, s.bidSec * 1000) : s.bidSec * 1000
  const startPrice = g.returned.includes(p.id) ? floor : p.start
  const drops = Math.ceil((startPrice - floor) / DROP)
  const tickMs = drops ? Math.max(100, Math.min(750, Math.floor(MAX_FALL / drops))) : 750
  const opensAt = now + WHEEL + COUNTDOWN
  g.round = null
  const open = g.managers.filter(m => (!only || only.includes(m.id)) && canPay(g, m, p.slot, floor))
  const sealed = s.mode === 'classic' && s.sealedFinal && open.length === 2
  g.round = {
    number: g.results.length + 1, playerId: p.id, slot: p.slot, opensAt,
    endsAt: s.mode === 'classic' ? opensAt + (sealed ? Math.min(20_000, bidMs) : bidMs) : opensAt + drops * tickMs + FLOOR_WAIT,
    startPrice, floor, tickMs, tickAmount: DROP, price: startPrice, leaderId: null, passed: [], sealed, sealedBids: {}, bids: [], ...(only && { only }),
  }
  if (only) {
    g.sale!.gone.push(p.id)
    // Nobody else went for him: the deal is done at the opening price.
    if (only.length === 1) {
      const m = managerOf(g, only[0]!)!
      g.round.opensAt = now; g.round.endsAt = now; g.round.sealed = false
      if (open.includes(m)) { g.round.bids.push({ managerId: m.id, amount: floor, at: now }); sell(g, m, floor, 'won', now) } else sell(g, null, 0, 'unsold', now)
      return
    }
  }
  enter(g, 'wheel', now + WHEEL)
  planBot(g, opensAt, rng)
}
function afterBreak(g: GameState, now: number, rng: Rng) {
  if (g.round?.only) g.round = null
  // A player nobody is able to buy would only cost time.
  while (g.queue.length && !g.managers.some(m => canPay(g, m, playerOf(g, g.queue[0]!).slot, lowest(g, playerOf(g, g.queue[0]!))))) {
    const p = playerOf(g, g.queue.shift()!), lasts = settle(g, p.slot)
    g.results.push({ playerId: p.id, result: { managerId: null, price: 0, how: 'unsold', ...(lasts && { lasts }) } })
  }
  // A club story: the lots of one place are through, so the next place is decided.
  if (!g.queue.length && withClubs(g) && g.stage !== 'bench') { again(g, now, rng); return }
  if (!g.queue.length && g.stage === 'auction' && g.settings.bench) { openBench(g, now, rng); return }
  if (g.queue.length && !withClubs(g) && g.stage === 'auction' && g.settings.cards === 'both' && !g.shocked && g.results.length >= g.players.filter(p => !p.last && !p.owner && !isPlace(p.slot)).length / 2) {
    g.shocked = true
    g.fresh = []
    deal(g, 'money', rng)
    enter(g, 'cards', now + CARDS_MS * .6)
  } else if (g.queue.length) openRound(g, now, rng)
  else enter(g, 'show', now + SHOW)
}
/** The starting five is complete. The same again for the bench, with what is left. */
function openBench(g: GameState, now: number, rng: Rng) {
  g.stage = 'bench'
  g.round = null
  setBenchPrices(g.players, g.managers.map(m => m.money), g.settings)
  g.queue = shuffle(g.players.filter(p => isPlace(p.slot) && !p.last).map(p => p.id), rng)
  for (const place of placesFor(g.settings.bench)) settle(g, place)   // nobody at all on offer for a place
  enter(g, 'teams', now + Math.max(10, g.settings.breakSec) * 1000)
}
function returnPlayer(g: GameState, now: number, rng: Rng) {
  const id = g.round!.playerId
  g.returned.push(id); g.queue.push(id); g.round = null; g.bot = null
  enter(g, 'teams', now + 3000)
  void rng
}

export function fallingPrice(r: { opensAt: number; startPrice: number; floor: number; tickMs: number; tickAmount: number }, at: number): number {
  return Math.max(r.floor, r.startPrice - Math.max(0, Math.floor((at - r.opensAt) / r.tickMs)) * r.tickAmount)
}
export const leastBid = (r: { leaderId: string | null; price: number; startPrice: number }) => r.leaderId ? r.price + STEP : r.startPrice

/** Everyone who could still bid in a classic round, the leader left out. */
function rivals(g: GameState): Manager[] {
  const r = g.round!
  return g.managers.filter(m => m.id !== r.leaderId && !r.passed.includes(m.id) && canPay(g, m, r.slot, leastBid(r)))
}

// ---------- what people do ----------
/** Returns an error for the sender, or null. `voter` is a seat id, or a watcher id for crowd votes. */
export function act(g: GameState, who: string, a: Action, now: number, rng: Rng, owner: boolean): string | null {
  if (a.type === 'pause') {
    if (!owner) return 'Only the room owner can pause.'
    if (g.pausedAt === null && g.phase !== 'done') g.pausedAt = now
    return null
  }
  if (a.type === 'resume') { if (!owner) return 'Only the room owner can continue.'; resume(g, now); return null }
  if (g.pausedAt !== null) return 'The game is paused.'
  tick(g, now, rng)   // a hammer that is due falls before a late bid counts
  const m = managerOf(g, who), r = g.round

  switch (a.type) {
    case 'claim': {
      if (!m || !r || g.settings.mode !== 'nailbiter') return 'You cannot buy now.'
      if (r.result) {     // too late: only used for the replay line
        if (g.phase === 'sold' && r.result.how === 'won' && m.id !== r.result.managerId && !r.result.runnerUpId && now - r.firstAt! <= REPLAY && r.passed.length === 0) {
          r.result.runnerUpId = m.id; r.result.wonByMs = now - r.firstAt!
        }
        return null
      }
      if (g.phase !== 'bidding' || now < r.opensAt) return 'Not open yet.'
      const price = fallingPrice(r, now)
      if (!mayBuy(m, r.slot)) return 'You already signed a player here.'
      if (!invited(g, m)) return 'You did not go for him.'
      if (!canPay(g, m, r.slot, price)) return 'That is above your limit.'
      r.firstAt = now
      r.bids.push({ managerId: m.id, amount: price, at: now })
      sell(g, m, price, 'won', now)
      return null
    }
    case 'bid': {
      if (!m || !r || r.result || g.settings.mode !== 'classic' || g.phase !== 'bidding' || now < r.opensAt) return 'Bidding is closed.'
      if (!mayBuy(m, r.slot)) return 'You already signed a player here.'
      if (!invited(g, m)) return 'You did not go for him.'
      if (!Number.isSafeInteger(a.amount) || a.amount % STEP !== 0) return 'Bids go in steps of $2m.'
      if (a.amount > limit(g, m, r.slot)) return 'That is above your limit.'
      if (r.sealed) {
        if (a.amount < r.startPrice) return `The lowest bid is $${r.startPrice}m.`
        if (r.sealedBids[m.id]) return 'Your secret bid is already in.'
        r.sealedBids[m.id] = { amount: a.amount, seq: ++g.seq }
        r.passed = r.passed.filter(x => x !== m.id)
      } else {
        if (r.leaderId === m.id) return 'You already lead.'
        if (a.amount < leastBid(r)) return `Too late. The next bid is $${leastBid(r)}m.`
        r.price = a.amount; r.leaderId = m.id
        r.passed = r.passed.filter(x => x !== m.id)
        r.bids.push({ managerId: m.id, amount: a.amount, at: now })
        if (r.endsAt - now < LATE) r.endsAt += EXTRA
        planBot(g, now, rng)
      }
      tick(g, now, rng)
      return null
    }
    case 'pass': {
      if (!m || !r || r.result || g.settings.mode !== 'classic' || g.phase !== 'bidding' || now < r.opensAt) return 'Nothing to pass on.'
      if (r.leaderId === m.id || r.sealedBids[m.id]) return 'You cannot pass after your own bid.'
      if (!r.passed.includes(m.id)) r.passed.push(m.id)
      tick(g, now, rng)
      return null
    }
    case 'ready': {
      if (!m || !WAITS.includes(g.phase)) return null
      if (!g.ready.includes(m.id)) g.ready.push(m.id)
      return null   // the room calls skipIfReady with the people who are online
    }
    case 'pick': {
      const sale = g.sale
      if (!m || g.phase !== 'market' || !sale?.picking) return 'There is nothing to pick now.'
      if (!pickers(g).includes(m)) return 'You are not looking for a player here.'
      if (a.playerId !== null) {
        if (!sale.lots.includes(a.playerId)) return 'He is not on offer.'
        if (!canPay(g, m, sale.slot, playerOf(g, a.playerId).low!)) return 'That is above your limit.'
      }
      sale.picks[m.id] = a.playerId
      g.ready = g.ready.filter(x => x !== m.id)
      return null
    }
    case 'decide': {
      if (!m || g.phase !== 'market' || !g.sale?.open || isPlace(g.sale.slot)) return 'This round is over.'
      const [id] = onSale(g, m)
      if (a.sell) {
        if (!id) return 'You have nobody to trade here.'
        if (m.locked.includes(id)) return 'He cannot be traded.'
        if (m.maxSales < 1) return 'You may not trade anybody else.'
      } else if (mustSell(g, m)) return 'He has to go: you still have to trade, and nobody else is left for it.'
      if (a.use && ((id && !a.sell) || !covers(g, m).length)) return 'Nobody on your bench can step in here.'
      m.plan = { sell: a.sell ? [id!] : [], use: a.use ? covers(g, m) : [] }
      g.ready = g.ready.filter(x => x !== m.id)
      return null
    }
    case 'sell': {
      if (!m || g.phase !== 'market' || !g.sale?.open || !isPlace(g.sale.slot)) return 'This round is over.'
      if (!onSale(g, m).includes(a.playerId)) return 'It is not his turn.'
      if (a.on && m.locked.includes(a.playerId)) return 'He cannot be traded.'
      const others = m.plan.sell.filter(x => x !== a.playerId)
      if (a.on && others.length >= m.maxSales) return `You may trade only ${m.maxSales} more.`
      m.plan.sell = a.on ? [...others, a.playerId] : others
      g.ready = g.ready.filter(x => x !== m.id)
      return null
    }
    case 'next': {
      if (!owner) return 'Only the host can do that.'
      if (g.phase === 'market') return 'This goes on by itself.'
      if (WAITS.includes(g.phase)) { g.until = now; tick(g, now, rng) }
      return null
    }
    case 'keep': {
      if (!m || !g.settings.bench || g.phase === 'done') return 'There is no bench in this game.'
      // The highest bidder may have counted on the money.
      if (r && !r.result && (r.leaderId === m.id || r.sealedBids[m.id])) return 'Not while your bid stands.'
      m.keep = a.on
      return null
    }
    case 'sub': {
      if (!m || (g.phase !== 'show' && g.phase !== 'trade')) return 'Changes are possible before the vote.'
      const error = swapIn(g, m, a.place, a.slot)
      if (!error) g.ready = g.ready.filter(x => x !== m.id)
      return error
    }
    case 'haggle': case 'land': case 'offer': case 'answer': return trade(g, m, a, now, rng)
    case 'skip': {
      if (!owner) return 'Only the room owner can skip.'
      if (g.phase !== 'season' && g.phase !== 'playoffs') return 'There is nothing to skip.'
      if (g.phase === 'season') startPlayoffs(g, now, rng)
      g.season!.night = 99
      finish(g)
      return null
    }
    case 'vote': {
      if (g.phase !== 'vote') return 'Voting is not open.'
      if (!managerOf(g, a.managerId)) return 'No such team.'
      if (a.managerId === who) return 'You cannot vote for your own team.'
      if (m) g.votes[who] = a.managerId; else g.crowd[who] = a.managerId
      return null
    }
  }
}

/** Moves on when every person who is online is ready, or has voted. Call after act and after presence changes. */
/** True when the game moved on. */
export function skipIfReady(g: GameState, online: ReadonlySet<string>, now: number, rng: Rng): boolean {
  if (g.pausedAt !== null) return false
  const people = g.managers.filter(m => !m.bot && online.has(m.id))
  if (!people.length) return false
  // Selling rounds go on by themselves, also when a person hosts: he cannot know who has decided.
  if ((g.settings.host === 'computer' || g.phase === 'market') && WAITS.includes(g.phase) && people.every(m => g.ready.includes(m.id))) {
    // What everybody chose stays on the table for a moment.
    const at = g.phase === 'market' && g.sale && !g.sale.open ? Math.max(now, (g.sale.since ?? now) + SHOWN_AT_LEAST) : now
    const before = g.until
    if (g.until === null || at < g.until) g.until = at
    return tick(g, now, rng) || g.until !== before
  }
  if (g.phase === 'vote' && people.every(m => g.votes[m.id])) { g.until = now; return tick(g, now, rng) }
  return false
}

function resume(g: GameState, now: number) {
  if (g.pausedAt === null) return
  const d = now - g.pausedAt
  g.pausedAt = null
  if (g.until !== null) g.until += d
  if (g.bot) g.bot.at += d
  if (g.window) for (const b of g.window.bots) b.at += d
  if (g.round && !g.round.result) { g.round.opensAt += d; g.round.endsAt += d }
}
export const pause = (g: GameState, now: number) => { if (g.pausedAt === null && g.phase !== 'done') g.pausedAt = now }
export { resume, ratingOf }

/** The next moment at which tick has something to do. */
export function nextAt(g: GameState): number | null {
  if (g.pausedAt !== null || g.phase === 'done') return null
  if (g.phase === 'bidding') return Math.min(g.round!.endsAt, g.bot?.at ?? Infinity)
  const bot = nextBot(g)
  return bot === Infinity ? g.until : Math.min(bot, g.until ?? Infinity)
}

export function tick(g: GameState, now: number, rng: Rng): boolean {
  let changed = false
  for (let i = 0; i < 50 && step(g, now, rng); i++) changed = true
  return changed
}
function step(g: GameState, now: number, rng: Rng): boolean {
  if (g.pausedAt !== null || g.phase === 'done') return false
  const waits = g.settings.host === 'owner' && WAITS.includes(g.phase)
  if (g.phase === 'trade' && (g.until === null || nextBot(g) <= g.until) && runBot(g, now, rng)) return true
  if (g.phase !== 'bidding') {
    if (g.until === null || now < g.until) return false
    switch (g.phase) {
      case 'cards': afterCards(g, now, rng); if (waits && (g.phase as string) !== 'market' && WAITS.includes(g.phase)) g.until = null; return true
      case 'market':
        if (g.sale?.open) closeSale(g, now, rng)
        else if (g.sale?.picking) closePicks(g, now, rng)
        else if (g.sale?.call) nextCall(g, now, rng)
        else nextSale(g, now, rng)
        if (waits && (g.phase as string) !== 'market' && WAITS.includes(g.phase)) g.until = null
        return true
      case 'study': enter(g, 'teams', waits ? null : now + 1000); return true
      case 'teams': afterBreak(g, now, rng); if (waits && WAITS.includes(g.phase)) g.until = null; return true
      case 'wheel': g.phase = 'bidding'; g.until = null; return true
      case 'sold': enter(g, 'teams', g.settings.host === 'owner' ? null : now + g.settings.breakSec * 1000); return true
      case 'show':
        botSubs(g)
        if (g.settings.winner === 'score') startVote(g, now); else startSeason(g, now, rng)
        if (waits && WAITS.includes(g.phase)) g.until = null
        return true
      case 'half':
        if (g.settings.deals && g.reserve.length) openWindow(g, now, rng); else startVote(g, now, rng)
        if (waits && WAITS.includes(g.phase)) g.until = null
        return true
      case 'trade': g.window!.bots = []; g.window!.offers = []; botSubs(g); startVote(g, now, rng); if (waits && WAITS.includes(g.phase)) g.until = null; return true
      case 'vote': if (g.season) { finishSeason(g, now, rng); if (g.settings.host === 'owner') g.until = null } else finish(g); return true
      case 'season': startPlayoffs(g, now, rng); return true
      case 'playoffs': if (!nextNight(g, now)) finish(g); return true
    }
    return false
  }
  const r = g.round!
  if (now < r.opensAt) return false
  if (g.settings.mode === 'nailbiter') {
    if (g.bot && now >= g.bot.at && now < r.endsAt) { const id = g.bot.id; g.bot = null; r.firstAt = now; const price = fallingPrice(r, now), m = managerOf(g, id)!
      if (canPay(g, m, r.slot, price)) { r.bids.push({ managerId: id, amount: price, at: now }); sell(g, m, price, 'won', now) } else planBot(g, now, rng)
      return true }
    if (now < r.endsAt) return false
    forced(g, now, rng)
    return true
  }
  if (r.sealed) {
    const open = g.managers.filter(m => canPay(g, m, r.slot, r.startPrice))
    if (g.bot && now >= g.bot.at) { const m = managerOf(g, g.bot.id)!; g.bot = null; botSealed(g, m); planBot(g, now, rng); return true }
    if (now < r.endsAt && !open.every(m => r.sealedBids[m.id] || r.passed.includes(m.id))) return false
    const best = Object.entries(r.sealedBids).sort(([, a], [, b]) => b.amount - a.amount || a.seq - b.seq)[0]
    if (best) { r.bids = Object.entries(r.sealedBids).map(([managerId, b]) => ({ managerId, amount: b.amount, at: now })); sell(g, managerOf(g, best[0])!, best[1].amount, 'won', now) }
    else unsold(g, now, rng)
    return true
  }
  const live = rivals(g)
  if (!live.length || now >= r.endsAt) {
    if (r.leaderId) sell(g, managerOf(g, r.leaderId)!, r.price, 'won', now)
    else unsold(g, now, rng)
    return true
  }
  if (g.bot && now >= g.bot.at) {
    const m = managerOf(g, g.bot.id)!, least = leastBid(r); g.bot = null
    const want = botPrice(g, m)
    if (!live.includes(m)) { planBot(g, now, rng); return true }
    if (want < least) { r.passed.push(m.id); planBot(g, now, rng); return true }
    const jump = want - least > 24 && rng() < .35 ? 8 : want - least > 12 && rng() < .35 ? 4 : 0
    r.price = least + jump; r.leaderId = m.id
    r.bids.push({ managerId: m.id, amount: r.price, at: now })
    if (r.endsAt - now < LATE) r.endsAt += EXTRA
    planBot(g, now, rng)
    return true
  }
  return false
}
/** Nobody wanted him: back once at the last-option price, then someone has to take him. */
function unsold(g: GameState, now: number, rng: Rng) {
  if (withClubs(g) && !isPlace(g.round!.slot)) { sell(g, null, 0, 'unsold', now); return }   // nobody has to take anybody
  if (g.returned.includes(g.round!.playerId) || g.managers.every(m => signingAt(m, g.round!.slot))) forced(g, now, rng)
  else returnPlayer(g, now, rng)
}
function forced(g: GameState, now: number, rng: Rng) {
  if (withClubs(g) && !isPlace(g.round!.slot)) { sell(g, null, 0, 'unsold', now); return }
  const open = g.managers.filter(m => !signingAt(m, g.round!.slot))
  if (open.length) sell(g, open[Math.floor(rng() * open.length)]!, g.round!.floor, 'floor', now)
  else sell(g, null, 0, 'unsold', now)
}

// ---------- computer managers ----------
/** What it is worth to a computer that a player fits its five, in millions: a point of the squad rating is worth about eight. */
function pleases(g: GameState, m: Manager, p: Player): number {
  const five = Object.fromEntries(Object.entries(m.team).map(([slot, x]) => [slot, playerOf(g, x!.playerId)])), { [p.slot as Position]: _, ...others } = five
  void _
  return 8 * (fitSoFar(others).cost - fitSoFar({ ...others, [p.slot]: p }).cost)
}
function botPrice(g: GameState, m: Manager, p = playerOf(g, g.round!.playerId)): number {
  const fee = feeAt(p.slot, g.settings), now = signingAt(m, p.slot), free = m.money - need(g, m)
  if (!mayBuy(m, p.slot) || !invited(g, m)) return 0
  const taste = Math.max(0, p.fair * g.taste[`${m.id}:${p.id}`]! + (isPlace(p.slot) ? 0 : pleases(g, m, p)))
  if (isPlace(p.slot)) {
    // The bench is the last chance to spend, but it counts for a quarter.
    const sale = g.players.filter(x => isPlace(x.slot) && !x.last && !x.owner), usual = sale.reduce((sum, x) => sum + x.fair, 0) / sale.length
    const gain = now ? 1 - (playerOf(g, now.playerId).strength / p.strength) ** DEPTH : 1
    if (gain < .1) return 0
    const rich = Math.min(1.8, Math.max(.5, free / (usual * (openSubs(g, m).length + 1))))
    return Math.min(limit(g, m, p.slot), Math.max(now ? 0 : fee, taste * rich * Math.min(1, .3 + gain)))
  }
  const open = openPlaces(m)
  if (withClubs(g)) {
    // He pays what the player is worth to him, and keeps a share for the places he still means to open.
    const later = m.plan.sell.filter(id => !m.bench.includes(id)), income = later.reduce((sum, id) => sum + offerFor(playerOf(g, id), g.settings), 0)
    const share = (free + income) / (open + later.length) * (open + later.length > 1 ? 1.5 : 1)
    // A good player at his lowest price beats somebody from the G League.
    return Math.min(limit(g, m, p.slot), Math.max(0, Math.min(taste, Math.max(share, p.low ?? 0))))
  }
  const spare = free, usual = (g.settings.budget - POSITIONS.length * fee) / POSITIONS.length
  const rich = Math.min(1.6, Math.max(.5, spare / open / usual))
  return Math.min(limit(g, m, p.slot), Math.max(fee, taste * rich))
}
/** Trades first who earns the most for the least, and keeps the bargains. He does this without knowing who can be bought. */
function planSales(g: GameState, m: Manager, rng: Rng) {
  const s = g.settings, wish = 30 + rng() * 50
  const p = (id: string) => playerOf(g, id)
  const bench = m.bench.filter(id => p(id).value >= 9 && !m.locked.includes(id)).sort((a, b) => p(b).value - p(a).value)
  const team = Object.values(m.team).map(x => x!.playerId).filter(id => !m.locked.includes(id) && offerFor(p(id), s) > s.lastFee + 2)
    .sort((a, b) => offerFor(p(b), s) / p(b).strength - offerFor(p(a), s) / p(a).strength)
  for (const id of [...team.slice(0, m.minSales), ...bench, ...team.slice(m.minSales)]) {
    const now = preview(g, m)
    if (m.plan.sell.length >= m.maxSales || (now.ok && now.money - now.need >= wish)) break
    m.plan.sell.push(id)
  }
  // Money to spare: the weakest starters go too, as long as each place can get a clearly better player.
  const starters = () => m.plan.sell.filter(id => !m.bench.includes(id))
  for (const id of Object.values(m.team).map(x => x!.playerId).filter(id => !m.locked.includes(id) && !m.plan.sell.includes(id)).sort((a, b) => p(a).strength - p(b).strength)) {
    if (m.plan.sell.length >= m.maxSales || preview(g, m).money / (starters().length + 1) < 1.4 * p(id).value + 6) break
    m.plan.sell.push(id)
  }
}
function planBot(g: GameState, from: number, rng: Rng) {
  const r = g.round!
  g.bot = null
  const start = Math.max(from, r.opensAt)
  if (g.settings.mode === 'nailbiter') {
    // Each computer has a price in mind; the first to reach it presses, with a human delay.
    const plans = g.managers.filter(m => m.bot && botPrice(g, m) >= r.floor).map(m => {
      const drops = Math.max(0, Math.ceil((r.startPrice - botPrice(g, m)) / r.tickAmount))
      return { id: m.id, at: Math.max(start, r.opensAt + drops * r.tickMs) + 180 + Math.floor(rng() * 500) }
    }).sort((a, b) => a.at - b.at)
    g.bot = plans[0] ?? null
    return
  }
  const bots = r.sealed
    ? g.managers.filter(m => m.bot && mayBuy(m, r.slot) && invited(g, m) && !r.sealedBids[m.id] && !r.passed.includes(m.id))
    : rivals(g).filter(m => m.bot)
  if (bots.length) g.bot = { id: bots[Math.floor(rng() * bots.length)]!.id, at: start + 900 + Math.floor(rng() * 2600) }
}
function botSealed(g: GameState, m: Manager) {
  const r = g.round!, x = Math.floor(botPrice(g, m) / STEP) * STEP
  if (x >= r.startPrice && canPay(g, m, r.slot, x)) r.sealedBids[m.id] = { amount: x, seq: ++g.seq }
  else r.passed.push(m.id)
}

// ---------- the end ----------
export const teamStrength = (g: GameState, m: Pick<Manager, 'team' | 'subs'>): number => ratingOf(g, m).net
/** A bench player and a starter change places. */
function swapIn(g: GameState, m: Manager, place: Place, slot: Position): string | null {
  const up = m.subs[place], down = m.team[slot]
  if (!up || !down) return 'Nobody is there.'
  if (!fits(playerOf(g, up.playerId), slot)) return `He does not play ${SLOT_NAME[slot].toLowerCase()}.`
  m.team[slot] = up; m.subs[place] = down
  return null
}
/** Computers bring on whoever makes the squad better. */
function botSubs(g: GameState) {
  for (const m of g.managers) if (m.bot) for (const place of placesFor(g.settings.bench)) for (const slot of POSITIONS) {
    const before = teamStrength(g, m)
    if (m.subs[place] && m.team[slot] && swapIn(g, m, place, slot) === null && teamStrength(g, m) <= before) { const x = m.subs[place]!; m.subs[place] = m.team[slot]!; m.team[slot] = x }
  }
}
/** What the rating part looks at: the team, or how much better it became. */
const merit = (g: GameState, m: Manager) => teamStrength(g, m) + m.head - (withClubs(g) && g.settings.judge === 'improved' ? m.startStrength * IMPROVED : 0)
function startVote(g: GameState, now: number, rng?: Rng) {
  enter(g, 'vote', now + VOTE)
  if (g.managers.length === 2) { if (g.season) finishSeason(g, now, rng!); else finish(g); return }   // two votes would only cancel each other out
  for (const m of g.managers) if (m.bot) g.votes[m.id] = g.managers.filter(x => x !== m).sort((a, b) => merit(g, b) - merit(g, a))[0]!.id
}
function finish(g: GameState) {
  const { votes, most } = countVotes(g), rating = Object.fromEntries(g.managers.map(m => [m.id, ratingOf(g, m)]))
  // Two managers cannot vote for each other in any useful way: then the rating is the whole score.
  const vote = g.managers.length > 2, best = Math.max(...g.managers.map(m => merit(g, m)))
  const points = Object.fromEntries(g.managers.map(m => {
    const r = ratingPoints(best - merit(g, m), vote ? RATING : 100), v = vote ? VOTES * votes[m.id]! / most : 0
    return [m.id, { rating: r, votes: v, total: r + v }]
  }))
  const order = [...g.managers].sort((a, b) => (Math.abs(points[b.id]!.total - points[a.id]!.total) > 1e-9 ? points[b.id]!.total - points[a.id]!.total : 0) || merit(g, b) - merit(g, a) || b.money - a.money)
  const [a, b] = order as [Manager, Manager]
  const by: Outcome['by'] = merit(g, a) < best ? 'votes' : points[a.id]!.total === points[b.id]!.total && merit(g, b) === best ? 'money' : 'rating'
  g.outcome = g.season ? { winnerId: g.season.order[0]!, votes, rating, points, by: 'court', order: g.season.order } : { winnerId: a.id, votes, rating, points, by, order: order.map(m => m.id) }
  enter(g, 'done', null)
}

// ---------- what one person may see ----------
export function viewGame(g: GameState, who: string): GameView {
  const { queue, bot, taste, players, crowd, votes, round, managers, cardsAt, reserve, season, window: trades, ...open } = g
  void bot; void taste; void cardsAt; void reserve
  const done = g.phase === 'done', setup = g.stage === 'setup'
  // Until the five positions are through, nobody sees a bench: not even his own. Who steps in is a matter of knowing your squad.
  const dark = withClubs(g) && setup && !(g.sale && isPlace(g.sale.slot)), benched = new Set(dark ? managers.flatMap(m => m.bench) : [])
  const inTeam = new Set(managers.flatMap(m => [...Object.values(m.team), ...Object.values(m.subs)].map(x => x!.playerId)))
  const told = new Set(managers.flatMap(m => m.sold.map(x => x.playerId)))
  const sold = new Set(g.results.map(x => x.playerId))
  // In a club story nobody knows who can be bought before he is offered: not even that somebody is there.
  const shown: PublicPlayer[] = players.filter(p => p.owner ? !benched.has(p.id) && (setup || inTeam.has(p.id) || told.has(p.id)) : !withClubs(g) || done || inTeam.has(p.id) || sold.has(p.id) || !!g.sale?.lots.includes(p.id) || p.midseason || (g.stage === 'bench' && isPlace(p.slot))).map(p => {
    if (p.last && !inTeam.has(p.id) && !g.settings.showLast) return { id: p.id, slot: p.slot, last: true }
    const { strength, asking, fair, start, gem, ...rest } = p
    void asking
    // On the market at midseason: his team tells its price, not what he is worth.
    if (p.midseason && !inTeam.has(p.id) && !told.has(p.id) && !done) { const { value, salary, ...x } = rest; void value; void salary; return x }
    // Before the market closes nobody knows how much money will be in the room, so there are no prices yet.
    return { ...rest, ...((!setup || withClubs(g)) && !p.owner && { start }), ...(!p.owner && (sold.has(p.id) || done) && { fair }), ...(done && { strength }), ...(gem && (inTeam.has(p.id) || done) && { gem }) }
  })
  const known = new Set(shown.map(p => p.id))
  // Nothing about the order of the queue may leak; the list order itself is by position.
  let r: GameView['round'] = null
  if (round) { const { sealedBids, ...x } = round; r = { ...x, sealedIn: Object.keys(sealedBids), ...(sealedBids[who] && { mySealed: sealedBids[who]!.amount }) } }
  const seen = (id: string) => done || g.settings.showMoney || id === who
  return {
    ...structuredClone(open),
    managers: structuredClone(managers).map(m => {
      // Who found no seat when the trades closed is gone from the list, so his id says nothing to the browser.
      const unseen = { bench: m.bench.filter(id => known.has(id)), cover: {} as Manager['cover'] }
      if (m.id !== who) return { ...m, ...unseen, money: seen(m.id) ? m.money : null, keep: false, plan: { sell: [], use: [] } }
      // His own: that there is a bench option for a place, never who.
      return { ...m, ...unseen, cover: Object.fromEntries(POSITIONS.filter(x => covers(g, m, x).length).map(x => [x, '?'])), plan: { sell: m.plan.sell, use: dark ? m.plan.use.map(() => '?') : m.plan.use } }
    }),
    players: shown, round: r && structuredClone(r),
    season: season && {
      ...structuredClone(season), lines: Object.fromEntries(Object.entries(season.lines).map(([id, { z, ...x }]) => { void z; return [id, x] })),
      series: structuredClone(seenAt(season.series, season.night)), mvp: done ? season.mvp : null, order: done ? season.order : [],
    },
    window: trades && { ...structuredClone(trades), floors: {}, bots: [], talks: trades.talks[who] ? { [who]: structuredClone(trades.talks[who]!) } : {}, offers: trades.offers.filter(o => o.from === who || o.to === who).map(o => ({ ...o })) },
    sale: g.sale && { ...structuredClone(g.sale), picks: who in g.sale.picks ? { [who]: g.sale.picks[who]! } : {} },
    limits: Object.fromEntries(g.managers.filter(m => seen(m.id)).map(m => [m.id, round && !round.result ? Math.max(0, limit(g, m, round.slot)) : g.sale?.picking ? Math.max(0, limit(g, m, g.sale.slot)) : 0])),
    reserved: Object.fromEntries(g.managers.filter(m => seen(m.id)).map(m => [m.id, reserved(g, m)])),
    upcoming: queue.length + (g.stage === 'bench' ? 0 : players.filter(p => isPlace(p.slot) && !p.last && !p.owner).length), total: players.filter(p => !p.last && !p.owner && !p.midseason).length,
    voted: Object.keys(votes), myVote: votes[who] ?? crowd[who] ?? null,
  }
}
