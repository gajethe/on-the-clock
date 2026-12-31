import { describe, expect, it } from 'vitest'
import { HOST_AWAY_MS, TTL_MS, Room, allowMessage, cleanSettings, createRoom, newBucket, parseMsg, readList } from '../src/server/room-core'
import { STARTER } from '../src/shared/starter'
import { DEFAULT_SETTINGS, POSITIONS, type ClientMsg, type Settings } from '../src/shared/types'

const seeded = (a = 1) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
const join = (name = 'Ana'): ClientMsg => ({ t: 'join', token: 'x'.repeat(20), name })
const T = 1_000_000

function setup(humans = 2, over: Partial<Settings> = {}) {
  const room = new Room(createRoom('ABCDE', T, { ...DEFAULT_SETTINGS, winner: 'score', studySec: 0, ...over }), seeded())
  const ids: string[] = []
  for (let i = 0; i < humans; i++) ids.push(room.handle(null, 'w', join('P' + i), T, 'hash' + i).seat!)
  return { room, ids, online: new Set(ids) }
}
function started(humans = 2, over: Partial<Settings> = {}) {
  const x = setup(humans, over)
  x.room.presence(x.online, T)
  expect(x.room.handle(x.ids[0]!, 'w', { t: 'start' }, T).error).toBeUndefined()
  return x
}
const settings = (room: Room, id: string, over: Partial<Settings>) => room.handle(id, 'w', { t: 'settings', settings: { ...room.s.settings, ...over } }, T)
const paddles = (room: Room) => room.s.seats.map(s => s.paddle)

describe('seats', () => {
  it('gives the room to the first person, the lowest free paddle and the same seat to the same token', () => {
    const { room, ids } = setup(4)
    expect(room.s.owner).toBe(ids[0])
    expect(paddles(room)).toEqual([1, 2, 3, 4])
    expect(room.handle(null, 'w', join(), T, 'hash9').error).toMatch(/taken/)
    room.handle(ids[0]!, 'w', { t: 'kick', seat: ids[1]! }, T)
    expect(room.s.seats.map(s => s.id)).not.toContain(ids[1])
    expect(room.handle(null, 'w', join(), T, 'hash9').error).toBeUndefined()
    expect(paddles(room).sort()).toEqual([1, 2, 3, 4])
    expect(room.handle(null, 'w', join('other'), T, 'hash2').seat).toBe(ids[2])
    expect(room.s.seats).toHaveLength(4)
  })
  it('lets a hosting owner sit outside the four places and refuses to come back when full', () => {
    const { room, ids } = setup(1)
    settings(room, ids[0]!, { host: 'owner' })
    for (let i = 0; i < 4; i++) expect(room.handle(ids[0]!, 'w', { t: 'addBot' }, T).error).toBeUndefined()
    expect(paddles(room)).toEqual([0, 1, 2, 3, 4])
    expect(settings(room, ids[0]!, { host: 'computer' }).error).toMatch(/taken/)
    expect(room.s.settings.host).toBe('owner')
    expect(room.handle(ids[0]!, 'w', { t: 'start' }, T).error).toBeUndefined()
    expect(room.s.game!.managers).toHaveLength(4)
  })
  it('only lets the owner run the lobby and only the lobby take new people', () => {
    const { room, ids } = started(2)
    expect(room.handle(ids[1]!, 'w', { t: 'again' }, T).error).toMatch(/owner/)
    expect(room.handle(ids[0]!, 'w', { t: 'again' }, T).error).toMatch(/not over/)
    expect(room.handle(ids[0]!, 'w', { t: 'addBot' }, T).error).toMatch(/lobby/)
    expect(room.handle(null, 'w', join(), T, 'new').error).toMatch(/watch/)
    expect(room.handle(null, 'w', join(), T, 'hash1').seat).toBe(ids[1])
    room.s.game!.phase = 'done'
    expect(room.handle(ids[0]!, 'w', { t: 'again' }, T).changed).toBe(true)
    expect(room.s).toMatchObject({ status: 'lobby', game: null })
    expect(room.s.seats).toHaveLength(2)
  })
  it('refuses a start with too few managers or too small a list', () => {
    const { room, ids } = setup(1)
    expect(room.handle(ids[0]!, 'w', { t: 'start' }, T).error).toMatch(/At least 2/)
    room.handle(ids[0]!, 'w', { t: 'addBot' }, T)
    room.players = STARTER.slice(0, 6)
    expect(room.view(ids[0]!, 'w', 0, T).listProblems.length).toBeGreaterThan(0)
    expect(room.handle(ids[0]!, 'w', { t: 'start' }, T).error).toMatch(/Too few/)
  })
})

describe('input', () => {
  it('understands only well formed messages', () => {
    for (const raw of ['', 'x', 'null', '[]', '{}', '{"t":"nope"}', '{"t":"join","name":"a","token":"short"}', '{"t":"act"}', '{"t":"act","action":{"type":"sell"}}',
      '{"t":"act","action":{"type":"bid","amount":"5"}}', '{"t":"act","action":{"type":"bid","amount":1e99}}', '{"t":"act","action":{"type":"vote"}}', '{"t":"react","emoji":"x"}',
      '{"t":"kick","seat":1}', '{"t":"settings","settings":[]}', `{"t":"watch","pad":"${'a'.repeat(5000)}"}`]) expect(parseMsg(raw), raw).toBeNull()
    expect(parseMsg('{"t":"act","action":{"type":"bid","amount":5,"x":1}}')).toEqual({ t: 'act', action: { type: 'bid', amount: 5 } })
    expect(parseMsg(new ArrayBuffer(3))).toBeNull()
  })
  it('holds settings to their limits', () => {
    expect(cleanSettings({ ...DEFAULT_SETTINGS, extra: 1 })).toEqual(DEFAULT_SETTINGS)
    for (const over of [{ budget: 58 }, { budget: 1002 }, { budget: 165 }, { lastFee: 0 }, { lastFee: 22 }, { lastFee: 7 }, { tax: 'yes' }, { studySec: 30 }, { bidSec: 10 }, { breakSec: 0 }, { mode: 'x' }, { showLast: 1 }, { sealedFinal: 'no' }, { tap: 'x' }, { host: 'x' }, { budget: '500' }])
      expect(cleanSettings({ ...DEFAULT_SETTINGS, winner: 'score', ...over }), JSON.stringify(over)).toBeNull()
  })
  it('limits messages to 10 a second', () => {
    const b = newBucket()
    expect(Array.from({ length: 12 }, () => allowMessage(b, 5000)).filter(Boolean)).toHaveLength(10)
    expect(allowMessage(b, 6000)).toBe(true)
  })
  it('checks an uploaded list and who may upload it', () => {
    expect(readList({ players: 'x' })).toHaveProperty('error')
    expect(readList({ players: Array(1001).fill(STARTER[0]) })).toHaveProperty('error')
    expect(readList({ players: [STARTER[0], { name: 'x' }] })).toEqual({ error: expect.stringMatching(/^Player 2/) })
    const { room } = setup(2)
    expect(room.setList('hash1', 'n', [], 0, T)).toMatch(/owner/)
    expect(room.setList('hash0', 'Mine', STARTER, 0, T)).toBeNull()
    expect(room.s.list).toEqual({ name: 'Mine', count: STARTER.length, photos: 0 })
  })
})

describe('presence and time', () => {
  it('stops the game when no human manager is there and goes on when one returns', () => {
    const { room, ids, online } = started(2)
    expect(room.presence(new Set([ids[1]!]), T + 10)).toBe(true)
    expect(room.s.game!.pausedAt).toBeNull()
    room.presence(new Set(), T + 20)
    expect(room.s.game!.pausedAt).toBe(T + 20)
    expect(room.nextWake(T + 20)).toBe(T + TTL_MS)
    const until = room.s.game!.until!
    room.presence(online, T + 5020)
    expect(room.s.game).toMatchObject({ pausedAt: null, until: until + 5000 })
  })
  it('does not undo a pause of the owner', () => {
    const { room, ids, online } = started(2)
    room.handle(ids[0]!, 'w', { t: 'act', action: { type: 'pause' } }, T)
    room.presence(new Set(), T + 1)
    room.presence(online, T + 2)
    expect(room.s.game!.pausedAt).toBe(T)
    expect(room.handle(ids[1]!, 'w', { t: 'act', action: { type: 'resume' } }, T + 3).error).toMatch(/owner/)
    expect(room.handle(ids[0]!, 'w', { t: 'act', action: { type: 'resume' } }, T + 3).changed).toBe(true)
    expect(room.s.game!.pausedAt).toBeNull()
  })
  it('passes the owner role on after 60 seconds, only when the computer hosts', () => {
    for (const host of ['computer', 'owner'] as const) {
      const { room, ids } = setup(3, { host })
      room.presence(new Set([ids[1]!, ids[2]!]), T)
      room.tick(T + HOST_AWAY_MS - 1)
      expect(room.s.owner).toBe(ids[0])
      room.tick(T + HOST_AWAY_MS)
      expect(room.s.owner).toBe(host === 'computer' ? ids[1] : ids[0])
    }
  })
  it('skips the wait when everybody there is ready', () => {
    const { room, ids, online } = started(2)
    for (const id of ids) room.handle(id, 'w', { t: 'act', action: { type: 'ready' } }, T + 1)
    expect(room.presence(online, T + 1)).toBe(true)
    expect(room.s.game!.phase).toBe('wheel')
  })
  it('closes after a quiet day', () => {
    const { room } = setup(1)
    expect(room.tick(T + TTL_MS).deleted).toBe(true)
  })
})

describe('whole games and views', () => {
  for (const mode of ['classic', 'nailbiter'] as const) {
    it(`computers finish a ${mode} game and no view tells a secret`, () => {
      const { room, ids } = setup(1, { host: 'owner', mode, sealedFinal: true })
      for (let i = 0; i < 3; i++) room.handle(ids[0]!, 'w', { t: 'addBot' }, T)
      room.presence(new Set(ids), T)
      room.handle(ids[0]!, 'w', { t: 'start' }, T)
      let now = T, rounds = 0
      while (room.s.game!.phase !== 'done') {
        now = room.nextWake(now)
        room.tick(now)
        const g = room.s.game!
        if (g.until === null && ['teams', 'show', 'study'].includes(g.phase)) room.handle(ids[0]!, 'w', { t: 'act', action: { type: 'next' } }, now)
        const view = room.view(null, 'w', 1, now).game!
        for (const k of ['queue', 'bot', 'taste', 'crowd', 'votes']) expect(view).not.toHaveProperty(k)
        for (const p of view.players) if (p.last && !g.managers.some(m => [...Object.values(m.team), ...Object.values(m.subs)].some(s => s!.playerId === p.id))) expect(p).toEqual({ id: p.id, slot: p.slot, last: true })
        if (view.round) expect(view.round).not.toHaveProperty('sealedBids')
        expect(++rounds).toBeLessThan(20_000)
      }
      for (const m of room.s.game!.managers) expect(Object.keys(m.team)).toHaveLength(POSITIONS.length)
    })
  }
})

describe('clubs in the lobby', () => {
  const T = (n: number) => String(n).repeat(64).slice(0, 64)
  it('dresses everybody, lets people choose, and starts with squads', () => {
    const r = new Room(createRoom('ABCDE', 0), Math.random), now = 1.8e12
    const a = r.handle(null, 'w', { t: 'join', name: 'Ann', token: 'x' }, now, T(1)).seat!, b = r.handle(null, 'w', { t: 'join', name: 'Bob', token: 'x' }, now, T(2)).seat!
    const set = (over: object) => r.handle(a, 'w', { t: 'settings', settings: { ...DEFAULT_SETTINGS, winner: 'score', scenario: 'race', budget: 20, balance: true, ...over } as never }, now)
    expect(set({}).error).toBeUndefined()
    const v = r.view(a, 'w', 0, now)
    expect(v.seats.map(s => s.club)).toEqual(['San Antonio Spurs', 'Los Angeles Lakers']); expect(v.clubs.length).toBeGreaterThan(5); expect(v.listProblems).toEqual([]); expect(v.money).toHaveLength(2)
    expect(r.handle(b, 'w', { t: 'club', seat: a, club: 'Boston Celtics' }, now).error).toBeTruthy(); expect(r.handle(b, 'w', { t: 'club', seat: b, club: 'Nowhere' }, now).error).toBeTruthy()
    expect(r.handle(b, 'w', { t: 'club', seat: b, club: 'Boston Celtics' }, now).error).toBeUndefined()
    expect(r.handle(b, 'w', { t: 'extra', seat: b, money: 10 }, now).error).toBeTruthy(); r.handle(a, 'w', { t: 'extra', seat: b, money: 10 }, now)
    for (const bad of [{ budget: 21 }, { scenario: 'blank', budget: -30 }, { resale: 10 }, { cards: 'yes' }, { maxSales: 99 }]) expect(set(bad).error).toBeTruthy()
    expect(r.handle(a, 'w', { t: 'start' }, now).error).toBeUndefined()
    expect(r.s.game!.managers.map(m => m.club)).toEqual(['San Antonio Spurs', 'Boston Celtics']); expect(r.view(b, 'w', 0, now).game!.phase).toBe('market')
  })
})
