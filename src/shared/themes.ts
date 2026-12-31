// Themes of the blank auction: who is in the pool. A theme names teams, or it says something about the players.
import { plain } from './clubs'
import type { Good } from './draw'
import { legendsFor } from './legends'
import { asRanked } from './value'
import { POSITIONS, type ListPlayer, type Settings, type ThemeId } from './types'

const DIVISION = {
  atlantic: ['Boston Celtics', 'Brooklyn Nets', 'New York Knicks', 'Philadelphia 76ers', 'Toronto Raptors'],
  central: ['Chicago Bulls', 'Cleveland Cavaliers', 'Detroit Pistons', 'Indiana Pacers', 'Milwaukee Bucks'],
  southeast: ['Atlanta Hawks', 'Charlotte Hornets', 'Miami Heat', 'Orlando Magic', 'Washington Wizards'],
  northwest: ['Denver Nuggets', 'Minnesota Timberwolves', 'Oklahoma City Thunder', 'Portland Trail Blazers', 'Utah Jazz'],
  pacific: ['Golden State Warriors', 'Los Angeles Clippers', 'Los Angeles Lakers', 'Phoenix Suns', 'Sacramento Kings'],
  southwest: ['Dallas Mavericks', 'Houston Rockets', 'Memphis Grizzlies', 'New Orleans Pelicans', 'San Antonio Spurs'],
}
export interface Theme { title: string; line: string; teams?: readonly string[]; who?: (p: ListPlayer) => boolean }
/** Standings of the morning of 30 December 2026 (Basketball Reference). Change both lists when they are out of date.
    Markets: Nielsen ranking of 2026-27 (sportsmediawatch.com). Toronto has no American rank. */
export const THEMES: Record<ThemeId, Theme> = {
  mix: { title: 'The usual mix', line: 'The better players of the whole league, a few surprises, no fillers.' },
  random: { title: 'Pot luck', line: 'Anybody who can play, from the whole league. A superstar next to a ninth man.' },
  top: { title: 'Superstars only', line: 'Only the eight best at every position start. The bench and the last options are mortals.' },
  young: { title: 'Young guns', line: 'Nobody older than 24.', who: p => p.age <= 24 },
  old: { title: 'Old heads', line: 'Nobody younger than 31. Bring ice.', who: p => p.age >= 31 },
  west: { title: 'Western Conference', line: '', teams: [...DIVISION.northwest, ...DIVISION.pacific, ...DIVISION.southwest] },
  east: { title: 'Eastern Conference', line: '', teams: [...DIVISION.atlantic, ...DIVISION.central, ...DIVISION.southeast] },
  atlantic: { title: 'Atlantic Division', line: '', teams: DIVISION.atlantic },
  central: { title: 'Central Division', line: '', teams: DIVISION.central },
  southeast: { title: 'Southeast Division', line: '', teams: DIVISION.southeast },
  northwest: { title: 'Northwest Division', line: '', teams: DIVISION.northwest },
  pacific: { title: 'Pacific Division', line: '', teams: DIVISION.pacific },
  southwest: { title: 'Southwest Division', line: '', teams: DIVISION.southwest },
  contenders: { title: 'Playoff contenders', line: 'The top six of each conference on 30 December.', teams: [
    'Boston Celtics', 'Philadelphia 76ers', 'Miami Heat', 'Detroit Pistons', 'Atlanta Hawks', 'Orlando Magic',
    'San Antonio Spurs', 'Los Angeles Lakers', 'Houston Rockets', 'Minnesota Timberwolves', 'Memphis Grizzlies', 'Dallas Mavericks'] },
  lottery: { title: 'Lottery teams', line: 'The ten worst records on 30 December. Somebody has to shine there.', teams: [
    'Sacramento Kings', 'Milwaukee Bucks', 'Los Angeles Clippers', 'New Orleans Pelicans', 'Utah Jazz', 'Washington Wizards', 'Brooklyn Nets', 'Toronto Raptors', 'Charlotte Hornets', 'Chicago Bulls'] },
  big: { title: 'Large markets', line: 'The teams of the ten biggest TV markets.', teams: [
    'New York Knicks', 'Brooklyn Nets', 'Los Angeles Lakers', 'Los Angeles Clippers', 'Chicago Bulls', 'Dallas Mavericks', 'Philadelphia 76ers', 'Houston Rockets', 'Atlanta Hawks', 'Washington Wizards', 'Boston Celtics', 'Golden State Warriors'] },
  small: { title: 'Small markets', line: 'The ten smallest TV markets with a team.', teams: [
    'Memphis Grizzlies', 'New Orleans Pelicans', 'Oklahoma City Thunder', 'Milwaukee Bucks', 'San Antonio Spurs', 'Utah Jazz', 'Indiana Pacers', 'Charlotte Hornets', 'Portland Trail Blazers', 'Cleveland Cavaliers'] },
  legends: { title: 'All-time greats', line: 'A hundred retired legends, each in his best three years. Today\'s league fills the bench and the last options.' },
  both: { title: 'Then and now', line: 'Half legends, half today. Settle it at last.' },
  own: { title: 'Pick the teams', line: 'Any teams you like. Take at least as many teams as managers, or the bench runs short.' },
}
export const THEME_GROUPS: readonly (readonly [string, readonly ThemeId[]])[] = [
  ['Whole league', ['mix', 'random', 'top', 'young', 'old']],
  ['Legends', ['legends', 'both']],
  ['Conferences', ['west', 'east']],
  ['Divisions', ['pacific', 'northwest', 'southwest', 'atlantic', 'central', 'southeast']],
  ['Teams', ['contenders', 'lottery', 'big', 'small', 'own']],
]
/** A theme is only for the blank auction: in a team story the league stays whole. */
export const themeOf = (s: Settings): ThemeId => s.scenario === 'blank' ? s.theme : 'mix'
export const teamsOf = (s: Settings): readonly string[] | undefined => themeOf(s) === 'own' ? s.teams : THEMES[themeOf(s)].teams
/** "Lakers", "Trail Blazers", "76ers". */
export const nick = (team: string) => /trail blazers$/i.test(team) ? 'Trail Blazers' : team.split(' ').at(-1)!

/** The players of the theme. Goes in and comes out ranked, so that "among the best four" keeps speaking of the league. */
export function themed(list: readonly ListPlayer[], s: Settings): ListPlayer[] {
  const t = themeOf(s)
  if (t === 'legends' || t === 'both') return asRanked([...list, ...legendsFor(list)])
  const teams = teamsOf(s), who = THEMES[themeOf(s)].who, names = teams && new Set(teams.map(plain))
  return asRanked(list.filter(p => (!names || names.has(plain(p.club))) && (!who || who(p))))
}
const STARS = 8
/** Who may be put on sale for the starting five, and how deep into the pool the draw goes. */
export function goodFor(list: readonly ListPlayer[], s: Settings): Good {
  const t = themeOf(s)
  if (t === 'legends') return { ok: p => !!p.legend, deep: true }
  if (t === 'both') return { ok: () => true, deep: false, half: p => !!p.legend }
  if (t !== 'top') return { ok: () => true, deep: t === 'random' }
  const best = new Set(POSITIONS.flatMap(pos => list.filter(p => p.position === pos).sort((a, b) => b.value - a.value).slice(0, STARS)).map(p => p.name))
  return { ok: p => best.has(p.name), deep: false }
}
