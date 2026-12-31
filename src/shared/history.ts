// What a group of friends keeps of its games, and what can be read from it. Pure.
import { SCENARIO } from './clubs'
import { winsOf } from './rating'
import { scoreOf, winnerOf } from './season'
import { THEMES } from './themes'
import { PLACES, POSITIONS, type GameState } from './types'

export const MAX_GAMES = 300
export const GROUP_CODE = /^[A-HJKMNP-Z2-9]{8}$/

export interface PastPlayer { name: string; slot: string; price: number; worth: number; how: string }
export interface PastTeam {
  name: string; bot?: true; club?: string; paddle: number
  net: number; w: number               // squad rating, wins of 82
  finals?: true                        // was in the Finals
  finish: string
  team: PastPlayer[]
}
export interface PastSale { name: string; by: string; bot?: true; price: number; worth: number; bids: number }
export interface PastGame {
  id: string; at: number
  story: string; mode: 'classic' | 'nailbiter'
  final?: string                       // 4–2
  mvp?: string
  teams: PastTeam[]                    // best first
  sales: PastSale[]                    // everything that was won in the auction
}
export interface GroupView { code: string; name: string; since: number; games: PastGame[] /* newest first */ }

/** A finished game as the group keeps it: names, prices and results, nothing else. Null = not over, or only computers. */
export function pastGame(g: GameState, id: string, at: number): PastGame | null {
  const o = g.outcome
  if (g.phase !== 'done' || !o || g.managers.every(m => m.bot)) return null
  const p = (id: string) => g.players.find(x => x.id === id)!, m = (id: string) => g.managers.find(x => x.id === id)!
  const series = g.season?.series ?? [], final = series.find(s => s.round === 'final')
  const finish = (id: string, i: number) => {
    if (!g.season) return i ? `Place ${i + 1} of ${g.managers.length}` : 'Winner'
    if (!i) return 'Champion'
    const lost = series.find(s => (s.a === id || s.b === id) && winnerOf(s) !== id)
    if (!lost) return `Place ${i + 1}`
    const [a, b] = scoreOf(lost)
    return `Lost the ${lost.round === 'final' ? 'Finals' : 'semifinal'} ${Math.max(a, b)}–${Math.min(a, b)}`
  }
  const { settings: s } = g, score = final && scoreOf(final)
  return {
    id, at, mode: s.mode,
    story: s.scenario === 'blank' ? s.theme === 'mix' ? SCENARIO.blank.title : THEMES[s.theme].title : SCENARIO[s.scenario].title,
    ...(score && { final: `${Math.max(...score)}–${Math.min(...score)}` }),
    ...(g.season?.mvp && { mvp: p(g.season.mvp.id).name }),
    teams: o.order.map((id, i) => {
      const x = m(id), net = o.rating[id]!.net
      return {
        name: x.name, paddle: x.paddle, ...(x.bot && { bot: true as const }), ...(x.club && { club: x.club }),
        net: Math.round(net * 10) / 10, w: g.season?.table?.[id]?.w ?? winsOf(net), finish: finish(id, i),
        ...(final && (final.a === id || final.b === id) && { finals: true as const }),
        team: [...POSITIONS, ...PLACES].flatMap(slot => {
          const y = { ...x.team, ...x.subs }[slot]
          return y ? [{ name: p(y.playerId).name, slot, price: y.price, worth: p(y.playerId).value, how: y.how }] : []
        }),
      }
    }),
    sales: g.results.filter(r => r.result.how === 'won' && r.result.managerId).map(r => {
      const by = m(r.result.managerId!), x = p(r.playerId)
      return { name: x.name, by: by.name, ...(by.bot && { bot: true as const }), price: r.result.price, worth: x.fair ?? x.value, bids: r.result.bids ?? 0 }
    }),
  }
}

export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
export interface Friend { name: string; games: number; titles: number; finals: number; wins: number; net: number }
/** One line per person, most titles first. Computers are left out. */
export function friendsOf(games: readonly PastGame[]): Friend[] {
  const all = new Map<string, Friend>()
  for (const g of games) for (const [i, t] of g.teams.entries()) {
    if (t.bot) continue
    const key = t.name.trim().toLowerCase(), f = all.get(key) ?? { name: t.name, games: 0, titles: 0, finals: 0, wins: 0, net: 0 }
    f.games++; f.wins += t.w; f.net += t.net
    if (!i) f.titles++
    if (t.finals) f.finals++
    all.set(key, f)
  }
  return [...all.values()].map(f => ({ ...f, wins: Math.round(f.wins / f.games), net: f.net / f.games }))
    .sort((a, b) => b.titles - a.titles || b.finals - a.finals || b.titles / b.games - a.titles / a.games || b.wins - a.wins)
}
export interface Moment { game: PastGame; sale: PastSale }
export function recordsOf(games: readonly PastGame[]) {
  const sales: Moment[] = games.flatMap(game => game.sales.filter(s => !s.bot).map(sale => ({ game, sale })))
  const top = (score: (x: PastSale) => number, least = 1) => sales.filter(x => score(x.sale) >= least).sort((a, b) => score(b.sale) - score(a.sale) || a.game.at - b.game.at)[0]
  const squad = games.flatMap(game => game.teams.filter(t => !t.bot).map(team => ({ game, team }))).sort((a, b) => b.team.net - a.team.net)[0]
  return { bargain: top(s => s.worth - s.price), overpay: top(s => s.price - s.worth), dearest: top(s => s.price), war: top(s => s.bids, 3), squad }
}
/** Every game under one name instead of two. */
export function mergeNames(games: readonly PastGame[], from: string, to: string): PastGame[] {
  const name = (x: { name: string }) => same(x.name, from) ? to : x.name
  return games.map(g => ({ ...g, teams: g.teams.map(t => t.bot ? t : { ...t, name: name(t) }), sales: g.sales.map(s => s.bot ? s : { ...s, by: same(s.by, from) ? to : s.by }) }))
}
/** Two people who played in the same game cannot be one. */
export const together = (games: readonly PastGame[], a: string, b: string) => games.some(g => [a, b].every(n => g.teams.some(t => !t.bot && same(t.name, n))))
export const winsText = (w: number) => `${w}–${82 - w}`
