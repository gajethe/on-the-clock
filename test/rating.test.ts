import { describe, expect, it } from 'vitest'
import { act, newGame, nextAt, ratingOf, tick, viewGame } from '../src/shared/game'
import { fitOf, fitSoFar, marksOf, rate, ratingPoints, record, skillsOf, winsOf } from '../src/shared/rating'
import { STARTER } from '../src/shared/starter'
import { DEFAULT_SETTINGS, POSITIONS, type Settings } from '../src/shared/types'

const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
const people = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'm' + i, name: 'P' + i, paddle: i + 1, bot: true }))
const p = (name: string) => STARTER.find(x => x.name === name)!
const five = (...names: string[]) => Object.fromEntries(POSITIONS.map((s, i) => [s, p(names[i]!)]))
const played = (n: number, seed: number, over: Partial<Settings> = {}, human = false) => {
  const rng = seeded(seed), g = newGame(people(n), STARTER, { ...DEFAULT_SETTINGS, winner: 'score', studySec: 0, ...over }, 0, rng)
  while (g.phase !== 'vote' && g.phase !== 'done') tick(g, nextAt(g)!, rng)
  if (human) for (const m of g.managers) m.bot = false
  return { g, rng }
}

describe('the squad rating', () => {
  it('puts a balanced five over a pile of ball handlers with bigger names', () => {
    const balanced = rate(five('Shai Gilgeous-Alexander', 'Matisse Thybulle', 'OG Anunoby', 'Paolo Banchero', 'Kon Knueppel'), [], 0)
    const names = rate(five('Trae Young', 'Ja Morant', 'Brandin Podziemski', 'Giannis Antetokounmpo', 'Joel Embiid'), [], 0)
    expect(names.bad.map(x => x.check)).toContain('many'); expect(names.fit).toBeCloseTo(-3, 5)
    expect(balanced.fit).toBeGreaterThan(-.6); expect(balanced.net).toBeGreaterThan(names.net)
  })
  it('never lets playmaking and stars cost more than three points, and fit never adds any', () => {
    const wild = { ast: 50, off: 9, shot: true, block: 3 }
    expect(fitOf(Array(5).fill(wild)).cost).toBeCloseTo(3, 5)
    expect(fitOf(Array(5).fill({ ast: 0, off: 0, shot: false, block: 0 })).cost).toBeCloseTo(4, 5)
    expect(fitSoFar({}).cost).toBe(0)
  })
  it('knows the players', () => {
    expect(marksOf(p('Nikola Jokić'))).toEqual(expect.arrayContaining(['maker', 'scorer']))
    expect(marksOf(p('Walker Kessler'))).toContain('blocker'); expect(marksOf(p('Stephen Curry'))).toContain('shooter')
    for (const x of STARTER) for (const v of Object.values(skillsOf(x))) expect(Number.isNaN(Number(v))).toBe(false)
  })
  it('follows a worth the host changes, and rates unknown players from their worth', () => {
    const x = p('Walker Kessler'); expect(skillsOf({ ...x, value: x.value + 20 }).impact).toBeGreaterThan(skillsOf(x).impact)
    expect(skillsOf({ name: 'Nobody', position: 'C', value: 60 }).impact).toBeGreaterThan(skillsOf({ name: 'Nobody', position: 'C', value: 10 }).impact + 3)
  })
  it('turns into a season', () => { expect(winsOf(0)).toBe(41); expect(record(9.4)).toBe('63–19') })
})
describe('the final score', () => {
  it('adds up: 75 for the best squad, 25 for every vote', () => {
    const { g } = played(4, 3); const o = (() => { const rng = seeded(1); while (g.phase !== 'done') tick(g, nextAt(g)!, rng); return g.outcome! })()
    expect(Math.max(...Object.values(o.points).map(x => x.rating))).toBe(75)
    for (const x of Object.values(o.points)) { expect(x.total).toBeCloseTo(x.rating + x.votes, 9); expect(x.votes).toBeLessThanOrEqual(25); expect(x.rating).toBeGreaterThanOrEqual(0) }
    expect(o.points[o.winnerId]!.total).toBe(Math.max(...Object.values(o.points).map(x => x.total)))
    expect(Object.values(o.votes).reduce((a, b) => a + b, 0)).toBe(4)
  })
  it('lets all votes beat a small lead, but not a big one', () => {
    let small = 0, big = 0
    for (let k = 0; k < 40; k++) {
      const { g, rng } = played(3, k, {}, true), order = [...g.managers].sort((a, b) => ratingOf(g, b).net - ratingOf(g, a).net), [a, b, c] = order, lead = ratingOf(g, a!).net - ratingOf(g, b!).net
      for (const [who, to] of [[a, b], [b, c], [c, b]]) expect(act(g, who!.id, { type: 'vote', managerId: to!.id }, g.until! - 9, rng, false)).toBeNull()
      while (g.phase !== 'done') tick(g, nextAt(g)!, rng)
      expect(g.outcome!.points[b!.id]!.votes).toBe(25)
      if (lead < 2.4) { small++; expect(g.outcome).toMatchObject({ winnerId: b!.id, by: 'votes' }) }
      if (lead > 2.6) { big++; expect(g.outcome).toMatchObject({ winnerId: a!.id, by: 'rating' }) }
    }
    expect(small).toBeGreaterThan(3); expect(big).toBeGreaterThan(3)
  }, 20_000)
  it('two managers: the rating alone', () => {
    const { g } = played(2, 5)
    expect(g.phase).toBe('done'); const [a, b] = [...g.managers].sort((x, y) => ratingOf(g, y).net - ratingOf(g, x).net)
    expect(g.outcome).toMatchObject({ winnerId: a!.id, by: 'rating' }); expect(g.outcome!.points[a!.id]!.total).toBe(100); expect(g.outcome!.points[b!.id]!.votes).toBe(0)
    expect(ratingPoints(20)).toBe(0)
  })
  it('keeps the rating out of the view until the vote is over', () => {
    const { g } = played(3, 2), text = JSON.stringify(viewGame(g, 'm0'))
    for (const k of ['"rating"', '"points"', '"talent"', '"strength":']) expect(text).not.toContain(k)
  })
})
