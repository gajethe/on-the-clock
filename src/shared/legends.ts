// A hundred greats who have retired, twenty for every position, each as good as in his best three seasons in a row.
import { ROWS } from './greats'
import { plain } from './names'
import { SKILLS } from './starter'
import type { ListPlayer, Position, Stats } from './types'
import { ranked } from './value'

const label = (y: number) => `${y - 1}-${String(y).slice(-2)}`
export const LEGENDS: readonly ListPlayer[] = ranked(ROWS.trim().split('\n').map((row): ListPlayer => {
  const [position, name, club, colors, value, age, years, estimated, award, seasons, skill] = row.split('|') as [Position, ...string[]]
  const [impact, ast, off, shot, block] = skill!.split(',').map(Number), [first, last] = years!.split(' ').map(Number)
  SKILLS.set(plain(name!), { worth: Number(value), impact: impact!, ast: ast!, off: off!, shot: shot === 1, block: block! })
  return {
    name: name!, position, club: club!, colors: colors!.split(' ').map(c => '#' + c) as [string, string], value: Number(value), age: Number(age), legend: `${first! - 1} to ${last}`,
    ...(estimated === '1' && { estimated: true as const }), ...(award && { award }),
    seasons: seasons!.split(';').map((x): Stats => {
      const [y, line] = x.split(':') as [string, string], v = line.split(',').map(n => n === '' ? undefined : Number(n)), KEYS = ['games', 'min', 'pts', 'reb', 'ast', 'stl', 'blk', 'impact'] as const
      return { season: label(Number(y)), ...Object.fromEntries(KEYS.flatMap((k, i) => v[i] === undefined ? [] : [[k, v[i]]])) } as Stats
    }),
  }
}))
/** The legends for this list: nobody who is in it already. */
export function legendsFor(list: readonly ListPlayer[]): ListPlayer[] {
  const had = new Set(list.map(p => plain(p.name)))
  return LEGENDS.filter(p => !had.has(plain(p.name)))
}
