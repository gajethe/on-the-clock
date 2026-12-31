import { newGame, nextAt, ratingOf, tick } from '../src/shared/game'
import { STARTER, STARTER_INFOS } from '../src/shared/starter'
import { SCENARIO } from '../src/shared/clubs'
import { DEFAULT_SETTINGS } from '../src/shared/types'
const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
const N = Number(process.env.N ?? 60)
for (const [id, clubs] of [['race', ['San Antonio Spurs','Los Angeles Lakers','Boston Celtics','Houston Rockets']],['race', ['San Antonio Spurs','Oklahoma City Thunder','Denver Nuggets','Boston Celtics']],['race', ['San Antonio Spurs','Los Angeles Lakers','Boston Celtics']],['underdog',['Memphis Grizzlies','Charlotte Hornets','Utah Jazz','Brooklyn Nets']],['race',['New York Knicks','Miami Heat','Utah Jazz','Brooklyn Nets']]] as const) if (!process.env.ONLY || clubs[1] === process.env.ONLY) for (const mode of ['classic','nailbiter'] as const) {
  const t = clubs.map(() => ({ start: 0, net: 0, head: 0, best: 0, win: 0, money: 0, sd: 0 }))
  let deals = 0, best = 0
  for (let k = 0; k < N; k++) {
    const rng = seeded(k * 13 + 1), g = newGame(clubs.map((club, i) => ({ id: 'm' + i, name: 'M' + i, paddle: i + 1, bot: true, club })), STARTER, { ...DEFAULT_SETTINGS, ...SCENARIO[id].set, scenario: id, mode }, 0, rng, STARTER_INFOS)
    while (g.phase !== 'done') tick(g, nextAt(g)!, rng)
    const nets = g.managers.map(m => ratingOf(g, m).net + m.head), top = nets.indexOf(Math.max(...nets))
    t[top]!.best += 1 / N; if (g.managers[top]!.id === g.outcome!.winnerId) best += 1 / N
    g.managers.forEach((m, i) => { const x = t[i]!; x.start += m.startStrength / N; x.net += ratingOf(g, m).net / N; x.head += m.head / N; x.money += m.startMoney / N; if (g.outcome!.winnerId === m.id) x.win += 1 / N; deals += m.deals.length / N / clubs.length })
  }
  console.log(id, mode, clubs.map((c, i) => `${c.split(' ').at(-1)} start ${t[i]!.start.toFixed(1)} $${t[i]!.money.toFixed(0)} net ${t[i]!.net.toFixed(1)} head ${t[i]!.head.toFixed(1)} best ${(t[i]!.best * 100).toFixed(0)}% wins ${(t[i]!.win * 100).toFixed(0)}%`).join(' | '), 'deals', deals.toFixed(1), 'bestwins', best.toFixed(2))
}
