import { describe, expect, it } from 'vitest'
import { newGame, nextAt, tick, viewGame } from '../src/shared/game'
import { canChange, change, optionsFor } from '../src/shared/options'
import { STARTER } from '../src/shared/starter'
import { DEFAULT_SETTINGS, POSITIONS, type GameState, type Settings } from '../src/shared/types'

const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
const start = (n: number, over: Partial<Settings>, seed = 1, club?: string) => newGame(
  Array.from({ length: n }, (_, i) => ({ id: `m${i}`, name: `M${i}`, paddle: i + 1, bot: i > 0, ...(club && { club }) })), STARTER, { ...DEFAULT_SETTINGS, winner: 'score', bench: 0, ...over }, 0, seeded(seed))
const offer = (g: GameState) => g.players.filter(p => !p.owner)

/** What must be true after any change: the counts, nobody twice, weak last options, a queue that fits. */
function sound(g: GameState, goods: number, lasts: number) {
  for (const s of POSITIONS) {
    const here = offer(g).filter(p => p.slot === s), sale = here.filter(p => !p.last)
    expect(sale).toHaveLength(goods); expect(here).toHaveLength(goods + lasts)
    for (const l of here.filter(p => p.last)) expect(l.asking).toBeLessThanOrEqual(Math.min(...sale.map(p => p.asking)))
  }
  const names = offer(g).filter(p => p.club !== 'G League').map(p => p.name)
  expect(new Set(names).size).toBe(names.length)
  expect(new Set(g.players.map(p => p.id)).size).toBe(g.players.length)
  expect([...g.queue].sort()).toEqual(offer(g).filter(p => !p.last).map(p => p.id).sort())
  for (const m of g.managers) if (m.bot) for (const p of offer(g)) expect(g.taste[`${m.id}:${p.id}`]).toBeGreaterThan(0)
  if (g.stage === 'auction') for (const p of offer(g)) { expect(p.start).toBeGreaterThanOrEqual(4); expect(p.fair).toBeGreaterThanOrEqual(4) }
}

describe('the room owner changes the options', () => {
  it('keeps every rule through a long row of random changes, in every kind of game', () => {
    for (const [n, over, club] of [[2, {}, undefined], [4, { mode: 'nailbiter' }, undefined]] as const) for (let seed = 1; seed <= 3; seed++) {
      const g = start(n, over, seed, club), rng = seeded(seed * 7), lasts = club ? n : 1
      let done = 0
      for (let i = 0; i < 30; i++) {
        const p = offer(g)[Math.floor(rng() * offer(g).length)]!, slot = POSITIONS[Math.floor(rng() * 5)]!, who = optionsFor(g, STARTER, slot), k = rng()
        const mine = offer(g).find(x => x.slot === slot && !x.last)!
        const error = change(g, k < .1 ? { slot: null } : k < .35 ? { slot } : k < .6 || !who.length ? { playerId: p.id, to: null } : { playerId: mine.id, to: who[Math.floor(rng() * who.length)]!.at }, STARTER, 1000, rng)
        if (error) expect(error).toMatch(/nobody else|no other/); else done++
        sound(g, n - 1, lasts)
      }
      expect(done).toBeGreaterThan(15); expect(g.changes).toBe(done)
    }
  })
  it('leaves a club story alone: there the options stay secret until their round', () => {
    const g = start(3, { scenario: 'verdict', budget: -30, cards: 'off' }, 1, 'Los Angeles Clippers')
    for (let i = 0; i < 40 && g.phase !== 'done'; i++) { expect(canChange(g)).toBe(false); expect(change(g, { slot: null }, STARTER, g.until ?? 0, seeded(1))).toMatch(/before the first player/); tick(g, nextAt(g)!, seeded(2)) }
  })
  it('puts in exactly the player who was picked, and gives everybody time to look', () => {
    const g = start(3, { studySec: 60 }), old = offer(g).find(p => p.slot === 'C' && !p.last)!, pick = optionsFor(g, STARTER, 'C')[0]!
    g.ready = ['m0']
    expect(change(g, { playerId: old.id, to: pick.at }, STARTER, 50_000, seeded(1))).toBeNull()
    expect(g.players.find(p => p.id === old.id)!.name).toBe(pick.name)
    expect(g.ready).toEqual([]); expect(g.until).toBe(80_000)
    expect(change(g, { playerId: old.id, to: pick.at }, STARTER, 50_000, seeded(1))).toMatch(/already/)
    const pg = STARTER.findIndex(p => p.position === 'PG')
    expect(change(g, { playerId: old.id, to: pg }, STARTER, 50_000, seeded(1))).toMatch(/cannot play/)
  })
  it('never shows the hidden last option and stops at the first lot', () => {
    const g = start(3, { studySec: 60 }), last = offer(g).find(p => p.last)!
    expect(change(g, { playerId: last.id, to: 5 }, STARTER, 0, seeded(1))).toMatch(/at random/)
    change(g, { playerId: last.id, to: null }, STARTER, 0, seeded(1))
    expect(viewGame(g, 'm0').players.filter(p => p.last).every(p => Object.keys(p).length === 3)).toBe(true)
    while (g.phase !== 'bidding') tick(g, g.until!, seeded(2))
    expect(canChange(g)).toBe(false)
    expect(change(g, { slot: null }, STARTER, g.until ?? 1e6, seeded(1))).toMatch(/before the first player/)
  })
})
