// What a player does, as bars and numbers. A bar is his place from 0 to 99 among the players of his position.
import { plain } from '../shared/clubs'
import { POSITION_NAME, type PublicPlayer } from '../shared/types'
import { ROWS } from './details'

const SKILL = ['Scoring', 'Shooting', 'Playmaking', 'Rebounding', 'Steals', 'Blocks'] as const
const signed = (v: number) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}`
const one = (v: number) => v.toFixed(1), share = (v: number) => `${v.toFixed(0)}%`
const KEY: [string, (v: number, d: Detail) => string][] = [
  ['Points', one], ['Share of his team\'s shots', share], ['True shooting', v => `${one(v)}%`], ['Threes made', (v, d) => d.pct[1] === undefined ? one(v) : `${one(v)} at ${one(d.pct[1])}%`], ['Free throws', v => `${one(v)}%`],
  ['Assists', one], ['Turnovers per 100 plays', one], ['Rebounds', one], ['Steals', one], ['Blocks', one], ['Impact on offence', signed], ['Impact on defence', signed],
]
export interface Detail { season: string; minutes: number; pct: (number | undefined)[]; bars: number[]; keys: ([number, number] | undefined)[] }
const num = (x: string) => x === '' ? undefined : Number(x)
const ALL = new Map(ROWS.trim().split('\n').map((row): [string, Detail] => {
  const [name, season, minutes, pct, bars, keys] = row.split('|') as [string, string, string, string, string, string]
  return [plain(name), { season, minutes: Number(minutes), pct: pct.split(',').map(num), bars: bars.split(',').map(Number), keys: keys.split(',').map(k => k ? k.split(':').map(Number) as [number, number] : undefined) }]
}))
export const detailOf = (p: { name?: string }): Detail | undefined => p.name ? ALL.get(plain(p.name)) : undefined

const Bar = ({ v }: { v: number }) => <span class={'meter' + (v >= 85 ? ' high' : '')} aria-hidden="true"><span style={{ width: `${Math.max(1, Math.round(v / 10)) * 10}%` }} /></span>
export function Skills({ d }: { d: Detail }) {
  return <span class="skills" role="list">{SKILL.map((n, i) => <span key={n} role="listitem"><i>{n}</i><Bar v={d.bars[i]!} /><b>{d.bars[i]}</b></span>)}</span>
}
export function KeyNumbers({ d }: { d: Detail }) {
  return <ul class="keys">{KEY.map(([name, say], i) => { const k = d.keys[i]; return k && <li key={name}><span class="grow">{name}</span><b>{say(k[0], d)}</b><Bar v={k[1]} /><i>{k[1]}</i></li> })}</ul>
}
const NO_COUNT = ' Nobody counted steals and blocks then, so those two are our own estimate, and so is a part of his worth.'
export const barsNote = (p: PublicPlayer, d: Detail) => p.legend ? `His best three years in a row, ${p.legend}: ${d.minutes.toLocaleString('en-US')} minutes. A bar is his place from 0 to 99 among the ${POSITION_NAME[p.position!].toLowerCase()}s of his own time.${p.estimated ? NO_COUNT : ''}` : `Season ${d.season}, ${d.minutes} minutes. A bar is his place from 0 to 99 among all ${p.position ? `${POSITION_NAME[p.position].toLowerCase()}s` : 'players at his position'} in the league.`
/** Shooting percentages for the row of figures. */
export const percents = (d: Detail | undefined): [string, string][] => d ? (['Shots', 'Threes', 'Free throws'] as const).flatMap((k, i) => d.pct[i] === undefined ? [] : [[k, `${d.pct[i]!.toFixed(0)}%`] as [string, string]]) : []
