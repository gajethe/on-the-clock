import { describe, expect, it } from 'vitest'
import { drawPlayers, listProblems, pickGood, pickLast } from '../src/shared/draw'
import { act, limit, managerOf, newGame, nextAt, skipIfReady, tick, viewGame, fallingPrice, leastBid } from '../src/shared/game'
import { STARTER } from '../src/shared/starter'
import { DEFAULT_SETTINGS, POSITIONS, type GameState, type ListPlayer, type Mode, type Position, type Settings } from '../src/shared/types'
import { roomOf } from '../src/shared/clubs'
import { strength } from '../src/shared/value'

const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
const st = (name: string, value: number, age: number, award?: string): ListPlayer => ({ name, position: 'C', club: 'X', colors: ['#ffffff', '#000000'], value, age, award })
const EXAMPLE = [st('Jokić', 90, 31), st('Wembanyama', 92, 22), st('Şengün', 45, 24), st('Adebayo', 38, 29), st('Old hand', 6, 37)]
const rate = (l: ListPlayer[]) => l.map(p => ({ p, s: strength(p) }))
const people = (n: number, bots = 0) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, name: `M${i}`, paddle: i + 1, bot: i >= n - bots }))
const start = (n: number, over: Partial<Settings>, seed = 1, bots = 0) => newGame(people(n, bots), STARTER, { ...DEFAULT_SETTINGS, winner: 'score', bench: 0, studySec: 0, ...over }, 0, seeded(seed))
/** Runs the clock until somebody can bid. */
function open(g: GameState, rng = seeded(9)) { while (g.phase !== 'bidding') tick(g, g.until!, rng); return g.round!.opensAt }

describe('who is on offer', () => {
  it('always leaves the weakest as the last option and uses all four good ones', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 300; i++) {
      const pool = rate(EXAMPLE), rng = seeded(i), last = pickLast(pool, 2, rng)
      expect(last.p.name).toBe('Old hand')
      const good = pickGood(pool, last, 2, rng); expect(good).toHaveLength(2); good.forEach(x => seen.add(x.p.name))
    }
    expect(seen.size).toBe(4)
  })
  it('takes any player on about the minimum, kid or washed star, at random', () => {
    const pool = [...EXAMPLE, st('Kid A', 3, 19), st('Kid B', 5, 22)], seen = new Set<string>()
    for (let i = 0; i < 100; i++) seen.add(pickLast(rate(pool), 2, seeded(i)).p.name)
    expect([...seen].sort()).toEqual(['Kid A', 'Kid B', 'Old hand'])
  })
  it('puts class before form in the built-in list', () => {
    const at = (n: string) => STARTER.find(p => p.name.endsWith(n))!.value
    expect(at('Donovan Mitchell')).toBeGreaterThan(at('Cam Spencer') * 1.3)
  })
})
describe('draw', () => {
  it('gives every position the right players', () => {
    for (const n of [2, 3, 4]) for (let i = 0; i < 200; i++) {
      const ps = start(n, { mode: i % 2 ? 'classic' : 'nailbiter' }, i * 7 + n).players
      expect(new Set(ps.map(p => p.name)).size).toBe(5 * n); expect(new Set(ps.map(p => p.id)).size).toBe(5 * n)
      for (const pos of POSITIONS) {
        const mine = ps.filter(p => p.slot === pos), last = mine.filter(p => p.last)
        expect(mine).toHaveLength(n); expect(last).toHaveLength(1)
        expect(last[0]!.value).toBeLessThan(7)
      }
      for (const p of ps) { expect(p.start % 2).toBe(0); expect(p.start).toBeGreaterThanOrEqual(4); expect(p.start).toBeLessThanOrEqual(i % 2 ? 40 : 116) }
    }
  })
  it('names what is missing', () => {
    expect(listProblems(STARTER, 4)).toEqual([])
    expect(listProblems(STARTER.filter(p => p.position !== 'SF'), 3)).toEqual(['SF: 0 of 3 players'])
    expect(() => drawPlayers([], 2, 1, Math.random)).toThrow()
  })
})
describe('classic clock and bids', () => {
  const rng = seeded(3)
  it('runs 30 seconds, and adds 5 only when under 10 are left', () => {
    const g = start(3, {}), t = open(g), r = g.round!
    expect(r.endsAt - t).toBe(30_000)
    expect(act(g, 'm0', { type: 'bid', amount: r.startPrice }, t + 1000, rng, false)).toBeNull(); expect(r.endsAt).toBe(t + 30_000)
    expect(act(g, 'm1', { type: 'bid', amount: r.price + 2 }, t + 20_000, rng, false)).toBeNull(); expect(r.endsAt).toBe(t + 30_000)
    expect(act(g, 'm0', { type: 'bid', amount: r.price + 2 }, t + 20_001, rng, false)).toBeNull(); expect(r.endsAt).toBe(t + 35_000)
    expect(act(g, 'm1', { type: 'bid', amount: r.price + 2 }, t + 35_000, rng, false)).not.toBeNull()
    expect(r.result!.managerId).toBe('m0')
  })
  it('takes only steps of 2, and refuses the leader, low bids and bids above the limit', () => {
    const g = start(3, {}), t = open(g), r = g.round!, b = (who: string, amount: number) => act(g, who, { type: 'bid', amount }, t + 100, rng, false)
    for (const x of [r.startPrice + 1, r.startPrice + 2.5, NaN, Infinity, r.startPrice - 2, 150]) expect(b('m0', x)).not.toBeNull()
    expect(b('m0', 148)).toBeNull(); expect(b('m0', 150)).not.toBeNull(); expect(r.result!.managerId).toBe('m0')   // nobody can go higher
    expect(managerOf(g, 'm0')!.money).toBe(16); expect(act(g, 'x', { type: 'bid', amount: 100 }, t, rng, false)).not.toBeNull()
  })
  it('ends at once when everybody else passes', () => {
    const g = start(3, {}), t = open(g)
    act(g, 'm0', { type: 'bid', amount: g.round!.startPrice }, t, rng, false); act(g, 'm1', { type: 'pass' }, t + 5, rng, false)
    expect(g.phase).toBe('bidding'); act(g, 'm2', { type: 'pass' }, t + 6, rng, false); expect(g.phase).toBe('sold')
  })
  it('brings an unwanted player back once at the last-option price', () => {
    const g = start(3, {}), t = open(g), id = g.round!.playerId
    tick(g, t + 30_000, rng); expect(g.phase).toBe('teams'); expect(g.queue.at(-1)).toBe(id)
    g.queue = [id, ...g.queue.slice(0, -1)]; const t2 = open(g); expect(g.round!.startPrice).toBe(4)
    tick(g, t2 + 30_000, rng); expect(g.round!.result).toMatchObject({ price: 4, how: 'floor' })
  })
  it('settles a sealed final: highest wins, the earlier bid wins a tie, and nobody sees the other bid', () => {
    const g = start(2, { sealedFinal: true }), t = open(g)
    expect(g.round!.sealed).toBe(true)
    act(g, 'm1', { type: 'bid', amount: 88 }, t + 1, rng, false)
    expect(JSON.stringify(viewGame(g, 'm0'))).not.toContain('"mySealed":88'); expect(viewGame(g, 'm1').round!.mySealed).toBe(88)
    act(g, 'm0', { type: 'bid', amount: 88 }, t + 2, rng, false); expect(g.round!.result!.managerId).toBe('m1')
  })
})
describe('Nail-Biter', () => {
  const rng = seeded(4)
  it('sells to the first press at the server price and never changes it', () => {
    const g = start(3, { mode: 'nailbiter' }), t = open(g), r = g.round!
    expect(act(g, 'm0', { type: 'claim' }, t - 1, rng, false)).not.toBeNull()
    const at = t + r.tickMs * 4 + 1, price = fallingPrice(r, at); expect(price).toBe(r.startPrice - 8)
    expect(act(g, 'm1', { type: 'claim' }, at, rng, false)).toBeNull(); act(g, 'm2', { type: 'claim' }, at + 42, rng, false); act(g, 'm0', { type: 'claim' }, at + 50, rng, false)
    expect(r.result).toMatchObject({ managerId: 'm1', price, runnerUpId: 'm2', wonByMs: 42 }); expect(managerOf(g, 'm2')!.money).toBe(164)
  })
  it('never takes longer than 45 seconds to fall, then gives him to somebody', () => {
    for (let i = 0; i < 40; i++) {
      const g = start(3, { mode: 'nailbiter' }, i), t = open(g), r = g.round!
      expect(r.endsAt - t).toBeLessThanOrEqual(48_000); expect(fallingPrice(r, r.endsAt - 1)).toBe(4)
      tick(g, r.endsAt, rng); expect(r.result).toMatchObject({ price: 4, how: 'floor' })
    }
  })
  it('stands still while paused', () => {
    const g = start(3, { mode: 'nailbiter' }), t = open(g), before = fallingPrice(g.round!, t + 5000)
    act(g, 'm0', { type: 'pause' }, t + 5000, rng, true); expect(nextAt(g)).toBeNull(); expect(act(g, 'm1', { type: 'claim' }, t + 6000, rng, false)).not.toBeNull()
    act(g, 'm0', { type: 'resume' }, t + 65_000, rng, true); expect(fallingPrice(g.round!, t + 65_000)).toBe(before)
  })
})
describe('secrets', () => {
  it('hides last options, prices, strength, tastes and the queue', () => {
    const g = start(3, {}, 5, 1); open(g); const v = viewGame(g, 'm0'), text = JSON.stringify(v)
    for (const p of g.players.filter(p => p.last)) expect(text).not.toContain(p.name)
    for (const k of ['"strength":', '"fair":', '"taste":', '"queue":', '"bot":{']) expect(text).not.toContain(k)
    expect(v.players.filter(p => !p.last).every(p => p.name)).toBe(true)
  })
})
describe('end', () => {
  it('counts votes, treats the crowd as one vote and refuses votes for yourself', () => {
    const rng = seeded(1), g = start(3, { mode: 'nailbiter' })
    while (g.phase !== 'vote') tick(g, nextAt(g)!, rng)
    expect(act(g, 'm0', { type: 'vote', managerId: 'm0' }, g.until! - 9, rng, false)).not.toBeNull()
    act(g, 'm0', { type: 'vote', managerId: 'm1' }, g.until! - 9, rng, false); act(g, 'm1', { type: 'vote', managerId: 'm2' }, g.until! - 9, rng, false); act(g, 'm2', { type: 'vote', managerId: 'm0' }, g.until! - 9, rng, false)
    for (const w of ['w1', 'w2', 'w3']) act(g, w, { type: 'vote', managerId: 'm2' }, g.until! - 9, rng, false)
    skipIfReady(g, new Set(['m0', 'm1', 'm2']), g.until! - 5, rng)
    expect(g.outcome).toMatchObject({ votes: { m0: 1, m1: 1, m2: 2 } })
  })
})
describe('whole games by computers', () => {
  for (const mode of ['classic', 'nailbiter'] as Mode[]) for (const n of [2, 3, 4]) it(`${mode}, ${n} managers`, () => {
    let time = 0, left = 0, floor = 0, wins: number[] = Array(n).fill(0), dear = 0, over = 0, sold = 0
    const N = 150
    for (let k = 0; k < N; k++) {
      const rng = seeded(k * 31 + n), g = start(n, { mode, sealedFinal: k % 3 === 0 }, k, n); let now = 0, guard = 0
      while (g.phase !== 'done') {
        now = nextAt(g)!; expect(++guard).toBeLessThan(20000); tick(g, now, rng)
        if (rng() < .05 && g.round && !g.round.result) act(g, `m${Math.floor(rng() * n)}`, mode === 'classic' ? { type: 'bid', amount: leastBid(g.round) + 2 * Math.floor(rng() * 80) } : { type: 'claim' }, now + 1, rng, false)
        for (const m of g.managers) expect(m.money).toBeGreaterThanOrEqual((5 - Object.keys(m.team).length) * 4)
      }
      const ids = g.managers.flatMap(m => POSITIONS.map(p => m.team[p]!.playerId)); expect(new Set(ids).size).toBe(5 * n)
      for (const m of g.managers) { expect(164 - Object.values(m.team).reduce((s, x) => s + x!.price, 0)).toBe(m.money); left += m.money }
      expect(g.managers.flatMap(m => Object.values(m.team)).filter(x => x!.how === 'last')).toHaveLength(5)
      time += now; floor += g.results.filter(x => x.result.how === 'floor').length; wins[g.managers.findIndex(m => m.id === g.outcome!.winnerId)]!++
      dear += Math.max(...g.results.map(x => x.result.price)); for (const x of g.results) { sold++; if (x.result.price > g.players.find(p => p.id === x.playerId)!.fair) over++ }
    }
    console.log(mode, n, `${(time / N / 60000).toFixed(0)} min with full breaks, left ${(left / N / n).toFixed(0)}, unwanted ${(floor / N).toFixed(1)}, dearest ${(dear / N).toFixed(0)}, above fair ${(100 * over / sold).toFixed(0)}%, wins ${wins}`)
    expect(limit).toBeTypeOf('function')
  })
})

// ---------- clubs ----------
const ROSTER = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C', 'SG', 'PF'] as const
const SQUADS: ListPlayer[] = ['Gold City', 'Silver Bay', 'Bronze Falls', 'Tin Town'].flatMap((club, c) => ROSTER.map((position, i) => ({
  name: `${club.slice(0, 3)} ${i}`, position, club, colors: ['#112233', '#ffffff'] as [string, string], value: Math.max(2, [30, 18, 11, 5][c]! + (i * 7) % 15 - 7), age: 18 + (i * 5) % 17,
})))
const ALL = [...STARTER, ...SQUADS]
/** What these payrolls leave under the apron. */
const ROOM = Object.fromEntries(['Gold City', 'Silver Bay', 'Bronze Falls', 'Tin Town'].map(c => [c, roomOf(ALL, c, [])]))
const club = (n: number, over: Partial<Settings>, clubs = ['Gold City'], seed = 1, bots = 0) =>
  newGame(people(n, bots).map((w, i) => ({ ...w, club: clubs[i % clubs.length]! })), ALL, { ...DEFAULT_SETTINGS, winner: 'score', scenario: 'custom', bench: 0, studySec: 0, budget: 30, ...over }, 0, seeded(seed))
const market = (g: GameState) => { while (g.phase !== 'market') tick(g, nextAt(g)!, seeded(2)) }
/** Nobody chooses anything: the selling rounds run out. */
const sold = (g: GameState) => { market(g); while (g.stage === 'setup') tick(g, nextAt(g)!, seeded(2)) }

describe('clubs', () => {
  const rng = seeded(8)
  it('gives everybody a full team and keeps these players off the auction', () => {
    const g = club(3, {}); market(g)
    for (const m of g.managers) expect(Object.keys(m.team)).toHaveLength(5)
    expect(g.players.filter(p => !p.owner).some(p => p.club === 'Gold City')).toBe(false)
    expect(g.players.filter(p => !p.owner).length).toBeGreaterThanOrEqual(20); expect(g.players.some(p => p.last)).toBe(false)   // at least four good ones for every place, no last options
    expect(new Set(g.players.map(p => p.id)).size).toBe(g.players.length)
  })
  it('makes the bank sell when a club stays in debt', () => {
    const g = club(3, { budget: -120, resale: 80, minSales: 0 }); sold(g)
    for (const m of g.managers) { expect(m.sold.some(x => x.why === 'debt')).toBe(true); expect(m.money).toBeGreaterThanOrEqual(0) }
    const poor = club(2, { budget: -400 }, ['Tin Town']); sold(poor)
    for (const m of poor.managers) expect(m.money).toBeGreaterThanOrEqual(0)
  })
  it('gives a cheaper squad more money when that is switched on', () => {
    const g = club(2, { balance: true }, ['Gold City', 'Bronze Falls']); expect(g.managers[0]!.startMoney).toBe(30 + ROOM['Gold City']!); expect(g.managers[1]!.startMoney).toBeGreaterThan(30 + ROOM['Bronze Falls']! + 10)
  })
})
describe('cards', () => {
  it('every card says something and leaves a legal state', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 400; i++) {
      const scenario = i % 4 === 0 ? 'blank' as const : 'custom' as const
      const g = club(3, { cards: 'both', sameCards: i % 3 === 0, scenario, budget: scenario === 'blank' ? 164 : [30, -30][i % 2]! }, i % 3 ? ['Gold City', 'Silver Bay', 'Bronze Falls'] : ['Tin Town'], i)
      expect(g.phase).toBe('cards')
      if (scenario !== 'blank') { for (const m of g.managers) expect(m.cards.map(c => c.kind)).toEqual(['board']); const draw = seeded(i); while (g.stage === 'setup') tick(g, nextAt(g)!, draw) }   // the finance cards come during the rounds
      for (const m of g.managers) { expect(m.cards.length).toBeGreaterThan(0); for (const c of m.cards) { expect(c.effect).not.toMatch(/NaN|undefined|Infinity/); expect(c.effect).toBeTruthy(); seen.add(c.id) } }
      if (i % 3 === 0) expect(new Set(g.managers.map(m => m.cards.map(c => c.id).join())).size).toBe(1)
      if (scenario === 'blank') for (const m of g.managers) expect(m.money).toBeGreaterThanOrEqual(20)
    }
    expect(seen.size).toBeGreaterThan(19)
  }, 40_000)
})
describe('whole club games by computers', () => {
  for (const mode of ['classic', 'nailbiter'] as Mode[]) for (const [name, clubs, over] of [
    ['same club', ['Gold City'], {}], ['debt', ['Gold City'], { budget: -90, resale: 80, maxSales: 9 }], ['race', ['Gold City', 'Silver Bay', 'Bronze Falls'], { balance: true, judge: 'improved' }], ['dream', ['Tin Town'], { budget: 20, judge: 'improved' }],
  ] as [string, string[], Partial<Settings>][]) it(`${mode}, ${name}`, () => {
    const N = 60; let time = 0, wins = [0, 0, 0], bought = 0, unsold = 0, dear = 0, left = 0, up = 0, rounds = 0, lasts = 0
    for (let k = 0; k < N; k++) {
      const n = 2 + k % 3, rng = seeded(k + 77), g = club(n, { mode, cards: k % 2 ? 'both' : 'start', sealedFinal: k % 5 === 0, ...over }, clubs, k, n); let now = 0, guard = 0
      while (g.phase !== 'done') {
        now = nextAt(g)!; expect(++guard).toBeLessThan(20000); tick(g, now, rng)
        if (g.stage !== 'setup') for (const m of g.managers) expect(m.money).toBeGreaterThanOrEqual(0)
        viewGame(g, 'm0')
      }
      time += now
      for (const m of g.managers) { expect(Object.keys(m.team)).toHaveLength(5); left += m.money / n; lasts += Object.values(m.team).filter(x => x!.how === 'last').length / n }
      const ids = g.managers.flatMap(m => Object.values(m.team).map(x => x!.playerId)); expect(new Set(ids).size).toBe(ids.length)
      const real = g.results.filter(x => x.result.managerId); bought += real.length / n; unsold += g.results.length - real.length; rounds += g.results.length; dear += Math.max(0, ...real.map(x => x.result.price))
      up += g.managers.reduce((s, m) => s + g.outcome!.rating[m.id]!.net - m.startStrength, 0) / n
      if (n === 3) wins[g.managers.findIndex(m => m.id === g.outcome!.winnerId)]!++
    }
    const a = (x: number, d = 0) => (x / N).toFixed(d)
    console.log(`${mode} ${name} min ${a(time / 60000)} rounds ${a(rounds)} bought each ${a(bought, 1)} unsold ${a(unsold, 1)} last options each ${a(lasts, 1)} dearest ${a(dear)} left ${a(left)} strength x${a(up, 2)} wins of 3 ${wins}`)
  })
})
describe('gems', () => {
  const list = [...STARTER, ...POSITIONS.map(q => ({ ...st(`Gem ${q}`, 6, 18), position: q, gem: { potential: 90, overall: 68 } }))]
  it('are auctioned cheaply, never forced on anybody, kept secret until sold, and worth it', () => {
    let seen = 0
    for (let i = 0; i < 60; i++) {
      const g = newGame(people(3, 3), list, { ...DEFAULT_SETTINGS, winner: 'score', bench: 0, studySec: 0 }, 0, seeded(i)), gems = g.players.filter(p => p.gem); seen += gems.length
      for (const p of gems) { expect(p.last).toBe(false); expect(p.start).toBeLessThanOrEqual(10); expect(p.strength).toBeGreaterThan(30) }
      expect(JSON.stringify(viewGame(g, 'm0'))).not.toMatch(/potential|"asking"/)
      if (i < 5) { while (g.phase !== 'done') tick(g, nextAt(g)!, seeded(i)); if (gems.length) expect(JSON.stringify(viewGame(g, 'm0'))).toContain('potential') }
    }
    expect(seen).toBeGreaterThan(60)
  })
})
