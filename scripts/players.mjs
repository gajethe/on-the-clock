// Makes src/shared/squads.ts from data/players-2026-12-30.csv: npm run players
import { readFileSync, writeFileSync } from 'node:fs'
const TEAMS = {
  ATL: ['Atlanta Hawks', 'c8102e fdb927'], BOS: ['Boston Celtics', '007a33 ffffff'], BRK: ['Brooklyn Nets', '141414 ffffff'], CHI: ['Chicago Bulls', 'ce1141 141414'],
  CHO: ['Charlotte Hornets', '00788c 1d1160'], CLE: ['Cleveland Cavaliers', '6f263d ffb81c'], DAL: ['Dallas Mavericks', '00538c b8c4ca'], DEN: ['Denver Nuggets', '0e2240 fec524'],
  DET: ['Detroit Pistons', '1d42ba c8102e'], GSW: ['Golden State Warriors', '1d428a ffc72c'], HOU: ['Houston Rockets', 'ce1141 c4ced4'], IND: ['Indiana Pacers', '002d62 fdbb30'],
  LAC: ['Los Angeles Clippers', '0c2340 c8102e'], LAL: ['Los Angeles Lakers', 'fdb927 552583'], MEM: ['Memphis Grizzlies', '5d76a9 12173f'], MIA: ['Miami Heat', '141414 98002e'],
  MIL: ['Milwaukee Bucks', '00471b eee1c6'], MIN: ['Minnesota Timberwolves', '0c2340 78be20'], NOP: ['New Orleans Pelicans', '0c2340 c8a26b'], NYK: ['New York Knicks', '006bb6 f58426'],
  OKC: ['Oklahoma City Thunder', '007ac1 ef3b24'], ORL: ['Orlando Magic', '0077c0 141414'], PHI: ['Philadelphia 76ers', '006bb6 ed174c'], PHO: ['Phoenix Suns', '1d1160 e56020'],
  POR: ['Portland Trail Blazers', 'e03a3e 141414'], SAC: ['Sacramento Kings', '5a2d81 c4ced4'], SAS: ['San Antonio Spurs', 'c4ced4 141414'], TOR: ['Toronto Raptors', 'ce1141 141414'],
  UTA: ['Utah Jazz', '002b5c f9a01b'], WAS: ['Washington Wizards', '002b5c e31837'],
}
const [head, ...lines] = readFileSync('data/players-2026-12-30.csv', 'utf8').replace(/^\ufeff/, '').trim().split(/\r?\n/)
const cells = l => [...l.matchAll(/("([^"]*)"|[^,]*)(,|$)/g)].slice(0, -1 + (l.endsWith(',') ? 1 : 0) || undefined).map(m => m[2] ?? m[1])
const keys = cells(head), rows = lines.map(l => Object.fromEntries(cells(l).map((v, i) => [keys[i], v])))
const YEARS = ['2026_27', '2025_26', '2024_25', '2023_24']
const PRIZE = { 'MVP-1': 'MVP', 'DPOY-1': 'Defensive Player of the Year', 'ROY-1': 'Rookie of the Year', '6MOY-1': 'Sixth Man of the Year', 'MIP-1': 'Most Improved', 'CPOY-1': 'Clutch Player of the Year', NBA1: 'All-NBA first team', NBA2: 'All-NBA second team', NBA3: 'All-NBA third team', DEF1: 'All-Defense first team', DEF2: 'All-Defense second team', AS: 'All-Star' }
const ORDER = Object.keys(PRIZE), FORM = { hot: 'hot', cold: 'cold', steady: 'steady', 'too few minutes': 'few', 'not played this season': 'out' }
const out = []
for (const [code, [name, colors]] of Object.entries(TEAMS)) {
  const all = rows.filter(r => r.team === code), payroll = all.reduce((s, r) => s + (+r.salary_m || 0), 0)
  out.push(`# ${name}|${colors}|${payroll.toFixed(1)}`)
  for (const r of all.filter(r => r.in_first_list === 'yes').sort((a, b) => b.worth_m - a.worth_m)) {
    const seasons = YEARS.map(y => r['games_' + y] ? ['games', 'min', 'pts', 'reb', 'ast', 'stl', 'blk', 'impact'].map(k => r[`${k}_${y}`]).join(',') : '')
    while (seasons.length && !seasons.at(-1)) seasons.pop()
    const prizes = YEARS.flatMap(y => (r['awards_' + y] || '').split(',').filter(a => PRIZE[a]).map(a => [a, '20' + y.slice(-2)])).sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]) || b[1] - a[1])
    out.push([r.pos, r.name, Math.max(2, +r.worth_m), r.salary_m ? +r.salary_m : 2, r.age, FORM[r.form], prizes.map(p => p[0] + ':' + p[1].slice(2)).join(' '), seasons.join(';'), [r.level, r.playmaking, r.scoring, r.shooter === 'yes' ? 1 : 0, r.block].join(',')].join('|'))
  }
}
writeFileSync('src/shared/squads.ts', `// Made by scripts/players.mjs from data/. Do not edit: change data/ and run "npm run players".
// # team|colours|whole payroll      position|name|worth|salary|age|form|awards|seasons, newest first: games,minutes,points,rebounds,assists,steals,blocks,impact|level,playmaking,scoring,shooter,shot blocking
export const PRIZES: Record<string, string> = ${JSON.stringify(PRIZE)}
export const ROWS = \`
${out.join('\n')}
\`
`)
console.log(out.length - 30, 'players')

// The bars and the detailed numbers on the player card, from data/details-2026-12-30.csv.
const [dh, ...dl] = readFileSync('data/details-2026-12-30.csv', 'utf8').trim().split(/\r?\n/), dk = cells(dh)
const KEYS = ['pts', 'usage', 'ts', 'threes', 'ft', 'ast', 'tov', 'reb', 'stl', 'blk', 'off', 'def'], BARS = ['b_scoring', 'b_shooting', 'b_playmaking', 'b_rebounding', 'b_steals', 'b_blocks']
const detail = dl.map(l => Object.fromEntries(cells(l).map((v, i) => [dk[i], v]))).map(r =>
  [r.name, r.season, r.minutes, [r.fg, r.p3, r.ft_known === '1' ? r.ft : ''].join(','), BARS.map(k => r[k]).join(','), KEYS.map(k => k === 'ft' && r.ft_known === '0' ? '' : `${r[k]}:${r['p_' + k]}`).join(',')].join('|'))
// The legends, from data/legends-2026-12-31.csv. Their bars go to the same list as everybody's.
const [lh, ...ll] = readFileSync('data/legends-2026-12-31.csv', 'utf8').trim().split(/\r?\n/), lk = cells(lh)
const greats = ll.map(l => Object.fromEntries(cells(l).map((v, i) => [lk[i], v]))), season = y => `${y - 1}-${String(y).slice(-2)}`
detail.push(...greats.map(r => [r.name, `${season(+r.first)} to ${season(+r.last)}`, r.minutes, r.pct, r.bars, r.keys].join('|')))
writeFileSync('src/shared/greats.ts', `// Made by scripts/players.mjs from data/. Do not edit.
// position|name|team|colours|worth|age|first and last season|own estimate|awards|seasons, newest first: games,minutes,points,rebounds,assists,steals,blocks,impact|level,playmaking,scoring,shooter,shot blocking
export const ROWS = \`
${greats.map(r => [r.position, r.name, r.team, r.colors, r.worth, r.age, `${r.first} ${r.last}`, r.estimated ? 1 : 0, r.awards, r.seasons, [r.level, r.playmaking, r.scoring, r.shooter === 'yes' ? 1 : 0, r.block].join(',')].join('|')).join('\n')}
\`
`)
writeFileSync('src/client/details.ts', `// Made by scripts/players.mjs from data/. Do not edit.
// name|season|minutes|field goals, threes, free throws in percent|bars, 0 to 99 in his position|${KEYS.join(', ')}, each with his place
export const ROWS = \`
${detail.join('\n')}
\`
`)
console.log(detail.length, 'with details')
console.log(greats.length, 'legends')
