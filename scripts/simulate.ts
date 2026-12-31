// Plays many games with computer managers and prints how the money worked out. Run: npm run simulate
import { newGame, nextAt, tick, viewGame } from '../src/shared/game'
import { STARTER, STARTER_INFOS } from '../src/shared/starter'
import { SCENARIO, clubsFor, clubsOf } from '../src/shared/clubs'
import { DEFAULT_SETTINGS, isPlace, THEME_IDS, type Settings } from '../src/shared/types'
const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
// THEMES=1 npm run simulate: every theme of the blank auction
const themes = process.env.THEMES ? (process.env.THEMES === '1' ? THEME_IDS : process.env.THEMES.split(',') as typeof THEME_IDS[number][]) : (['mix'] as const)
for (const theme of themes) {
  for (const id of process.env.THEMES ? ['blank'] as const : ['blank', 'rebuild', 'race', 'verdict', 'giant', 'dance', 'underdog'] as const) for (const mode of ['classic', 'nailbiter'] as const) for (const n of process.env.THEMES ? [2, 4] : id === 'blank' ? [2, 3, 4] : [3]) {
    const N = 80, t = { min: 0, lots: 0, unsold: 0, open: 0, left: 0, dear: 0, last: 0, kid: 0, up: 0, start: 0, sold: 0, bought: 0, benchPrice: 0, benchN: 0, neg: 0 }, wins = Array(n).fill(0), prices: string[] = []
    for (let k = 0; k < N; k++) {
      const s: Settings = { ...DEFAULT_SETTINGS, ...SCENARIO[id].set, scenario: id, mode, theme, teams: theme === 'own' ? ['Los Angeles Lakers', 'Boston Celtics'] : [] }, clubs = id === 'blank' ? [] : clubsFor(id, clubsOf(STARTER, s, STARTER_INFOS), n), rng = seeded(k * 7 + n)
      const g = newGame(Array.from({ length: n }, (_, i) => ({ id: 'm' + i, name: 'M' + i, paddle: i + 1, bot: true, ...(clubs[i] && { club: clubs[i] }) })), STARTER, s, 0, rng, STARTER_INFOS)
      let now = 0
      while (g.phase !== 'done') { now = nextAt(g)!; tick(g, now, rng) }
      const P = (id: string) => g.players.find(p => p.id === id)!
      t.min += now / 60000 / N; t.lots += g.results.length / N
      for (const r of g.results) { const p = P(r.playerId), x = r.result; if (!x.managerId) t.unsold += 1 / N; else { if (x.price <= (g.settings.mode === 'classic' ? p.start : (p.low ?? 4))) t.open += 1 / N; if (isPlace(p.slot)) { t.benchPrice += x.price; t.benchN++ } } }
      t.dear += Math.max(0, ...g.results.map(r => r.result.price)) / N
      for (const m of g.managers) { t.left += m.money / n / N; t.start += m.startMoney / n / N; t.sold += m.sold.length / n / N; for (const x of Object.values(m.team)) { if (x!.how === 'last') t.last += 1 / n / N; if (x!.how === 'won') t.bought += 1 / n / N; if (P(x!.playerId).club === 'G League') t.kid += 1 / n / N }; t.up += (g.outcome!.rating[m.id]!.net - m.startStrength) / n / N }
      wins[g.managers.findIndex(m => m.id === g.outcome!.winnerId)]++
      if (k < 1) prices.push(...g.results.slice(0, 40).map(r => `${P(r.playerId).name.split(' ').at(-1)} ${P(r.playerId).slot} w${P(r.playerId).value} ${P(r.playerId).start}>${r.result.price}${r.result.managerId ?? '-'}`))
    }
    console.log(theme, id, mode, n, Object.entries({ ...t, benchPrice: t.benchPrice / Math.max(1, t.benchN) }).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' | '), 'wins', wins.join(), n === 3 && mode === 'classic' ? '\n   ' + prices.join(', ') : '')
  }
}
