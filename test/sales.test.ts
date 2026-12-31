import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, isPlace, POSITIONS, type Action, type GameState, type ListPlayer, type Player, type Position, type Settings, type Slot } from '../src/shared/types'
import { act, covers, mustSell, newGame, nextAt, onSale, pause, resume, SALES, skipIfReady, SOLD_SHOWN, tick, viewGame } from '../src/shared/game'
import { fits } from '../src/shared/clubs'
import { offerFor, setLotPrices, even } from '../src/shared/value'
import { STARTER } from '../src/shared/starter'

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647
const rng = seeded(8)
const POS = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C', 'SG', 'PF'] as const
const LIST: ListPlayer[] = [...STARTER, ...['Alpha Aces', 'Beta Bears'].flatMap((club, c) => POS.map((position, i) => ({
  name: `${club.slice(0, 3)} ${String.fromCharCode(65 + i)}`, position, club, colors: ['#112233', '#ffffff'] as [string, string], value: 9 + c * 2 + (i * 7) % 24, age: 18 + (i * 5) % 17 })))]
/** Two people and some computers, in the first selling round. */
function game(over: Partial<Settings> = {}, bots = 0, seed = 3) {
  const who = Array.from({ length: 2 + bots }, (_, i) => ({ id: 'm' + i, name: 'P' + i, paddle: i + 1, bot: i > 1, club: ['Alpha Aces', 'Beta Bears'][i % 2]! }))
  const g = newGame(who, LIST, { ...DEFAULT_SETTINGS, winner: 'score', scenario: 'custom', studySec: 60, budget: 110, bench: 0, cards: 'off', minSales: 0, maxSales: 6, ...over }, 0, seeded(seed))
  while (g.phase !== 'market') tick(g, nextAt(g)!, seeded(seed))
  return g
}
const now = (g: GameState) => g.until! - 1
const go = (g: GameState, who: string | null, a: Action) => act(g, who!, a, g.phase === 'bidding' ? Math.max(g.round!.opensAt, 0) + 1 : now(g), rng, false)
/** To the next moment of the game. */
const on = (g: GameState) => tick(g, nextAt(g)!, rng)
const selling = (g: GameState) => g.stage === 'setup' && g.phase !== 'done'
/** To the next round where people choose. */
const next = (g: GameState) => { do on(g); while (selling(g) && !(g.phase === 'market' && g.sale!.open)) }
/** To the moment the choices are shown. */
const shown = (g: GameState) => { while (!(g.phase === 'market' && !g.sale!.open)) on(g) }
/** To the open bidding for the next lot. */
const lot = (g: GameState) => { while (g.phase !== 'bidding') on(g); return g.round! }
const upTo = (g: GameState, slot: string) => { while (selling(g) && !(g.phase === 'market' && g.sale!.slot === slot && g.sale!.open)) on(g) }
/** Puts one round on the table, as if it had been drawn. */
const deal = (g: GameState, slot: Slot, past: Slot[] = []) => { g.sale = { slot, past, open: true, done: [], lots: [], picking: false, picks: {}, want: {}, out: [], gone: [] }; g.ready = [] }
const me = (g: GameState) => g.managers[0]!
const player = (g: GameState, id: string) => g.players.find(p => p.id === id)!
const value = (g: GameState, id: string) => offerFor(player(g, id), g.settings)
const SELL: Action = { type: 'decide', sell: true, use: false }, KEEP: Action = { type: 'decide', sell: false, use: false }, BENCH: Action = { type: 'decide', sell: true, use: true }

describe('keep or sell, position by position', () => {
  it('draws the five positions in a random order, then the bench, and nobody buys when nobody sells', () => {
    const orders = new Set<string>(), firsts = new Set<string>()
    for (let seed = 1; seed < 40; seed++) {
      const g = game({}, 0, seed * 5e7), draw = seeded(seed * 77), seen: Slot[] = []
      while (selling(g)) { if (g.sale!.open) { expect(g.sale!.past).toEqual(seen); seen.push(g.sale!.slot) } expect(g.sale!.lots).toEqual([]); tick(g, g.until!, draw) }
      expect([...seen.slice(0, 5)].sort()).toEqual([...POSITIONS].sort()); expect([...seen.slice(5)].sort()).toEqual(['BBI', 'BGU', 'BWI'])
      expect(g.phase).toBe('show'); expect(g.sale).toBeNull(); orders.add(seen.join()); firsts.add(seen[0]!)
      for (const m of g.managers) expect(Object.values(m.team).every(x => x!.how === 'squad')).toBe(true)
    }
    expect(orders.size).toBeGreaterThan(30); expect(firsts.size).toBe(5)
  })
  it('gives each round its own time, and shows the choices for a moment', () => {
    const g = game({ sellSec: 30 }), t = g.until!
    on(g); expect(g.sale!.open).toBe(false); expect(g.until! - t).toBe(SOLD_SHOWN)
    const at = g.until!; on(g); expect(g.until! - at).toBe(30_000)
    while (!isPlace(g.sale!.slot)) on(g); const before = g.until!; on(g); on(g); expect(g.until! - before).toBe(SOLD_SHOWN + 45_000)
  })
  it('keeps a choice secret until everybody has chosen, then shows it to all', () => {
    const g = game({}, 0, 11); deal(g, 'PG'); const id = me(g).team.PG!.playerId
    expect(go(g, 'm0', SELL)).toBeNull()
    expect(viewGame(g, 'm0').managers[0]!.plan.sell).toEqual([id])
    for (const who of ['m1', null]) { const v = viewGame(g, who!); expect(v.managers[0]!.plan).toEqual({ sell: [], use: [] }); expect(v.sale!.done).toEqual([]) }
    on(g)
    expect(viewGame(g, 'm1').sale!.done).toEqual([{ managerId: 'm0', kept: [], sold: [{ playerId: id, price: value(g, id) }] }, { managerId: 'm1', kept: [g.managers[1]!.team.PG!.playerId], sold: [] }])
  })
  it('refuses what is not his to decide', () => {
    const g = game(); deal(g, 'PG'); const m = me(g)
    expect(go(g, 'm0', { type: 'decide', sell: false, use: true })).not.toBeNull()                    // nobody goes, so nobody steps in
    expect(go(g, 'm0', { type: 'sell', playerId: m.bench[0]!, on: true })).not.toBeNull()             // the bench comes later
    expect(go(g, 'nobody', SELL)).not.toBeNull()
    m.locked.push(m.team.PG!.playerId); expect(go(g, 'm0', SELL)).not.toBeNull()
    on(g); expect(go(g, 'm0', SELL)).not.toBeNull()                                                    // the choices are on the table
    expect(m.sold).toEqual([])
  })
  it('keeps everybody when nobody chooses, but the last ones go when too few were sold', () => {
    const g = game({ minSales: 3 }), m = me(g); while (g.sale!.past.length < 2) next(g)
    expect(m.sold).toEqual([]); expect(mustSell(g, m)).toBe(true)
    expect(go(g, 'm0', KEEP)).not.toBeNull(); expect(go(g, 'm0', SELL)).toBeNull()
    while (selling(g) && !isPlace(g.sale!.slot)) next(g)
    expect(m.sold).toHaveLength(3); expect(m.minSales).toBe(0)
    const early = game({ minSales: 1 }); deal(early, 'PG'); go(early, 'm0', SELL)
    while (selling(early)) { if (early.phase === 'market' && early.sale!.open) expect(mustSell(early, me(early))).toBe(false); on(early) }
    expect(me(early).sold).toHaveLength(1); expect(early.managers[1]!.sold).toHaveLength(1)
  })
  it('counts around players the board does not let him sell', () => {
    const g = game({ minSales: 2 }), m = me(g); m.locked.push(m.team.C!.playerId)
    deal(g, 'SF', ['PG', 'SG']); expect(mustSell(g, m)).toBe(true); deal(g, 'SG', ['PG']); expect(mustSell(g, m)).toBe(false)
    while (selling(g) && !isPlace(g.sale!.slot)) next(g)
    expect(m.sold).toHaveLength(2); expect(m.team.C!.how).toBe('squad')
  })
  it('stops at the most he may sell', () => {
    const g = game({ maxSales: 2 }), m = me(g)
    for (let i = 0; i < 2; i++) { expect(go(g, 'm0', SELL)).toBeNull(); next(g) }
    expect(go(g, 'm0', SELL)).not.toBeNull()
    while (selling(g)) on(g); expect(m.sold).toHaveLength(2)
  })
  it('decides about the bench line by line, with everybody in sight', () => {
    const g = game({ bench: 3, maxSales: 2 }), m = me(g); upTo(g, 'BGU'); const mine = onSale(g, m)
    expect(mine.length).toBeGreaterThan(1); expect(mine.every(id => ['PG', 'SG'].includes(player(g, id).position!))).toBe(true)
    expect(viewGame(g, 'm0').managers[0]!.bench).toEqual(m.bench); expect(viewGame(g, 'm0').players.some(p => p.id === mine[0])).toBe(true)
    expect(go(g, 'm0', SELL)).not.toBeNull()
    expect(go(g, 'm0', { type: 'sell', playerId: m.bench.find(id => !mine.includes(id))!, on: true })).not.toBeNull()
    for (const id of mine.slice(0, 2)) expect(go(g, 'm0', { type: 'sell', playerId: id, on: true })).toBeNull()
    if (mine[2]) expect(go(g, 'm0', { type: 'sell', playerId: mine[2], on: true })).not.toBeNull()
    expect(go(g, 'm0', { type: 'sell', playerId: mine[1]!, on: false })).toBeNull(); on(g)
    expect(m.sold.map(x => x.playerId)).toEqual([mine[0]]); expect(m.bench).toContain(mine[1]); expect(m.minSales).toBe(0)
  })
  it('goes on as soon as all people have chosen, also when a person hosts, and a new choice takes the old one back', () => {
    for (const host of ['computer', 'owner'] as const) {
      const g = game({ host }, 1), all = new Set(['m0', 'm1'])
      expect(g.until).not.toBeNull(); expect(act(g, 'm0', { type: 'next' }, now(g), rng, true)).not.toBeNull()
      go(g, 'm0', { type: 'ready' }); skipIfReady(g, all, now(g), rng); expect(g.sale!.open).toBe(true)
      go(g, 'm0', KEEP); expect(g.ready).not.toContain('m0')
      go(g, 'm0', { type: 'ready' }); go(g, 'm1', { type: 'ready' }); skipIfReady(g, all, now(g), rng); expect(g.sale!.open).toBe(false)
      expect(g.until).not.toBeNull()
    }
  })
  it('does not wait for people who have nothing to choose', () => {
    const g = game({ maxSales: 1 }); deal(g, 'SG')
    for (const who of ['m0', 'm1']) go(g, who, BENCH)
    on(g); expect(me(g).maxSales).toBe(0); expect(g.sale!.lots).toEqual([]); on(g); expect(g.sale).toMatchObject({ past: ['SG'], open: false })
  })
  it('stands still in a pause', () => {
    const g = game(), t = g.until!, { slot } = g.sale!; pause(g, t - 5000); expect(go(g, 'm0', SELL)).not.toBeNull()
    tick(g, t + 60_000, rng); expect(g.sale).toMatchObject({ slot, open: true }); resume(g, t + 60_000); expect(g.until).toBe(t + 65_000)
  })
  it('every place in the order is one position or one line of the bench', () => { expect(SALES.filter(s => !isPlace(s))).toEqual([...POSITIONS]) })
})

describe('the bench option', () => {
  it('is one player for each position, the best of the bench there, and nobody twice', () => {
    const g = game(), m = me(g), ids = Object.values(m.cover)
    expect(new Set(ids).size).toBe(ids.length); expect(ids.every(id => m.bench.includes(id!))).toBe(true)
    for (const [slot, id] of Object.entries(m.cover)) expect(fits(player(g, id!), slot as Position)).toBe(true)
  })
  it('steps in unseen: no name, no value, not even his own bench is shown before the positions are through', () => {
    const g = game({}, 1), m = me(g); upTo(g, 'C'); const sub = covers(g, m)[0]!, st = m.team.C!.playerId, money = m.money
    for (const who of ['m0', 'm1', null]) {
      const v = viewGame(g, who!), text = JSON.stringify(v)
      for (const x of g.managers) for (const id of x.bench) { expect(text.includes(`"${id}"`)).toBe(false); expect(text.includes(player(g, id).name)).toBe(false) }
      expect(v.managers.every(x => x.bench.length === 0)).toBe(true)
      expect(v.managers[0]!.cover).toEqual(who === 'm0' ? Object.fromEntries(Object.keys(m.cover).map(k => [k, '?'])) : {})
    }
    expect(go(g, 'm0', BENCH)).toBeNull(); expect(viewGame(g, 'm0').managers[0]!.plan).toEqual({ sell: [st], use: ['?'] })
    shown(g)
    expect(m.team.C).toMatchObject({ playerId: sub, how: 'squad' }); expect(m.bench).not.toContain(sub); expect(m.money).toBe(money + value(g, st))
    expect(g.sale!.done[0]!.use).toBe(sub); expect(viewGame(g, 'm1').players.find(p => p.id === sub)!.name).toBe(player(g, sub).name)
    expect(covers(g, m, 'C')).toEqual([])
  })
  it('can take a place that was open already, and is refused where there is none', () => {
    const g = game(), m = me(g); delete m.team.SG; deal(g, 'SG'); const sub = covers(g, m)[0]!
    expect(go(g, 'm0', BENCH)).not.toBeNull(); expect(go(g, 'm0', { type: 'decide', sell: false, use: true })).toBeNull(); on(g)
    expect(m.team.SG!.playerId).toBe(sub); expect(m.sold).toEqual([]); expect(g.sale!.lots).toEqual([])
    const h = game(); delete me(h).cover.PG; deal(h, 'PG'); expect(go(h, 'm0', BENCH)).not.toBeNull()
  })
})

describe('buying right after selling', () => {
  it('says so when ready people move the game on, also from one selling round straight into the next', () => {
    const g = game({}, 0, 7), all = new Set(['m0', 'm1']), ready = () => { for (const id of all) act(g, id, { type: 'ready' }, g.until! - 1, rng, false) }
    ready(); const t = g.until! - 1; expect(skipIfReady(g, all, t, rng)).toBe(true); expect(g.sale!.open).toBe(false); const slot = g.sale!.slot
    ready(); expect(skipIfReady(g, all, t + 1000, rng)).toBe(true); expect(g.until).toBe(t + 4000); expect(g.sale!.slot).toBe(slot)   // the choices stay on the table for a moment
    expect(skipIfReady(g, all, t + 2000, rng)).toBe(false)
    expect(skipIfReady(g, all, t + 4000, rng)).toBe(true); expect(g.phase).toBe('market'); expect(g.sale!.slot).not.toBe(slot)
  })
  const pick = (g: GameState, who: string, playerId: string | null) => go(g, who, { type: 'pick', playerId })
  it('offers as many good players as there are managers, and only then says who', () => {
    const g = game({}, 0, 5); deal(g, 'SF')
    const hidden = () => { for (const who of ['m0', 'm1', null]) { const text = JSON.stringify(viewGame(g, who!)); for (const p of g.players) if (!p.owner) expect(text.includes(`"${p.id}"`)).toBe(false) } }
    hidden(); go(g, 'm0', SELL); hidden(); const t = g.until!; on(g)
    const lots = g.sale!.lots.map(id => player(g, id))
    expect(lots).toHaveLength(2); expect(g.sale!.picking).toBe(true); expect(g.until! - t).toBe(30_000); expect(g.ready).toEqual(['m1'])
    for (const p of lots) { expect(p.slot).toBe('SF'); expect(p.last).toBe(false); expect(p.value).toBeGreaterThanOrEqual(4); expect(p.low).toBeGreaterThanOrEqual(4); expect(p.start).toBe(p.low); expect(p.low).toBeLessThanOrEqual(p.value * 1.1 + 4) }
    for (const who of ['m0', 'm1', null]) {
      const v = viewGame(g, who!)
      expect(v.players.filter(p => !player(g, p.id).owner).map(p => p.id).sort()).toEqual([...g.sale!.lots].sort())
      expect(v.players.find(p => p.id === lots[0]!.id)).toMatchObject({ name: lots[0]!.name, start: lots[0]!.start }); expect('cardsAt' in v).toBe(false)
    }
  })
  it('gives him the player he alone picked for the opening price, and who kept his man only watches', () => {
    const g = game({}, 0, 5); deal(g, 'SF'); const m = me(g), kept = g.managers[1]!.team.SF!.playerId; go(g, 'm0', SELL); shown(g)
    const money = m.money, [first, second] = g.sale!.lots, low = player(g, first!).low!
    expect(pick(g, 'm1', first!)).toMatch(/not looking/); expect(pick(g, 'm0', 'nobody')).toMatch(/not on offer/)
    expect(pick(g, 'm0', second!)).toBeNull(); expect(pick(g, 'm0', first!)).toBeNull()                                // he may change his mind
    expect(viewGame(g, 'm0').sale!.picks).toEqual({ m0: first }); expect(viewGame(g, 'm1').sale!.picks).toEqual({}); expect(viewGame(g, null!).sale!.picks).toEqual({})
    on(g)
    expect(g.phase).toBe('sold'); expect(g.round).toMatchObject({ playerId: first, only: ['m0'], result: { managerId: 'm0', price: low, how: 'won' } })
    expect(m.team.SF).toMatchObject({ playerId: first, how: 'won' }); expect(m.money).toBe(money - low); expect(g.managers[1]!.team.SF!.playerId).toBe(kept)
    next(g); expect(g.sale).toMatchObject({ past: ['SF'], open: true }); expect(g.round).toBeNull(); expect(g.results).toHaveLength(1)   // the other option never had a round
  })
  it('makes it a bidding war when two pick the same player, and the loser picks again from the rest', () => {
    const g = game({}, 0, 5); deal(g, 'C'); go(g, 'm0', SELL); go(g, 'm1', SELL); shown(g); expect(g.sale!.lots).toHaveLength(2)
    const [first, other] = g.sale!.lots
    pick(g, 'm0', first!); pick(g, 'm1', first!); on(g); expect(g.sale!.want).toEqual({ [first!]: ['m0', 'm1'] })
    const r = lot(g), t = r.opensAt + 1, bid = (who: string, amount: number, at: number) => act(g, who, { type: 'bid', amount }, at, rng, false)
    expect(r).toMatchObject({ playerId: first, only: ['m0', 'm1'] })
    expect(bid('m0', r.startPrice, t)).toBeNull(); expect(bid('m1', r.startPrice + 2, t + 1)).toBeNull(); expect(bid('m0', r.startPrice + 8, t + 2)).toBeNull()
    expect(bid('m1', r.startPrice + 8, t + 3)).not.toBeNull(); tick(g, r.endsAt + 6000, rng)
    expect(r.result).toMatchObject({ managerId: 'm0', price: r.startPrice + 8 })
    shown(g); expect(g.sale).toMatchObject({ slot: 'C', picking: true, lots: [other], gone: [first] }); expect(g.ready).toEqual(['m0'])
    expect(pick(g, 'm0', other!)).toMatch(/not looking/); expect(pick(g, 'm1', other!)).toBeNull(); on(g)
    expect(g.round!.result).toMatchObject({ managerId: 'm1', price: player(g, other!).low }); expect(g.managers[1]!.team.C!.playerId).toBe(other)
  })
  it('keeps a manager out of a fight he did not pick', () => {
    const g = game({}, 1, 5); for (const m of g.managers) m.bot = false; deal(g, 'C'); for (const m of g.managers) go(g, m.id, SELL); shown(g); expect(g.sale!.lots).toHaveLength(3)
    const [a, b] = g.sale!.lots; pick(g, 'm0', a!); pick(g, 'm1', a!); pick(g, 'm2', b!); on(g)
    expect(g.round).toMatchObject({ playerId: b, only: ['m2'] }); expect(g.round!.result!.managerId).toBe('m2')        // the quiet deal comes first
    const r = lot(g); expect(r.playerId).toBe(a)
    expect(go(g, 'm2', { type: 'bid', amount: r.startPrice })).toMatch(/already signed/)
    g.managers[2]!.team = { ...g.managers[2]!.team }; delete g.managers[2]!.team.C
    expect(go(g, 'm2', { type: 'bid', amount: r.startPrice })).toMatch(/did not go for him/)
  })
  it('forces nobody: who picks none waits for the last call, and then gets somebody from the G League', () => {
    const g = game({}, 0, 5); deal(g, 'PG'); go(g, 'm0', SELL); const m = me(g)
    shown(g); expect(pick(g, 'm0', null)).toBeNull(); on(g); expect(g.sale!.slot).not.toBe('PG')
    while (g.stage === 'setup') on(g)
    expect(m.team.PG).toBeUndefined(); expect(g.results).toEqual([])
    expect(g.sale).toMatchObject({ slot: 'PG', call: true, open: false, picking: true }); expect(g.sale!.lots).toHaveLength(2); expect(g.phase).toBe('market')
    while (g.phase !== 'show') on(g)
    expect(player(g, m.team.PG!.playerId)).toMatchObject({ club: 'G League', value: 2 }); expect(m.team.PG).toMatchObject({ price: 0, how: 'last' }); expect(Object.keys(m.team)).toHaveLength(5)
    expect(g.players.some(p => p.last && !p.owner && !isPlace(p.slot))).toBe(false)
  })
  it('sells in the last call what was too dear before', () => {
    const g = game({ budget: -60, maxSales: 9 }, 0, 5); deal(g, 'PG'); go(g, 'm0', SELL); const m = me(g); shown(g)
    expect(m.money).toBeLessThan(0); expect(g.sale!.lots).toEqual([])                                                 // in debt: nothing to bid with
    while (g.stage === 'setup') { if (g.phase === 'market' && g.sale!.open && !isPlace(g.sale!.slot) && m.money < 40) go(g, 'm0', SELL); on(g) }
    expect(m.money).toBeGreaterThan(0)
    let bought = 0
    while (g.phase !== 'show') { if (g.phase === 'market' && g.sale!.picking && !m.team[g.sale!.slot as Position] && pick(g, 'm0', g.sale!.lots.find(id => player(g, id).low! <= m.money) ?? null) === null) bought++; on(g) }
    expect(bought).toBeGreaterThan(0); expect(Object.keys(m.team)).toHaveLength(5); expect(m.money).toBeGreaterThanOrEqual(0)
    expect(Object.values(m.team).some(x => x!.how === 'won')).toBe(true)
  })
  it('offers a famous club the best, and a small one players of its own size', () => {
    const big: number[] = [], small: number[] = []
    for (let seed = 1; seed < 30; seed++) {
      const g = game({}, 0, seed * 31); me(g).fame = 1; g.managers[1]!.fame = .05; deal(g, 'C'); go(g, 'm0', SELL); shown(g)
      big.push(...g.sale!.lots.map(id => player(g, id).value))
      const h = game({}, 0, seed * 31); me(h).fame = .05; h.managers[1]!.fame = 1; deal(h, 'C'); go(h, 'm0', SELL); shown(h)
      small.push(...h.sale!.lots.map(id => player(h, id).value))
    }
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
    expect(mean(big)).toBeGreaterThan(mean(small) * 1.5); expect(new Set(big).size).toBeGreaterThan(2)
    const g = game(); expect(me(g).fame).toBeGreaterThan(0); expect(me(g).fame).toBeLessThanOrEqual(1)
  })
  it('asks more for the best on offer when he is world class, and never lets a price fall under its floor', () => {
    const p = (asking: number, top: boolean, club = 'Utah Jazz'): Player => ({ name: 'x' + asking, position: 'C', club, colors: ['#000000', '#ffffff'], value: asking, age: 25, top, id: 'x' + asking, slot: 'C', last: false, strength: 1, asking, fair: 0, start: 0 })
    const s = { ...DEFAULT_SETTINGS, winner: 'score' as const, scenario: 'rebuild' as const, tax: true }, lots = [p(40, true), p(80, true), p(20, false)]
    setLotPrices(lots, 1000, s)
    expect(lots.map(x => x.dear)).toEqual([false, true, false]); expect(lots.map(x => x.start)).toEqual([34, 82, 18]); expect(lots.map(x => x.fair)).toEqual([40, 96, 20])   // a little under his worth; a fifth above it when his team does not want to let him go
    const plain = [p(80, false), p(40, true)]; setLotPrices(plain, 1000, s); expect(plain.map(x => x.dear)).toEqual([false, false])
    const poor = [p(80, true), p(3, false), p(40, false, 'Boston Celtics')]; setLotPrices(poor, 40, s); expect(poor.map(x => x.low)).toEqual([34, 4, 38])   // what the richest buyer can open with, never under the lowest price, the tax on top
    const nail = [p(40, false)]; setLotPrices(nail, 1000, { ...s, mode: 'nailbiter' }); expect(nail[0]).toMatchObject({ low: 34, start: 60 })
    const war = (g: GameState) => { deal(g, 'SF'); go(g, 'm0', SELL); go(g, 'm1', SELL); shown(g); const id = g.sale!.lots[0]!; pick(g, 'm0', id); pick(g, 'm1', id); return lot(g) }
    const g = game({ mode: 'nailbiter' }, 0, 5), r = war(g)
    expect(r.floor).toBe(player(g, r.playerId).low); expect(r.startPrice).toBeGreaterThan(r.floor); expect(r.tickMs).toBeLessThanOrEqual(750)
    expect(act(g, 'm0', { type: 'claim' }, r.endsAt - 100, rng, false)).toBeNull(); expect(r.result).toMatchObject({ managerId: 'm0', price: r.floor })
    const h = game({ mode: 'nailbiter' }, 0, 5), q = war(h); tick(h, q.endsAt, rng); expect(q.result).toMatchObject({ managerId: null, how: 'unsold' })
  })
})

describe('cards in a club story', () => {
  it('deals the management card at the start and the finance cards during the rounds, at a moment nobody knows', () => {
    const early = new Set<number>(), late = new Set<number>()
    for (let seed = 1; seed < 30; seed++) {
      const who = [0, 1].map(i => ({ id: 'm' + i, name: 'P' + i, paddle: i + 1, bot: false, club: 'Alpha Aces' }))
      const g = newGame(who, LIST, { ...DEFAULT_SETTINGS, winner: 'score', scenario: 'custom', cards: seed % 2 ? 'both' : 'start', minSales: 0 }, 0, seeded(seed * 31))
      expect(g.phase).toBe('cards'); for (const m of g.managers) { expect(m.cards.map(c => c.kind)).toEqual(['board']); expect(g.fresh).toContain(m.cards[0]!.id) }
      const at: number[] = []
      while (selling(g)) { on(g); if (g.phase === 'cards') { at.push(g.sale!.past.length + 1); for (const m of g.managers) { expect(m.cards.at(-1)!.kind).toBe('money'); expect(g.fresh).toEqual(expect.arrayContaining([m.cards.at(-1)!.id])); expect(g.fresh).not.toContain(m.cards[0]!.id) } } }
      expect(at).toHaveLength(seed % 2 ? 2 : 1); early.add(at[0]!); if (at[1]) late.add(at[1])
      expect(at[0]).toBeGreaterThanOrEqual(1); expect(at[0]).toBeLessThanOrEqual(2); if (at[1]) { expect(at[1]).toBeGreaterThanOrEqual(3); expect(at[1]).toBeLessThanOrEqual(4) }
      for (const m of g.managers) expect(m.cards.filter(c => c.kind === 'money')).toHaveLength(at.length)
    }
    expect(early.size).toBe(2); expect(late.size).toBe(2)
  })
})

describe('whole club stories with computers', () => {
  it('end with five players each, within the rules, and never show a player before he is offered', () => {
    let bought = 0, wars = 0, kids = 0
    for (let seed = 1; seed < 37; seed++) {
      const over: Partial<Settings> = [{ minSales: 3, maxSales: 5 }, { minSales: 2, maxSales: 2, cards: 'both' as const, mode: 'nailbiter' as const }, { budget: -60, resale: 80, minSales: 4, maxSales: 9, bench: 5 as const, cards: 'start' as const }][seed % 3]!
      const g = newGame(Array.from({ length: 2 + seed % 3 }, (_, i) => ({ id: 'm' + i, name: 'P' + i, paddle: i + 1, bot: true, club: i % 2 ? 'Beta Bears' : 'Alpha Aces' })), LIST, { ...DEFAULT_SETTINGS, winner: 'score', scenario: 'custom', budget: 30, bench: 0, ...over }, 0, seeded(seed))
      const most = g.managers.map(m => m.maxSales), least = g.managers.map(m => m.minSales), offered = new Set<string>(), draw = seeded(seed + 100)
      for (let i = 0; g.phase !== 'done'; i++) {
        expect(i).toBeLessThan(5000)
        for (const id of g.sale?.lots ?? []) offered.add(id)
        if (g.stage !== 'bench' && g.phase !== 'show' && g.phase !== 'vote' && i % 3 === 0) for (const p of viewGame(g, 'm0').players) if (!player(g, p.id).owner) expect(offered.has(p.id)).toBe(true)
        tick(g, nextAt(g)!, draw)
      }
      g.managers.forEach((m, i) => {
        const own = m.sold.filter(x => x.why === 'market')
        expect(own.length).toBeLessThanOrEqual(most[i]!); expect(own.length + m.locked.length).toBeGreaterThanOrEqual(Math.min(least[i]!, most[i]!)); expect(m.money).toBeGreaterThanOrEqual(0)
        expect(Object.keys(m.team)).toHaveLength(5)
        const ids = [...Object.values(m.team).map(x => x!.playerId), ...m.bench, ...Object.values(m.subs).map(x => x!.playerId), ...m.sold.map(x => x.playerId)]
        expect(new Set(ids).size).toBe(ids.length)
        if (seed % 3 !== 2) kids += Object.values(m.team).filter(x => x!.how === 'last').length   // a club that cannot clear its debt plays its boys
      })
      const wins = g.results.filter(x => x.result.managerId && !isPlace(player(g, x.playerId).slot))
      bought += wins.length; for (const x of wins) expect(x.result.price).toBeGreaterThanOrEqual(player(g, x.playerId).low!)
      wars += wins.filter(x => x.result.price > player(g, x.playerId).low!).length
    }
    expect(bought).toBeGreaterThan(100); expect(wars).toBeGreaterThan(15); expect(kids).toBeLessThan(bought / 10)
  })
})

it('sends no bench player whose details are hidden, also after the trades close', () => {
  for (let seed = 1; seed < 9; seed++) {
    const g = newGame([0, 1, 2].map(i => ({ id: 'm' + i, name: 'P' + i, paddle: i + 1, bot: true, club: 'Alpha Aces' })), LIST, { ...DEFAULT_SETTINGS, winner: 'score', scenario: 'custom', cards: 'off', budget: -60, minSales: 0 }, 0, seeded(seed))
    for (let i = 0; i < 3000 && g.phase !== 'done'; i++) {
      const v = viewGame(g, 'm0'), ids = new Set(v.players.map(p => p.id))
      for (const m of v.managers) for (const id of m.bench) expect(ids.has(id)).toBe(true)
      if (g.phase === 'vote') for (const m of g.managers) g.votes[m.id] ??= m.id === 'm0' ? 'm1' : 'm0'
      const t = nextAt(g); if (t === null) break
      tick(g, t, seeded(seed + i))
    }
  }
})
