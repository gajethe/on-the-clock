// The season after the auction: 82 games, then best-of-seven series. Pure: randomness is passed in, everything is drawn once.
import type { Rng } from './draw'
import { skillsOf, winsOf } from './rating'
import { POSITIONS, type Half, type Line, type Manager, type Player, type PlayGame, type SeasonForm, type Series, type Signing } from './types'

/** How much of real NBA luck is left. A single real game swings by about 12.5 points. Half of it: the best squad is the favourite, and can still lose. */
export const LUCK = .5
const SWING = 12.5 * LUCK, HOME = 2.5 * LUCK
export const GAMES = 82, HALF = 41
/** All the votes together lift a squad by so many rating points. */
export const CROWD = 2.5
/** What a player's form does to his impact, and how much of it is left in the second half. */
const FORM = .6, CARRY = 1 / 3
const HOSTS = [1, 1, 0, 0, 1, 0, 1]

export const gauss = (rng: Rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng())
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const round1 = (x: number) => Math.round(x * 10) / 10

export const formOf = (z: number): SeasonForm => z > 1.15 ? 'hot' : z > .45 ? 'good' : z < -1.15 ? 'cold' : z < -.45 ? 'poor' : 'steady'

/** What he does on a usual night: the newest season with enough games, or a guess from his worth. */
export function usual(p: Pick<Player, 'seasons' | 'value' | 'position'>): { pts: number; reb: number; ast: number; min: number; games: number } {
  const s = p.seasons?.find(x => (x.games ?? 0) >= 15 && x.pts !== undefined) ?? p.seasons?.find(x => x.pts !== undefined), v = Math.min(60, p.value)
  const big = p.position === 'C' || p.position === 'PF'
  return { pts: s?.pts ?? 5 + v * .38, reb: s?.reb ?? (big ? 5 + v * .09 : 3 + v * .04), ast: s?.ast ?? (p.position === 'PG' ? 3.5 + v * .08 : 1.5 + v * .05), min: s?.min ?? 18 + v * .3, games: s?.games ?? 60 }
}
/** His first half: the numbers, a rating from 0 to 100 and how that compares with what he usually does. `z` stays secret. */
export function lineOf(p: Player, rng: Rng): Line & { z: number } {
  const z = clamp(gauss(rng), -2.4, 2.4), u = usual(p), k = 1 + .11 * z, wob = () => 1 + .04 * gauss(rng)
  const impact = skillsOf(p, p.position).impact
  return {
    z, form: formOf(z), games: Math.round(clamp(HALF - Math.abs(gauss(rng)) * 4, 24, HALF)), pts: round1(u.pts * k * wob()), reb: round1(u.reb * (1 + .06 * z) * wob()), ast: round1(u.ast * (1 + .06 * z) * wob()),
    rating: Math.round(clamp(58 + 4.3 * impact + 5.5 * z, 20, 99)),
  }
}
type Zs = Record<string, { z: number }>
/** What form adds to a squad, in rating points. */
export function formOfSquad(m: Pick<Manager, 'team' | 'subs'>, lines: Zs, late = false): number {
  const z = (x: Signing | undefined) => x ? lines[x.playerId]?.z ?? 0 : 0, subs = Object.values(m.subs)
  const five = POSITIONS.reduce((n, s) => n + z(m.team[s]), 0) / 5, bench = subs.length ? subs.reduce((n, s) => n + z(s), 0) / subs.length : 0
  return FORM * (late ? CARRY : 1) * (3.32 * five + 1.55 * bench)
}
/** Wins in so many games against the usual NBA opponents. */
export function winsIn(games: number, net: number, rng: Rng): number {
  const p = winsOf(net) / GAMES
  return Math.round(clamp(games * p + LUCK * Math.sqrt(games * p * (1 - p)) * gauss(rng), 0, games))
}
/** A typical NBA season, best record first: what a record would have meant. */
const LEAGUE = [64, 60, 57, 54, 52, 51, 50, 49, 48, 47, 46, 45, 44, 43, 42, 41, 40, 39, 37, 36, 34, 32, 30, 28, 26, 24, 22, 20, 18, 16]
export const placeOf = (wins: number) => Math.min(30, 1 + LEAGUE.filter(w => w > wins).length)

/** One night of one player. */
function night(p: Player, z: number, rng: Rng): { id: string; pts: number; reb: number; ast: number } {
  const u = usual(p), hot = (1 + .11 * z * CARRY) * Math.max(.35, 1 + .3 * gauss(rng)), other = () => Math.max(.2, 1 + .32 * gauss(rng))
  return { id: p.id, pts: Math.round(u.pts * 1.04 * hot), reb: Math.round(u.reb * other()), ast: Math.round(u.ast * other()) }
}
const worthOf = (x: { pts: number; reb: number; ast: number }) => x.pts + 1.2 * x.reb + 1.5 * x.ast

export interface Side { id: string; net: number; five: Player[] }
/** Best of seven. `a` has home court. */
export function playSeries(round: Series['round'], a: Side, b: Side, lines: Zs, rng: Rng): Series & { mvp?: PlayGame['stars'][0] } {
  const games: PlayGame[] = [], won = { a: 0, b: 0 }, sums = new Map<string, { id: string; pts: number; reb: number; ast: number }>()
  while (won.a < 4 && won.b < 4) {
    const home = HOSTS[games.length] === 1, margin = a.net - b.net + (home ? HOME : -HOME) + SWING * gauss(rng), over = Math.abs(margin) < .6
    // On the board a win is a win by one at least, and the spread looks like the NBA's.
    const by = Math.max(1, Math.round(Math.abs(margin) / LUCK * .8)), low = Math.round(clamp(106 + 7 * gauss(rng), 88, 128)) + (over ? 9 : 0), up = margin > 0
    const stats = [a, b].map(t => t.five.map(p => night(p, lines[p.id]?.z ?? 0, rng))) as [PlayGame['stars'][0][], PlayGame['stars'][0][]]
    for (const x of stats.flat()) { const s = sums.get(x.id) ?? { id: x.id, pts: 0, reb: 0, ast: 0 }; sums.set(x.id, { id: x.id, pts: s.pts + x.pts, reb: s.reb + x.reb, ast: s.ast + x.ast }) }
    if (up) won.a++; else won.b++
    games.push({ home: home ? a.id : b.id, a: low + (up ? by : 0), b: low + (up ? 0 : by), ...(over && { ot: true as const }), stars: stats.map(xs => [...xs].sort((x, y) => worthOf(y) - worthOf(x))[0]!) as PlayGame['stars'] })
  }
  const best = (won.a === 4 ? a : b).five.map(p => sums.get(p.id)!).sort((x, y) => worthOf(y) - worthOf(x))[0], n = games.length
  return { round, a: a.id, b: b.id, games, ...(round === 'final' && best && { mvp: { id: best.id, pts: round1(best.pts / n), reb: round1(best.reb / n), ast: round1(best.ast / n) } }) }
}
export const scoreOf = (s: Pick<Series, 'games'>): [number, number] => [s.games.filter(x => x.a > x.b).length, s.games.filter(x => x.b > x.a).length]
export const isOver = (s: Pick<Series, 'games'>) => scoreOf(s).includes(4)
export const winnerOf = (s: Series) => scoreOf(s)[0] === 4 ? s.a : s.b

/** Four: 1 against 4 and 2 against 3. Three: the best record waits. Two: straight to the Finals. `seeds` comes best record first. */
export function playoffs(seeds: Side[], lines: Zs, rng: Rng): { series: Series[]; mvp: PlayGame['stars'][0] | null; order: string[] } {
  const at = (i: number) => seeds[i]!, semis = seeds.length === 4 ? [[at(0), at(3)], [at(1), at(2)]] : seeds.length === 3 ? [[at(1), at(2)]] : []
  const first = semis.map(([a, b]) => playSeries('semi', a!, b!, lines, rng)), won = first.map(winnerOf)
  const last = seeds.filter(s => seeds.length === 2 || won.includes(s.id) || (seeds.length === 3 && s === at(0)))
  const { mvp, ...final } = playSeries('final', last[0]!, last[1]!, lines, rng), champion = winnerOf(final)
  const rest = seeds.filter(s => !last.includes(s)).map(s => s.id)
  return { series: [...first, final], mvp: mvp ?? null, order: [champion, last.find(s => s.id !== champion)!.id, ...rest] }
}
/** How many nights the playoffs take on the screen: the first round is played at the same time. */
export const nightsOf = (series: Series[]) => ({ semis: Math.max(0, ...series.filter(s => s.round === 'semi').map(s => s.games.length)), final: series.at(-1)?.games.length ?? 0 })
/** What may be seen after so many nights. The Finals stay secret until both semifinals are over. */
export function seenAt(series: Series[], night: number): Series[] {
  const { semis } = nightsOf(series)
  return series.filter(s => s.round === 'semi' || night >= semis).map(s => ({ ...s, games: s.games.slice(0, Math.max(0, s.round === 'semi' ? night : night - semis)) }))
}
export const addHalves = (a: Half, b: Half): Half => ({ w: a.w + b.w, l: a.l + b.l })

/** One line about a game, for the screen. Names come from the caller. */
export function story(s: Pick<Series, 'a' | 'b' | 'round'>, x: PlayGame, after: [number, number], team: (id: string) => string, player: (id: string) => string): string {
  const up = x.a > x.b, win = team(up ? s.a : s.b), star = x.stars[up ? 0 : 1], other = x.stars[up ? 1 : 0], by = Math.abs(x.a - x.b), road = x.home !== (up ? s.a : s.b)
  const [mine, theirs] = up ? after : [after[1], after[0]]
  if (mine === 4 && theirs === 3) return `Game seven. ${player(star.id)} scores ${star.pts} and it is over.`
  if (mine === 4 && theirs === 0) return `A sweep. ${player(star.id)} finishes with ${star.pts}.`
  if (x.ot) return `Overtime. ${player(star.id)} ends the night with ${star.pts}.`
  if (by <= 3) return `Down to the last shot. ${player(star.id)} has ${star.pts}.`
  if (star.pts >= 40) return `${player(star.id)} scores ${star.pts}. Nobody could stop it.`
  if (other.pts >= 38) return `${other.pts} from ${player(other.id)} are not enough.`
  if (by >= 22) return `Over before the fourth quarter. ${player(star.id)} sits down with ${star.pts}.`
  if (star.ast >= 10 && star.reb >= 10) return `${star.pts} points, ${star.reb} rebounds, ${star.ast} assists: a triple-double for ${player(star.id)}.`
  if (road) return `A road win for ${win}. ${player(star.id)} leads with ${star.pts}.`
  if (star.reb >= 13) return `${player(star.id)} with ${star.pts} points and ${star.reb} rebounds.`
  return `${player(star.id)} leads with ${star.pts} points and ${star.ast} assists.`
}
