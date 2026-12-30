// The built-in player list: 30 teams, December 2026. An imported list replaces it.
import { PRIZES, ROWS } from './squads'
import { plain } from './clubs'
import type { ClubInfo, Form, ListPlayer, Position, Stats } from './types'

const YEARS = ['2026-27', '2025-26', '2024-25', '2023-24']
/** What the squad rating needs, by plain name. */
export const SKILLS = new Map<string, { worth: number; impact: number; ast: number; off: number; shot: boolean; block: number }>()
const list: ListPlayer[] = [], infos: ClubInfo[] = []
let club = '', colors: [string, string] = ['#888888', '#ffffff']
for (const row of ROWS.trim().split('\n')) {
  const c = row.split('|')
  if (row.startsWith('# ')) {
    club = c[0]!.slice(2); colors = c[1]!.split(' ').map(x => '#' + x) as [string, string]
    infos.push({ club, payroll: Number(c[2]) })
    continue
  }
  const [position, name, value, salary, age, form, awards, seasons, skill] = c as [Position, string, string, string, string, Form, string, string, string]
  const [impact, ast, off, shot, block] = skill.split(',').map(Number)
  SKILLS.set(plain(name), { worth: Number(value), impact: impact!, ast: ast!, off: off!, shot: shot === 1, block: block! })
  const years = seasons.split(';').map((x, i): Stats | null => {
    if (!x) return null
    const [games, min, pts, reb, ast, stl, blk, impact] = x.split(',').map(Number)
    return { season: YEARS[i]!, games: games!, min: min!, pts: pts!, reb: reb!, ast: ast!, stl: stl!, blk: blk!, impact: impact! }
  }).filter(x => x !== null)
  const by = new Map<string, string[]>()
  for (const a of awards.split(' ').filter(Boolean)) { const [id, y] = a.split(':') as [string, string]; by.set(PRIZES[id]!, [...(by.get(PRIZES[id]!) ?? []), '20' + y]) }
  const award = [...by].map(([what, ys]) => `${what} ${ys.join(', ')}`).join('; ')
  list.push({ name, position, club, colors, value: Number(value), salary: Number(salary), age: Number(age), form, ...(award && { award }), ...(years.length && { seasons: years }) })
}
export const STARTER: ListPlayer[] = list
export const STARTER_INFOS: ClubInfo[] = infos
