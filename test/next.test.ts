// The bench, hidden budgets, the best of every position, the Premier League tax, and players changed by hand.
import { describe, expect, it } from 'vitest'
import { cleanSettings, createRoom, parseMsg, readList, Room } from '../src/server/room-core'
import { act, limit, newGame, nextAt, teamStrength, tick, viewGame } from '../src/shared/game'
import { checkPlayer, listJson, parseList } from '../src/shared/importer'
import { change, MOST } from '../src/shared/options'
import { STARTER } from '../src/shared/starter'
import { DEFAULT_SETTINGS, isPlace, placesFor, POSITIONS, type GameState, type ListPlayer, type Settings } from '../src/shared/types'
import { bigMarket, ranked } from '../src/shared/value'

const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
const start = (n: number, over: Partial<Settings> = {}, seed = 1, club?: string) => newGame(
  Array.from({ length: n }, (_, i) => ({ id: `m${i}`, name: `M${i}`, paddle: i + 1, bot: true, ...(club && { club }) })), STARTER, { ...DEFAULT_SETTINGS, winner: 'score', bench: 0, studySec: 0, ...over }, 0, seeded(seed))
const to = (g: GameState, test: () => boolean, rng = seeded(5)) => { for (let i = 0; !test(); i++) { if (i > 20_000 || nextAt(g) === null) throw new Error('never got there'); tick(g, nextAt(g)!, rng) } }
const named = (name: string) => ranked(STARTER).find(p => p.name.includes(name))!
const offer = (g: GameState, slot: string) => g.players.filter(p => !p.owner && p.slot === slot && !p.last)
const man = (over: Partial<ListPlayer> = {}): ListPlayer => ({ name: 'Test Man', position: 'C', club: 'Nowhere', colors: ['#ffffff', '#000000'], value: 20, age: 25, ...over })

describe('the bench', () => {
  it('fills the five and every bench place, in every kind of game', () => {
    for (const [n, over, club] of [[2, { bench: 3 }], [4, { bench: 5, mode: 'nailbiter' }], [3, { bench: 5, scenario: 'rebuild', budget: 20 }, 'Sacramento Kings'], [4, { bench: 3, scenario: 'verdict', budget: -30, mode: 'nailbiter' }, 'Los Angeles Clippers']] as [number, Partial<Settings>, string?][]) for (let seed = 1; seed <= 3; seed++) {
      const g = start(n, over, seed, club), stages: string[] = []
      to(g, () => { if (stages.at(-1) !== g.stage) stages.push(g.stage); return g.phase === 'done' }, seeded(seed))
      expect(stages.indexOf('bench')).toBe(stages.length - 1)
      for (const m of g.managers) {
        expect(Object.keys(m.team)).toHaveLength(5); expect(Object.keys(m.subs).sort()).toEqual([...placesFor(over.bench!)].sort()); expect(m.money).toBeGreaterThanOrEqual(0)
      }
      const all = g.managers.flatMap(m => [...Object.values(m.team), ...Object.values(m.subs)].map(x => x.playerId))
      expect(new Set(all).size).toBe(all.length)
    }
  })
  it('keeps enough money back for a last option at every empty place', () => {
    const g = start(2, { bench: 5, budget: 160, lastFee: 6 })
    to(g, () => g.phase === 'bidding')
    expect(limit(g, g.managers[0]!, g.round!.slot)).toBe(160 - 9 * 6)
  })
  it('has no bench lots when the bench is off', () => {
    const g = start(2); to(g, () => g.phase === 'done')
    expect(g.results.every(r => POSITIONS.includes(g.players.find(p => p.id === r.playerId)!.slot as never))).toBe(true)
  })
  it('shortens the clock to 15 seconds', () => {
    const g = start(2, { bench: 3 }); for (const m of g.managers) m.bot = true
    to(g, () => g.stage === 'bench' && g.phase === 'bidding'); expect(g.round!.endsAt! - g.round!.opensAt).toBe(15_000)
  })
  it('counts, and lets a manager bring a bench player on before the vote only', () => {
    const g = start(3, { bench: 5 }); to(g, () => g.phase === 'show')
    const m = g.managers[0]!, out = m.team.C!.playerId, on = m.subs.BF1!.playerId, p = g.players.find(x => x.id === on)!
    expect(teamStrength(g, m)).toBeGreaterThan(teamStrength(g, { ...m, subs: {} }))
    const slot = POSITIONS.find(s => act(g, 'm0', { type: 'sub', place: 'BF1', slot: s }, 0, seeded(1), false) === null)
    expect(slot, p.position).toBeDefined()
    expect(m.team[slot!]!.playerId).toBe(on); expect(Object.values(m.subs).map(x => x.playerId)).not.toContain(on)
    expect(act(g, 'm0', { type: 'sub', place: 'BGU', slot: 'C' }, 0, seeded(1), false)).not.toBeNull()
    to(g, () => g.phase === 'vote')
    expect(act(g, 'm0', { type: 'sub', place: 'BF1', slot: slot! }, 0, seeded(1), false)).not.toBeNull()
    expect(out).toBeDefined()
  })
})

describe('hidden budgets', () => {
  it('shows nobody else his money unless the host wants that, and everything at the end', () => {
    expect(DEFAULT_SETTINGS.showMoney).toBe(false)
    const g = start(3), seen = (who: string) => viewGame(g, who)
    to(g, () => g.phase === 'bidding')
    expect(seen('m0').managers.map(m => m.money !== null)).toEqual([true, false, false])
    expect(Object.keys(seen('m0').limits)).toEqual(['m0'])
    expect(seen('watcher').managers.every(m => m.money === null)).toBe(true)
    // Nothing else in the view may give the sum away.
    g.managers[1]!.money = 123_457
    expect(JSON.stringify(seen('m0'))).not.toContain('123457')
    g.settings.showMoney = true; expect(seen('m0').managers.every(m => m.money !== null)).toBe(true)
    g.settings.showMoney = false; g.managers[1]!.money = 100
    to(g, () => g.phase === 'done'); expect(seen('m0').managers.every(m => m.money !== null)).toBe(true)
  })
  it('gives an old room without these settings the safe ones', () => {
    const { bench: _, showMoney: __, tax: ___, ...old } = DEFAULT_SETTINGS
    expect(cleanSettings(old)).toMatchObject({ bench: 0, tax: false, showMoney: false })
    expect(cleanSettings({ ...DEFAULT_SETTINGS, winner: 'score', bench: 4 })).toBeNull(); expect(cleanSettings({ ...DEFAULT_SETTINGS, showMoney: 'yes' })).toBeNull()
  })
})

describe('the best of every position', () => {
  it('marks at most four of each, whatever their age', () => {
    for (const x of ['Jokić', 'Wembanyama', 'Gilgeous-Alexander', 'Dončić']) expect(named(x).top, x).toBe(true)
    const top = ranked(STARTER).filter(p => p.top); expect(top.length).toBeLessThanOrEqual(20); expect(new Set(top.map(p => p.position)).size).toBe(5)
  })
  it('lets the host decide for one player, and never takes the mark from a file', () => {
    expect(ranked([...STARTER, man({ star: true })]).at(-1)!.top).toBe(true)
    const less = STARTER.map(p => p.name.includes('Joki') ? { ...p, star: false } : p); expect(ranked(less).find(p => p.name.includes('Joki'))!.top).toBe(false)
    expect(checkPlayer({ ...man(), top: true })).not.toHaveProperty('top'); expect(checkPlayer({ ...man(), star: true })).toHaveProperty('star', true)
  })
})

describe('the big market tax', () => {
  it('is a house rule for four teams', () => {
    for (const c of ['Los Angeles Lakers', 'New York Knicks', 'Boston Celtics', 'Golden State Warriors']) expect(bigMarket(c), c).toBe(true)
    for (const c of ['Los Angeles Clippers', 'Brooklyn Nets', 'Chicago Bulls', '', 'G League']) expect(bigMarket(c), c).toBe(false)
  })
  it('puts one step or more on the opening price when it is on, but not on a price set by hand', () => {
    for (const mode of ['classic', 'nailbiter'] as const) {
      const price = (club: string, tax: boolean, hand?: number) => {
        const g = start(2, { mode, tax }); g.phase = 'study'; g.until = 1e6
        expect(change(g, { add: 'C', to: null, player: man({ club, ...(hand && { startingPrice: hand }) }) }, STARTER, 0, seeded(1))).toBeNull()
        return g.players.find(p => p.name === 'Test Man')!.start
      }
      expect(price('Boston Celtics', false)).toBe(price('Nowhere', true)); expect(price('Boston Celtics', true)).toBeGreaterThanOrEqual(price('Nowhere', true) + 2)
      expect(price('Boston Celtics', true, 14)).toBe(price('Nowhere', true, 14))
    }
  })
})

describe('players changed before the first lot', () => {
  const ready = (over: Partial<Settings> = {}, seed = 1) => { const g = start(3, { studySec: 60, ...over }, seed); return g }
  it('edits one, and keeps what the form does not show', () => {
    const g = ready(), p = offer(g, 'C')[0]!
    expect(change(g, { playerId: p.id, player: man({ name: p.name, value: 5 }) }, STARTER, 0, seeded(1))).toBeNull()
    expect(g.players.find(x => x.id === p.id)).toMatchObject({ value: 5, club: 'Nowhere' })
    // The hidden option is still the weakest.
    const last = g.players.find(x => x.slot === 'C' && x.last)!; for (const x of offer(g, 'C')) expect(last.asking).toBeLessThanOrEqual(x.asking)
    expect(change(g, { playerId: p.id, player: man({ position: 'PG' }) }, STARTER, 0, seeded(1))).toMatch(/not play here/)
    expect(change(g, { playerId: p.id, player: man({ name: offer(g, 'PG')[0]!.name }) }, STARTER, 0, seeded(1))).toMatch(/already/)
  })
  it('adds up to the limit, takes the extra ones out and replaces one that is needed', () => {
    const g = ready()
    while (offer(g, 'C').length < MOST) expect(change(g, { add: 'C', to: null }, STARTER, 0, seeded(g.changes))).toBeNull()
    expect(change(g, { add: 'C', to: null }, STARTER, 0, seeded(1))).toMatch(/At most/)
    expect(new Set(g.players.map(p => p.id)).size).toBe(g.players.length); expect(g.queue.filter(id => offer(g, 'C').some(p => p.id === id))).toHaveLength(MOST)
    while (offer(g, 'C').length > 2) expect(change(g, { drop: offer(g, 'C')[0]!.id }, STARTER, 0, seeded(1))).toBeNull()
    const p = offer(g, 'C')[0]!; expect(change(g, { drop: p.id }, STARTER, 0, seeded(4))).toBeNull()
    expect(offer(g, 'C')).toHaveLength(2); expect(offer(g, 'C').some(x => x.name === p.name)).toBe(false)
  })
  it('plays to the end with extra options, on the bench too', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const g = ready({ bench: 5, mode: seed % 2 ? 'classic' : 'nailbiter' }, seed)
      for (const add of ['C', 'C', 'PG', 'BF1', 'BBI'] as const) expect(change(g, { add, to: null }, STARTER, 0, seeded(seed))).toBeNull()
      to(g, () => g.phase === 'done', seeded(seed))
      for (const m of g.managers) { expect(Object.keys(m.team)).toHaveLength(5); expect(Object.keys(m.subs)).toHaveLength(5); expect(m.money).toBeGreaterThanOrEqual(0) }
    }
  })
  it('takes these messages from the room owner only, and nothing broken', () => {
    const room = new Room(createRoom('ABCDE', 0, { ...DEFAULT_SETTINGS, winner: 'score', studySec: 60 }), seeded(1)), ids = ['a', 'b'].map((n, i) => room.handle(null, 'w', { t: 'join', token: 'x'.repeat(20), name: n }, 0, 'h' + i).seat!)
    room.presence(new Set(ids), 0); expect(room.handle(ids[0]!, 'w', { t: 'start' }, 0).error).toBeUndefined()
    const msg = parseMsg(JSON.stringify({ t: 'add', slot: 'C', to: null, player: man() }))!
    expect(room.handle(ids[1]!, 'w', msg, 0).error).toMatch(/owner/); expect(room.handle(ids[0]!, 'w', msg, 0).error).toBeUndefined()
    expect(room.s.game!.players.some(p => p.name === 'Test Man')).toBe(true)
    for (const bad of [{ t: 'add', slot: 'XX', to: null }, { t: 'edit', playerId: 'p1', player: { name: 'x' } }, { t: 'drop' }, { t: 'act', action: { type: 'sub', place: 'C', slot: 'C' } }, { t: 'act', action: { type: 'keep', on: 1 } }]) expect(parseMsg(JSON.stringify(bad)), JSON.stringify(bad)).toBeNull()
  })
})

describe('the list as a file', () => {
  it('comes back the same after a download', () => {
    const list = [...STARTER.slice(0, 40), man({ star: true, startingPrice: 16 })]
    const back = parseList('x.json', new TextEncoder().encode(listJson(list)))
    expect(back.problems).toEqual([])
    expect(back.players.map(p => [p.name, p.position, p.club, p.value, p.salary, p.form, p.seasons, p.age, p.star, p.startingPrice])).toEqual(list.map(p => [p.name, p.position, p.club, p.value, p.salary, p.form, p.seasons, p.age, p.star, p.startingPrice]))
    expect(readList({ name: 'x', players: back.players })).not.toHaveProperty('error')
  })
})
describe('the bench auction', () => {
  it('offers players worth 7 to 16 million, no stars', () => {
    for (const seed of [1, 2, 3]) {
      const g = start(3, { bench: 5 }, seed), lots = g.players.filter(p => isPlace(p.slot) && !p.last && !p.owner)
      expect(lots.length).toBeGreaterThan(5)
      for (const p of lots) { expect(p.value).toBeGreaterThanOrEqual(7); expect(p.value).toBeLessThanOrEqual(16) }
    }
  })
})
