import { describe, expect, it } from 'vitest'
import { newGame, nextAt, tick } from '../src/shared/game'
import { friendsOf, mergeNames, pastGame, recordsOf, together, type PastGame } from '../src/shared/history'
import { STARTER, STARTER_INFOS } from '../src/shared/starter'
import { DEFAULT_SETTINGS } from '../src/shared/types'

function played(names: string[], seed: number, set = {}): PastGame {
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const g = newGame(names.map((name, i) => ({ id: 'm' + i, name, paddle: i + 1, bot: true })), STARTER, { ...DEFAULT_SETTINGS, ...set }, 1e6, rng, STARTER_INFOS)
  expect(pastGame(g, 'x', 1)).toBeNull()
  while (g.phase !== 'done') tick(g, nextAt(g)!, rng)
  expect(pastGame(g, 'x', 1)).toBeNull()          // only computers
  for (const m of g.managers) m.bot = m.name === 'Bot'
  return pastGame(g, `g${seed}`, seed)!
}
describe('the history of a group', () => {
  const a = played(['Ann', 'Ben', 'Bot'], 5), b = played(['Ann', 'Benny'], 9, { winner: 'score', bench: 0 }), games = [b, a]
  it('keeps names, prices and results', () => {
    expect(a.final).toMatch(/^4–[0-3]$/); expect(a.mvp).toBeTruthy(); expect(a.teams[0]!.finish).toBe('Champion'); expect(a.teams[1]!.finish).toMatch(/^Lost the Finals 4–/)
    expect(a.teams.every(t => t.team.length === 10)).toBe(true); expect(b.teams.map(t => t.finish)).toEqual(['Winner', 'Place 2 of 2']); expect(b.final).toBeUndefined()
    expect(a.sales.every(s => s.price > 0 && s.worth > 0)).toBe(true); expect(JSON.stringify(a).length).toBeLessThan(8000)
  })
  it('counts per person and leaves the computers out', () => {
    const f = friendsOf(games)
    expect(f.map(x => x.name).sort()).toEqual(['Ann', 'Ben', 'Benny']); expect(f.find(x => x.name === 'Ann')!.games).toBe(2)
    expect(f.reduce((n, x) => n + x.titles, 0)).toBe(games.filter(g => !g.teams[0]!.bot).length)
    for (const x of Object.values(recordsOf(games))) if (x && 'sale' in x) expect(x.sale.bot).toBeUndefined()
  })
  it('puts two names together, but never two people of one game', () => {
    const m = friendsOf(mergeNames(games, 'benny', 'Ben'))
    expect(m.map(x => x.name).sort()).toEqual(['Ann', 'Ben']); expect(together(games, 'Ann', 'Ben')).toBe(true); expect(together(games, 'Ben', 'Benny')).toBe(false)
  })
})
