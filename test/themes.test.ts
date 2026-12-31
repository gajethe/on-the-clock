import { describe, expect, it } from 'vitest'
import { gameProblems } from '../src/shared/clubs'
import { newGame, nextAt, tick } from '../src/shared/game'
import { change, optionsFor } from '../src/shared/options'
import { STARTER } from '../src/shared/starter'
import { teamsOf, THEME_GROUPS, THEMES } from '../src/shared/themes'
import { DEFAULT_SETTINGS, isPlace, POSITIONS, THEME_IDS, type Settings, type ThemeId } from '../src/shared/types'
import { cleanSettings } from '../src/server/room-core'

const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
const people = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'm' + i, name: 'P' + i, paddle: i + 1, bot: true }))
const set = (theme: ThemeId, over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, winner: 'score', theme, teams: theme === 'own' ? ['Los Angeles Lakers', 'Boston Celtics', 'New York Knicks'] : [], ...over })
const real = (g: ReturnType<typeof newGame>) => g.players.filter(p => p.club !== 'G League')

describe('themes of the blank auction', () => {
  it('knows every team by its right name, and lists every theme once', () => {
    const clubs = new Set(STARTER.map(p => p.club))
    for (const id of THEME_IDS) for (const t of THEMES[id].teams ?? []) expect(clubs.has(t), `${id}: ${t}`).toBe(true)
    expect(THEME_GROUPS.flatMap(([, ids]) => ids).sort()).toEqual([...THEME_IDS].sort())
    expect(new Set([...THEMES.west.teams!, ...THEMES.east.teams!]).size).toBe(30)
  })
  it.each(THEME_IDS)('%s: four managers can play it to the end, and only its players come up', id => {
    const s = set(id, { studySec: 0 }), rng = seeded(5)
    expect(gameProblems(STARTER, people(4), s)).toEqual([])
    const g = newGame(people(4), STARTER, s, 0, rng), teams = teamsOf(s), who = THEMES[id].who
    if (teams) for (const p of real(g)) expect(teams).toContain(p.club)
    if (who) for (const p of real(g)) expect(who(p)).toBe(true)
    for (let i = 0; i < 9000 && g.phase !== 'done'; i++) tick(g, nextAt(g)!, rng)
    expect(g.phase).toBe('done')
    for (const m of g.managers) expect(Object.keys(m.team).length + Object.keys(m.subs).length).toBe(10)
  })
  it('superstars: only the best eight of a position are on sale, also after a new draw', () => {
    const best = new Set(POSITIONS.flatMap(pos => STARTER.filter(p => p.position === pos).sort((a, b) => b.value - a.value).slice(0, 8)).map(p => p.name))
    const g = newGame(people(4), STARTER, set('top'), 0, seeded(3))
    const ok = () => g.players.filter(p => !isPlace(p.slot) && !p.last).every(p => best.has(p.name))
    expect(ok()).toBe(true)
    expect(change(g, { slot: null }, STARTER, 0, seeded(4))).toBeNull(); expect(ok()).toBe(true)
    expect(change(g, { slot: 'C' }, STARTER, 0, seeded(5))).toBeNull(); expect(ok()).toBe(true)
  })
  it('the owner chooses new options from the theme only', () => {
    const g = newGame(people(3), STARTER, set('pacific'), 0, seeded(3))
    for (const x of optionsFor(g, STARTER, 'C')) expect(THEMES.pacific.teams).toContain(x.club)
  })
  it('"among the best" keeps speaking of the whole league', () => {
    const g = newGame(people(2), STARTER, set('small'), 0, seeded(3)), best = STARTER.filter(p => p.position === 'PG').sort((a, b) => b.value - a.value).slice(0, 4).map(p => p.name)
    for (const p of g.players.filter(p => p.position === 'PG')) expect(!!p.top).toBe(best.includes(p.name))
  })
  it('refuses to start without teams, and bad themes from a client', () => {
    expect(gameProblems(STARTER, people(2), set('own', { teams: [] }))).toEqual(['Pick the teams first'])
    expect(gameProblems(STARTER, people(4), set('own', { teams: ['Utah Jazz'] })).length).toBeGreaterThan(0)
    expect(cleanSettings(set('west'))?.theme).toBe('west')
    for (const bad of [{ theme: 'x' }, { teams: 'Lakers' }, { teams: [1] }, { teams: Array(31).fill('a') }, { teams: ['a'.repeat(41)] }]) expect(cleanSettings({ ...DEFAULT_SETTINGS, winner: 'score', ...bad })).toBeNull()
  })
})
