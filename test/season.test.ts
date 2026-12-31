import { describe, expect, it } from 'vitest'
import { act, newGame, nextAt, ratingOf, tick, viewGame } from '../src/shared/game'
import { seatOf, squadIds } from '../src/shared/midseason'
import { isOver, nightsOf, placeOf, playSeries, scoreOf, seenAt, winnerOf } from '../src/shared/season'
import { FORM_PRICE, haggle, lopsided, pricesFor, saleOf } from '../src/shared/trade'
import { headStarts, SCENARIO } from '../src/shared/clubs'
import { STARTER, STARTER_INFOS } from '../src/shared/starter'
import { DEFAULT_SETTINGS, type GameState, type Phase, type Settings } from '../src/shared/types'

const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
const people = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'm' + i, name: 'P' + i, paddle: i + 1, bot: true }))
const until = (phase: Phase, n: number, seed: number, over: Partial<Settings> = {}) => {
  const rng = seeded(seed), g = newGame(people(n), STARTER, { ...DEFAULT_SETTINGS, studySec: 0, ...over }, 0, rng)
  while (g.phase !== phase && g.phase !== 'done') tick(g, nextAt(g)!, rng)
  return { g, rng }
}
const end = (g: GameState, rng: () => number) => { const seen = new Set<string>(); while (g.phase !== 'done') { seen.add(g.phase); tick(g, nextAt(g)!, rng) } return seen }
const p = (id: string, g: GameState) => g.players.find(x => x.id === id)!

describe('the season', () => {
  it('adds up from the first game to the ring, with 2, 3 and 4 managers', () => {
    for (const n of [2, 3, 4]) for (let k = 0; k < 12; k++) {
      const { g, rng } = until('half', n, k), seen = end(g, rng), s = g.season!, o = g.outcome!
      expect([...seen]).toEqual(n === 2 ? ['half', 'trade', 'season', 'playoffs'] : ['half', 'trade', 'vote', 'season', 'playoffs'])
      for (const m of g.managers) { expect(s.half![m.id]!.w + s.half![m.id]!.l).toBe(41); expect(s.table![m.id]!.w + s.table![m.id]!.l).toBe(82); expect(s.table![m.id]!.w).toBeGreaterThanOrEqual(s.half![m.id]!.w) }
      expect(s.series.map(x => x.round)).toEqual(n === 4 ? ['semi', 'semi', 'final'] : n === 3 ? ['semi', 'final'] : ['final'])
      for (const x of s.series) { expect(Math.max(...scoreOf(x))).toBe(4); expect(Math.min(...scoreOf(x))).toBeLessThan(4); for (const y of x.games) expect(y.a).not.toBe(y.b); expect(isOver({ games: x.games.slice(0, -1) })).toBe(false) }
      expect(o.winnerId).toBe(winnerOf(s.series.at(-1)!)); expect(o.by).toBe('court'); expect(o.order[0]).toBe(o.winnerId); expect([...o.order].sort()).toEqual(g.managers.map(m => m.id).sort())
      if (n === 3) { const best = [...g.managers].sort((a, b) => s.table![b.id]!.w - s.table![a.id]!.w)[0]!, f = s.series.at(-1)!; expect(s.table![f.a]!.w).toBe(s.table![best.id]!.w) }
      const champion = g.managers.find(m => m.id === o.winnerId)!; expect(squadIds(champion)).toContain(s.mvp!.id)
    }
  })
  it('makes the better squad the favourite, not the sure winner', () => {
    const rng = seeded(4), side = (id: string, net: number) => ({ id, net, five: STARTER.slice(0, 5).map((x, i) => ({ ...x, id: id + i })) as never })
    const win = (d: number) => { let w = 0; for (let i = 0; i < 1500; i++) w += Number(winnerOf(playSeries('final', side('a', d), side('b', 0), {}, rng)) === 'a'); return w / 1500 }
    expect(win(0)).toBeGreaterThan(.46); expect(win(0)).toBeLessThan(.6)
    expect(win(2)).toBeGreaterThan(.72); expect(win(2)).toBeLessThan(.88); expect(win(6)).toBeGreaterThan(.97)
  })
  it('never tells what is still to come', () => {
    const { g, rng } = until('half', 4, 5)
    for (; g.phase !== 'done'; tick(g, nextAt(g)!, rng)) {
      const v = viewGame(g, 'm0'), text = JSON.stringify(v), s = v.season!
      for (const k of ['"z":', '"strength":', '"reserve"', '"talent"']) expect(text, `${g.phase} ${k}`).not.toContain(k)
      expect(s.order).toEqual([]); expect(s.mvp).toBeNull(); expect(v.outcome).toBeNull()
      expect(s.table === null).toBe(g.phase !== 'season' && g.phase !== 'playoffs')
      if (v.window) { expect(v.window.floors).toEqual({}); expect(v.window.bots).toEqual([]); if (g.phase === 'trade') for (const id of g.window!.lots) { const x = v.players.find(y => y.id === id)!; expect(x.value ?? x.salary ?? x.fair ?? x.asking).toBeUndefined() } }
      const games = s.series.reduce((sum, x) => sum + x.games.length, 0), all = g.season!.series.reduce((sum, x) => sum + x.games.length, 0)
      if (g.phase === 'playoffs' && g.season!.night < nightsOf(g.season!.series).semis) { expect(s.series.some(x => x.round === 'final')).toBe(false); expect(games).toBeLessThan(all) }
    }
    expect(seenAt(g.season!.series, 0).every(x => !x.games.length)).toBe(true); expect(viewGame(g, 'm0').season!.order).toHaveLength(4)
  })
  it('can be skipped by the room owner, and only by the owner', () => {
    const { g, rng } = until('season', 3, 8), now = g.until! - 5
    expect(act(g, 'm0', { type: 'skip' }, now, rng, false)).not.toBeNull(); expect(act(g, 'm0', { type: 'skip' }, now, rng, true)).toBeNull()
    expect(g.phase).toBe('done'); expect(viewGame(g, 'm1').season!.series.at(-1)!.games.length).toBeGreaterThan(3)
  })
  it('leaves the window out when the host wants none, and the season out when the score decides', () => {
    const a = until('half', 3, 2, { deals: 0 }); expect(end(a.g, a.rng).has('trade')).toBe(false); expect(a.g.reserve).toEqual([])
    const b = until('vote', 3, 2, { winner: 'score' }); expect(b.g.season).toBeNull(); end(b.g, b.rng); expect(b.g.outcome!.by).not.toBe('court')
  })
  it('knows what a record is worth', () => { expect(placeOf(70)).toBe(1); expect(placeOf(64)).toBe(1); expect(placeOf(41)).toBeGreaterThan(12); expect(placeOf(5)).toBe(30) })
})

describe('the trade window', () => {
  const open = (n = 3, seed = 3, over: Partial<Settings> = {}) => { const x = until('trade', n, seed, over); x.g.managers[0]!.bot = false; x.g.window!.bots = []; for (const m of x.g.managers) m.money = 30; return { ...x, now: x.g.until! - 100_000 } }
  it('sells your own player for 80% of his worth, moved by form', () => {
    expect(saleOf({ value: 50 })).toBe(40); expect(saleOf({ value: 50 }, 'hot')).toBe(48); expect(saleOf({ value: 50 }, 'good')).toBe(44); expect(saleOf({ value: 50 }, 'poor')).toBe(36); expect(saleOf({ value: 50 }, 'cold')).toBe(32)
    expect(saleOf({ value: 1 })).toBe(2); expect(Object.keys(FORM_PRICE)).toHaveLength(5)
  })
  it('lets a team come down, but never under its secret lowest price', () => {
    for (let k = 0; k < 200; k++) {
      const rng = seeded(k), { ask, floor } = pricesFor({ value: 4 + k / 4 }, 'steady', rng); expect(ask).toBeGreaterThan(floor)
      const a = haggle(ask, floor, floor - 2); expect(a.yes).toBe(false); if (!a.yes) { expect(a.ask).toBeLessThanOrEqual(ask); expect(a.ask).toBeGreaterThanOrEqual(floor); expect(a.ask % 2).toBe(0) }
      expect(haggle(ask, floor, floor).yes).toBe(true)
    }
  })
  it('has twelve players of other teams, with numbers', () => {
    const { g } = open(4, 6); expect(g.window!.lots).toHaveLength(12)
    const mine = new Set(g.managers.flatMap(squadIds).map(id => p(id, g).name)); for (const id of g.window!.lots) { expect(mine.has(p(id, g).name)).toBe(false); expect(g.season!.lines[id]!.rating).toBeGreaterThan(0) }
  })
  it('puts the new player in the exact place of the one who goes', () => {
    const { g, rng, now } = open(), m = g.managers[0]!, lot = g.window!.lots.find(id => p(id, g).position === 'SG')!, out = m.team.SG!.playerId
    m.money = 200
    const floor = g.window!.floors[lot]!, sale = saleOf(p(out, g), g.season!.lines[out]!.form)
    expect(act(g, 'm0', { type: 'land', playerId: lot, out }, now, rng, false)).not.toBeNull()
    expect(act(g, 'm0', { type: 'haggle', playerId: lot, price: floor }, now, rng, false)).toBeNull()
    const center = m.team.C!.playerId; expect(act(g, 'm0', { type: 'land', playerId: lot, out: center }, now, rng, false)).toMatch(/cannot play/)
    expect(act(g, 'm0', { type: 'land', playerId: lot, out }, now, rng, false)).toBeNull()
    expect(m.team.SG).toMatchObject({ playerId: lot, price: floor, how: 'trade' }); expect(m.money).toBe(200 + sale - floor); expect(m.deals).toHaveLength(1); expect(g.window!.lots).not.toContain(lot)
    expect(viewGame(g, 'm1').window!.talks).toEqual({})
  })
  it('walks away after three bad offers', () => {
    const { g, rng, now } = open(), id = [...g.window!.lots].sort((a, b) => g.window!.floors[b]! - g.window!.floors[a]!)[0]!
    for (let i = 0; i < 3; i++) expect(act(g, 'm0', { type: 'haggle', playerId: id, price: 2 }, now, rng, false)).toBeNull()
    expect(g.window!.talks.m0![id]!.over).toBe(true); expect(act(g, 'm0', { type: 'haggle', playerId: id, price: 2 }, now, rng, false)).toMatch(/not want/)
    expect(act(g, 'm0', { type: 'haggle', playerId: id, price: 9000 }, now, rng, false)).not.toBeNull()
  })
  it('swaps players between managers, both of them asked', () => {
    const { g, rng, now } = open(2, 11), [a, b] = g.managers as [typeof g.managers[0], typeof g.managers[0]]
    b.bot = false; g.season!.lines[a.team.PG!.playerId]!.form = 'steady'; g.season!.lines[b.team.PG!.playerId]!.form = 'steady'
    const give = a.team.PG!.playerId, get = b.team.PG!.playerId; p(give, g).value = 30; p(get, g).value = 36
    expect(act(g, 'm0', { type: 'offer', to: 'm1', give, get, cash: 7 }, now, rng, false)).toMatch(/steps/)
    expect(act(g, 'm0', { type: 'offer', to: 'm1', give, get, cash: 6 }, now, rng, false)).toBeNull()
    const id = g.window!.offers[0]!.id; expect(act(g, 'm0', { type: 'answer', id, yes: true }, now, rng, false)).not.toBeNull()
    expect(act(g, 'm1', { type: 'answer', id, yes: true }, now, rng, false)).toBeNull()
    expect(seatOf(a, get)).toBe('PG'); expect(seatOf(b, give)).toBe('PG'); expect([a.money, b.money]).toEqual([24, 36]); expect(a.deals.length + b.deals.length).toBe(2)
    p(give, g).value = 90; expect(act(g, 'm1', { type: 'offer', to: 'm0', give, get, cash: 0 }, now, rng, false)).toMatch(/one-sided/)
    expect(lopsided(10, 17)).toBe(true); expect(lopsided(10, 16)).toBe(false)
  })
  it('shows an offer to the two managers only, and a computer answers', () => {
    const { g, rng, now } = open(3, 9), a = g.managers[0]!, b = g.managers[1]!
    let sent = false
    for (const give of squadIds(a)) for (const get of squadIds(b)) if (!sent) sent = act(g, 'm0', { type: 'offer', to: 'm1', give, get, cash: 0 }, now, rng, false) === null
    expect(sent).toBe(true); expect(viewGame(g, 'm1').window!.offers).toHaveLength(1); expect(viewGame(g, 'm2').window!.offers).toHaveLength(0)
    const first = g.window!.offers[0]!.id; tick(g, now + 7000, rng); expect(g.window!.offers.some(o => o.id === first)).toBe(false)
  })
  it('keeps computers inside the rules for many games, and makes them better', () => {
    let deals = 0, up = 0
    for (let k = 0; k < 25; k++) {
      const { g, rng } = until('trade', 4, 100 + k), before = g.managers.map(m => ratingOf(g, m).net)
      while (g.phase === 'trade') tick(g, nextAt(g)!, rng)
      const all = g.managers.flatMap(squadIds); expect(new Set(all).size).toBe(all.length); expect(all).toHaveLength(40)
      g.managers.forEach((m, i) => { expect(m.money).toBeGreaterThanOrEqual(0); expect(m.deals.length).toBeLessThanOrEqual(2); deals += m.deals.length; up += ratingOf(g, m).net - before[i]! })
    }
    expect(deals / 100).toBeGreaterThan(.4); expect(up).toBeGreaterThan(0)
  }, 40_000)
  it('stands still while the game is paused', () => {
    const { g, rng } = until('trade', 3, 4), at = g.window!.bots[0]!.at, now = at - 3000
    act(g, 'm0', { type: 'pause' }, now, rng, true); expect(nextAt(g)).toBeNull(); act(g, 'm0', { type: 'resume' }, now + 50_000, rng, true); expect(g.window!.bots[0]!.at).toBe(at + 50_000)
  })
})
describe('the head start of a team story', () => {
  it('goes to the weaker team, and only when teams are balanced', () => {
    const s: Settings = { ...DEFAULT_SETTINGS, ...SCENARIO.race.set, scenario: 'race' }, who = ['San Antonio Spurs', 'Los Angeles Lakers', 'Houston Rockets'].map(club => ({ club }))
    const h = headStarts(who, STARTER, s, STARTER_INFOS); expect(h[0]).toBe(0); expect(h[1]).toBeGreaterThanOrEqual(1); expect(h[2]).toBeGreaterThan(h[1]!); expect(h.every(x => x * 2 % 1 === 0)).toBe(true)
    expect(headStarts(who, STARTER, { ...s, balance: false }, STARTER_INFOS)).toEqual([0, 0, 0])
  })
})
