import { describe, expect, it } from 'vitest'
import { newGame, nextAt, tick } from '../src/shared/game'
import { LEGENDS, legendsFor } from '../src/shared/legends'
import { change, optionsFor } from '../src/shared/options'
import { skillsOf } from '../src/shared/rating'
import { STARTER } from '../src/shared/starter'
import { DEFAULT_SETTINGS, isPlace, POSITIONS } from '../src/shared/types'
import { detailOf } from '../src/client/stats'

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647
const game = (theme: 'legends' | 'both', n: number, seed: number) => newGame(Array.from({ length: n }, (_, i) => ({ id: 'm' + i, name: 'M' + i, paddle: i + 1, bot: true })), STARTER, { ...DEFAULT_SETTINGS, theme }, 0, seeded(seed))
describe('legends', () => {
  it('are twenty for every position, none of them in today\'s list, all with numbers', () => {
    for (const pos of POSITIONS) expect(LEGENDS.filter(p => p.position === pos)).toHaveLength(20)
    expect(legendsFor(STARTER)).toHaveLength(100)
    for (const p of LEGENDS) { expect(detailOf(p)?.bars.every(b => b >= 0 && b <= 99), p.name).toBe(true); expect(p.legend).toMatch(/^\d{4} to \d{4}$/); expect(p.award || p.name === '').toBeTruthy(); expect(skillsOf(p).impact).toBeGreaterThan(.5); expect(p.value).toBeGreaterThan(18); expect(p.seasons!.length).toBeGreaterThan(1) }
  })
  it('fill the starting five, and half of it when old meets new', () => {
    let old = 0, all = 0
    for (let k = 1; k < 30; k++) for (const n of [2, 3, 4]) {
      const a = game('legends', n, k * 77).players.filter(p => !isPlace(p.slot)), b = game('both', n, k * 91).players.filter(p => !isPlace(p.slot) && !p.last)
      expect(a.filter(p => !p.last).every(p => p.legend)).toBe(true); expect(a.filter(p => p.last).every(p => !p.legend)).toBe(true)
      old += b.filter(p => p.legend).length; all += b.length
    }
    expect(old / all).toBeGreaterThan(.45); expect(old / all).toBeLessThan(.55)
  })
  it('play a whole game, and the host can bring in one of them', () => {
    const g = game('both', 3, 5), rng = seeded(3)
    const row = optionsFor(g, STARTER, 'C').find(x => x.at >= STARTER.length)!
    const out = g.players.find(p => p.slot === 'C' && !p.last)!
    expect(change(g, { playerId: out.id, to: row.at }, STARTER, 1, rng)).toBeNull(); expect(g.players.find(p => p.id === out.id)!.name).toBe(row.name)
    for (const m of g.managers) m.bot = true
    while (g.phase !== 'done') tick(g, nextAt(g)!, rng)
    expect(g.outcome!.by).toBe('court')
  })
})
