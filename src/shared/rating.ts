// How good a squad is: talent, minus what it costs when the five do not fit. Points per 100 possessions better than an average NBA team.
// Tested on 270 real team seasons (2018-19 to 2026-27), see data/README.md.
import { plain } from './names'
import { SKILLS } from './starter'
import { POSITIONS, type Position } from './types'

export interface Skills { impact: number; ast: number; off: number; shot: boolean; block: number }
type Who = { name?: string; position?: Position; value?: number; strength?: number }

/** What the numbers of a worth say about impact: the worth formula, the other way round. */
const fromWorth = (w: number) => (Math.max(0, w - 4) / 3.8) ** (1 / 1.19) - 2
/** A player nobody has numbers for passes the ball, shoots and blocks like others at his position. */
export const plainSkills = (pos: Position): Omit<Skills, 'impact'> => ({ ast: { PG: 25, SG: 15, SF: 14, PF: 13, C: 13 }[pos], off: 0, shot: pos === 'SG' || pos === 'SF', block: pos === 'C' ? 3 : 1.5 })
export function skillsOf(p: Who, slot: Position = 'SF'): Skills {
  const worth = p.strength ?? p.value ?? 4, known = p.name ? SKILLS.get(plain(p.name)) : undefined
  // The host may give a known player another worth: his impact moves with it.
  if (known) return { impact: known.impact + fromWorth(worth) - fromWorth(known.worth), ast: known.ast, off: known.off, shot: known.shot, block: known.block }
  return { impact: fromWorth(worth), ...plainSkills(p.position ?? slot) }
}
export type Mark = 'maker' | 'scorer' | 'shooter' | 'blocker'
export const MARK: Record<Mark, string> = { maker: 'Playmaker', scorer: 'Star scorer', shooter: 'Shooter', blocker: 'Shot blocker' }
export const STAR = 1.5, LOW = 65, HIGH = 95, BLOCK = 2
export function marksOf(p: Who): Mark[] {
  const s = p.name && SKILLS.get(plain(p.name))
  return s ? [s.ast >= 25 && 'maker', s.off >= STAR && 'scorer', s.shot && 'shooter', s.block >= 3 && 'blocker'].filter(x => x !== false) as Mark[] : []
}

export type Check = 'few' | 'many' | 'stars' | 'shot' | 'block'
export interface Fit { cost: number; bad: { check: Check; cost: number }[]; ast: number; stars: number; shooters: number; blockers: number }
/** Playmaking and star overlap cost at most three points together: auction teams are stranger than any real roster. */
const MOST = 3
export function fitOf(five: Omit<Skills, 'impact'>[]): Fit {
  const ast = five.reduce((n, s) => n + s.ast, 0), second = five.map(s => s.off).sort((a, b) => b - a)[1] ?? 0
  const few = .156 * Math.max(0, LOW - ast), many = .156 * Math.max(0, ast - HIGH), stars = 1.09 * Math.max(0, second - STAR)
  const cut = Math.min(1, MOST / Math.max(MOST, few + many + stars)), shooters = five.filter(s => s.shot).length, blockers = five.filter(s => s.block >= BLOCK).length
  const all: [Check, number][] = [['few', few * cut], ['many', many * cut], ['stars', stars * cut], ['shot', shooters ? 0 : .5], ['block', blockers ? 0 : .5]]
  return { cost: all.reduce((n, x) => n + x[1], 0), bad: all.filter(x => x[1] >= .05).map(([check, cost]) => ({ check, cost })), ast, stars: five.filter(s => s.off >= STAR).length, shooters, blockers }
}
/** The five as far as it stands. An open place counts as an ordinary player, so that it neither helps nor hurts. */
export const fitSoFar = (five: Partial<Record<Position, Who>>): Fit => fitOf(POSITIONS.map(pos => five[pos] ? skillsOf(five[pos]!, pos) : plainSkills(pos)))

export interface Rating { talent: number; fit: number; net: number; bad: Fit['bad'] }
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
/** `size` = places on the bench. An empty place is somebody from the G League, a game without a bench gets an ordinary one. */
export function rate(five: Partial<Record<Position, Who>>, subs: Who[], size: number): Rating {
  const a = POSITIONS.map(pos => five[pos] ? skillsOf(five[pos]!, pos).impact : -2)
  const b = size ? Array.from({ length: size }, (_, i) => subs[i] ? skillsOf(subs[i]!).impact : -2) : [-.5]
  const talent = 1.11 + 3.32 * mean(a) + 1.55 * mean(b), fit = fitSoFar(five)
  return { talent, fit: -fit.cost, net: talent - fit.cost, bad: fit.bad }
}
/** The season such a team would have. */
export const winsOf = (net: number) => Math.round(82 / (1 + Math.exp(-.128 * net)))
export const record = (net: number) => `${winsOf(net)}–${82 - winsOf(net)}`

/** The final score: 75 points for the best rating and ten less for every point behind it, 25 for all the votes one could get. */
export const RATING = 75, VOTES = 25, PER_POINT = 10
export const ratingPoints = (behind: number, full = RATING) => Math.max(0, full - PER_POINT * behind)
