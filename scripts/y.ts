import { newGame, nextAt, ratingOf, tick } from '../src/shared/game'
import { STARTER, STARTER_INFOS } from '../src/shared/starter'
import { SCENARIO, clubsOf, squadOf } from '../src/shared/clubs'
import { skillsOf } from '../src/shared/rating'
import { offerFor } from '../src/shared/value'
import { DEFAULT_SETTINGS } from '../src/shared/types'
const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
const P = Number(process.env.P), s0 = { ...DEFAULT_SETTINGS, ...SCENARIO.race.set, scenario: 'race' as const, winner: 'score' as const }
const names = clubsOf(STARTER, s0, STARTER_INFOS).map(c => c.name), t0 = Date.now()
for (let k = 0; Date.now() - t0 < 50000; k++) {
  const rng = seeded(k * 1009 + P), pool = [...names], clubs = Array.from({ length: 4 }, () => pool.splice(Math.floor(rng() * pool.length), 1)[0]!)
  const g = newGame(clubs.map((club, i) => ({ id: 'm' + i, name: 'M' + i, paddle: i + 1, bot: true, club })), STARTER, { ...s0, mode: k % 2 ? 'classic' : 'nailbiter' }, 0, rng, STARTER_INFOS)
  while (g.phase !== 'vote') tick(g, nextAt(g)!, rng)
  for (const m of g.managers) {
    const q = squadOf(STARTER, m.club!), im = Object.values(q.team).map(p => skillsOf(p!).impact).sort((a, b) => b - a), bi = q.bench.map(p => skillsOf(p).impact).sort((a, b) => b - a)
    const off = Object.values(q.team).map(p => offerFor(p!, s0)).sort((a, b) => b - a), bo = q.bench.map(p => offerFor(p, s0)).sort((a, b) => b - a).slice(0, 5).reduce((a, b) => a + b, 0)
    console.log([m.club, ratingOf(g, m).net, m.startStrength, m.startMoney, ...im, ...Array.from({length:5},(_, i) => bi[i] ?? -2), off.reduce((a, b) => a + b, 0), bo].join(','))
  }
}
