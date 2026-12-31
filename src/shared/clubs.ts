// Teams and their rosters, taken from any player list by the team name.
import { listProblems } from './draw'
import { plain } from './names'
import { rate, skillsOf } from './rating'
import { STARTER } from './starter'
import { themed } from './themes'
import { isFree, isPlace, placesFor, POSITION_NAME, POSITIONS, type ClubInfo, type ClubView, type ListPlayer, type Place, type Player, type Position, type ScenarioId, type Settings, type Slot } from './types'
import { bigMarket, even, offerFor, promise, ranked, strength } from './value'

export { plain }
const MIN_SQUAD = 5
export const BENCH = 7
/** The second apron of 2026-27. What a payroll leaves under it is the money of a team story. */
export const APRON = 221.7

/** One step to either side: a shooting guard may run the point or play small forward, never center. */
export const fits = (p: { position?: string }, slot: Position) => { const at = POSITIONS.indexOf(p.position as Position); return at >= 0 && Math.abs(at - POSITIONS.indexOf(slot)) <= 1 }
const LINE: Record<Place, readonly string[]> = { BGU: ['PG', 'SG'], BWI: ['SG', 'SF'], BBI: ['PF', 'C'], BF1: POSITIONS, BF2: POSITIONS }
/** May this player sit on this bench place? */
export const suits = (p: { position?: string }, place: Place) => LINE[place].includes(p.position ?? '')
/** Who can be put on offer for a place in the team or on the bench. */
export const plays = (p: { position?: string }, slot: Slot) => isPlace(slot) ? suits(p, slot) : p.position === slot
/** What a player made for this place can be. */
export const positionsFor = (slot: Slot): Position[] => POSITIONS.filter(x => plays({ position: x }, slot))
/** Puts players on free bench places, in the order given: his own kind first, then the free seats. */
export function seat<T extends { position?: string }>(players: readonly T[], free: readonly Place[]): Partial<Record<Place, T>> {
  const out: Partial<Record<Place, T>> = {}
  for (const p of players) { const at = free.find(x => !out[x] && !isFree(x) && suits(p, x)) ?? free.find(x => !out[x] && suits(p, x)); if (at) out[at] = p }
  return out
}

export interface Squad { team: Partial<Record<Position, ListPlayer>>; bench: ListPlayer[] }
const orders = (xs: readonly Position[]): Position[][] => xs.length < 2 ? [[...xs]] : xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map(o => [x, ...o]))
const ORDERS = orders(POSITIONS)
/** The best five this roster can put on the floor, everybody at his position or one step beside it. */
export function squadOf(list: readonly ListPlayer[], club: string): Squad {
  const all = ranked(list).filter(p => p.club === club).sort((a, b) => strength(b) - strength(a))
  let team: Squad['team'] = {}, best = -1
  for (const order of ORDERS) {
    const five: Squad['team'] = {}, used = new Set<ListPlayer>()
    let sum = 0
    for (const slot of order) {
      const p = all.find(x => !used.has(x) && fits(x, slot))
      if (p) { five[slot] = p; used.add(p); sum += strength(p) + (p.position === slot ? .75 : 0) + 100 }
    }
    if (sum > best) { best = sum; team = five }
  }
  const starts = Object.values(team)
  return { team: Object.fromEntries(POSITIONS.flatMap(x => team[x] ? [[x, team[x]]] : [])), bench: all.filter(p => !starts.includes(p)).slice(0, BENCH) }
}
/** The money a payroll leaves. Without a known payroll, the salaries in the list with a few minimum contracts on top. */
export function roomOf(list: readonly ListPlayer[], club: string, infos: readonly ClubInfo[]): number {
  const known = infos.find(i => plain(i.club) === plain(club))?.payroll, his = list.filter(p => p.club === club)
  return even(APRON - (known ?? his.reduce((sum, p) => sum + (p.salary ?? p.value * .8), 0) + Math.max(0, 15 - his.length) * 3))
}

/** All teams with enough players to start with, best rosters first. */
export function clubsOf(list: readonly ListPlayer[], s: Settings, infos: readonly ClubInfo[] = []): ClubView[] {
  const count = new Map<string, number>()
  for (const p of list) count.set(p.club, (count.get(p.club) ?? 0) + 1)
  return [...count].filter(([, n]) => n >= MIN_SQUAD).map(([name, players]) => {
    const q = squadOf(list, name), team = Object.values(q.team)
    return {
      name, players, colors: team[0]!.colors, worth: [...team, ...q.bench].reduce((sum, p) => sum + p.value, 0), missing: POSITIONS.length - team.length, money: roomOf(list, name, infos) + s.budget,
      stars: [...team].sort((a, b) => strength(b) - strength(a)).slice(0, 3).map(p => p.name),
    }
  }).sort((a, b) => b.worth - a.worth)
}
/** How good the starters are who may stay: the others have to be traded. */
const power = (q: Squad, stay: number) => Object.values(q.team).map(promise).sort((a, b) => b - a).slice(0, stay).reduce((a, b) => a + b, 0)
/** Start money for every manager. With `balance`, a weaker five gets more. */
export function startMoney(who: { club?: string; extra?: number }[], list: readonly ListPlayer[], s: Settings, infos: readonly ClubInfo[]): number[] {
  if (s.scenario === 'blank') return who.map(w => s.budget + (w.extra ?? 0))
  const strong = who.map(w => s.balance && w.club ? power(squadOf(list, w.club), POSITIONS.length - Math.min(s.minSales, s.maxSales)) : 0), top = Math.max(...strong)
  return who.map((w, i) => s.budget + (w.extra ?? 0) + (w.club ? roomOf(list, w.club, infos) : 0) + (s.balance ? even(Math.min(80, (top - strong[i]!) * .25)) : 0))
}

/** What the formula misses for the teams of the two stories with head starts. Measured with the built-in list of December 2026: look at it again with a new list. */
const EDGE: Record<string, number> = { 'San Antonio Spurs': .4, 'Los Angeles Lakers': -.1, 'Denver Nuggets': -1, 'Oklahoma City Thunder': -.4, 'Houston Rockets': .4, 'Charlotte Hornets': .9, 'Utah Jazz': -.3, 'Brooklyn Nets': -.4, 'Memphis Grizzlies': -.3 }
/** How good the squads usually are after the auction, by what they start with. Fitted on 6,700 games by computers with all 30 teams. */
function usually(list: readonly ListPlayer[], club: string, size: number, money: number): number {
  const q = squadOf(list, club), five = Object.fromEntries(Object.entries(q.team).map(([s, p]) => [s, p!])), subs = Object.values(seat(q.bench, placesFor(size as Settings['bench'])))
  return .42 * Math.max(...Object.values(five).map(p => skillsOf({ ...p, strength: promise(p) }, p.position).impact)) + .25 * rate(five, subs, size).net + .011 * money + (list === STARTER ? EDGE[club] ?? 0 : 0)
}
const headMemo = new WeakMap<readonly ListPlayer[], Map<string, number>>()
/** The rating points a weaker team starts with, in half points, so that every team can win the title. Only when the teams are balanced. */
export function headStarts(who: { club?: string; extra?: number }[], list: readonly ListPlayer[], s: Settings, infos: readonly ClubInfo[]): number[] {
  if (s.scenario === 'blank' || !s.balance || (s.winner === 'score' && s.judge === 'improved')) return who.map(() => 0)
  const money = startMoney(who, list, s, infos), memo = headMemo.get(list) ?? new Map<string, number>()
  headMemo.set(list, memo)
  // What the host gives by hand is his wish, so it does not count here.
  const x = who.map((w, i) => { if (!w.club) return -Infinity; const cash = money[i]! - (w.extra ?? 0), key = `${w.club}|${s.bench}|${cash}`; if (!memo.has(key)) memo.set(key, usually(list, w.club, s.bench, cash)); return memo.get(key)! }), top = Math.max(...x)
  return x.map(v => v === -Infinity ? 0 : Math.round((top - v) * 2 * HEAD) / 2)
}
const HEAD = 1.15

/** Everybody who can be auctioned: nobody twice, and nobody who already belongs to one of the teams in play. */
export function marketOf(list: readonly ListPlayer[], clubs: readonly string[]): ListPlayer[] {
  const taken = new Set(list.filter(p => clubs.includes(p.club)).map(p => plain(p.name)))
  return list.filter(p => { const k = plain(p.name); if (clubs.includes(p.club) || taken.has(k)) return false; taken.add(k); return true })
}
export const goodsFor = (s: Settings, managers: number) => s.scenario === 'blank' ? managers - 1 : Math.max(s.perPosition, managers + 1)
/** A club story draws many more, when the list has them: who is offered depends on the clubs that ask. */
export function poolFor(market: readonly ListPlayer[], s: Settings, managers: number): number {
  let n = Math.max(goodsFor(s, managers), managers * 4 + 4)
  while (n > goodsFor(s, managers) && listProblems(market, n).length) n--
  return n
}
/** How attractive a team is, 0 to 1: its best five against the best five of any team in the list. Big markets have it easier. */
export function fameOf(list: readonly ListPlayer[], club: string): number {
  const five = (c: string) => Object.values(squadOf(list, c).team).reduce((sum, p) => sum + strength(p), 0)
  const best = Math.max(1, ...clubsIn(list).map(five))
  return Math.min(1, five(club) / best + (bigMarket(club) ? .15 : 0))
}
const clubsIn = (list: readonly ListPlayer[]) => { const n = new Map<string, number>(); for (const p of list) n.set(p.club, (n.get(p.club) ?? 0) + 1); return [...n].filter(([, x]) => x >= MIN_SQUAD).map(([c]) => c) }

/** Why this room cannot start yet. */
export function gameProblems(list: readonly ListPlayer[], who: { name: string; club?: string }[], s: Settings): string[] {
  const n = Math.max(2, who.length)
  if (s.scenario === 'blank') {
    if (s.theme === 'own' && !s.teams.length) return ['Pick the teams first']
    return listProblems(themed(marketOf(ranked(list), []), s), n)
  }
  const without = who.filter(w => !w.club || list.filter(p => p.club === w.club).length < MIN_SQUAD)
  if (without.length) return [`${without.map(w => w.name).join(', ')}: choose a team`]
  return listProblems(marketOf(list, who.map(w => w.club!)), goodsFor(s, n))
}

/** The roster as game players. `owner` makes the ids unique: two managers may start with the same team. */
export function makeSquad(list: readonly ListPlayer[], club: string, owner: string): { players: Player[]; team: Partial<Record<Position, string>>; bench: string[] } {
  const q = squadOf(list, club), players: Player[] = [], team: Partial<Record<Position, string>> = {}
  const add = (p: ListPlayer, slot: Position) => { const id = `${owner}-${players.length + 1}`; players.push({ ...p, id, slot, last: false, owner, strength: promise(p), asking: 0, fair: 0, start: 0 }); return id }
  const some = Object.values(q.team)[0]
  for (const slot of POSITIONS) {
    const p = q.team[slot] ?? { name: `Two-way ${POSITION_NAME[slot].toLowerCase()}`, position: slot, club, colors: some?.colors ?? ['#8a8f98', '#ffffff'], value: 2, salary: 2, age: 22 }
    team[slot] = add(p, slot)
  }
  return { players, team, bench: q.bench.map(p => add(p, p.position)) }
}

// ---------- scenarios ----------
export interface Scenario {
  id: ScenarioId; title: string; story: string
  set: Partial<Settings>
  same: boolean                // everybody starts with the same team
  clubs: string[]              // suggestions, in order
}
const START: Partial<Settings> = { budget: 0, resale: 100, minSales: 2, maxSales: 5, sellSec: 20, perPosition: 0, cards: 'both', sameCards: false, balance: false, judge: 'best', studySec: 60 }
export const SCENARIO: Record<ScenarioId, Scenario> = {
  blank: { id: 'blank', title: 'Expansion night', story: 'A new team, an empty locker room and $164m under the cap. Five starters and a bench to fill.', same: false, clubs: [], set: { ...START, budget: 164, cards: 'off', studySec: 300 } },
  rebuild: { id: 'rebuild', title: 'The rebuild', story: 'Four wins, twenty-five losses. Everybody takes over the Kings. Trade who you do not trust, then prove you rebuild them best.', same: true, clubs: ['Sacramento Kings', 'Washington Wizards', 'Utah Jazz'], set: { ...START, budget: 20, minSales: 3, maxSales: 7 } },
  race: { id: 'race', title: 'Title race', story: 'Every manager takes a contender. One ring. The weaker roster gets a head start.', same: false, clubs: ['San Antonio Spurs', 'Los Angeles Lakers', 'Boston Celtics', 'Houston Rockets', 'Oklahoma City Thunder', 'Denver Nuggets'], set: { ...START, balance: true, minSales: 2, maxSales: 6 } },
  verdict: { id: 'verdict', title: 'The verdict', story: 'The league looked into the Clippers and found a tree with money on it. Five first-round picks gone, thirty million fined. Trade, survive, rebuild.', same: true, clubs: ['Los Angeles Clippers'], set: { ...START, budget: -30, minSales: 3, maxSales: 8, cards: 'start' } },
  giant: { id: 'giant', title: 'Fallen giant', story: 'The champions of 2021 have five wins and no superstar. Bring Milwaukee back.', same: true, clubs: ['Milwaukee Bucks', 'New Orleans Pelicans'], set: { ...START, minSales: 2, maxSales: 6 } },
  dance: { id: 'dance', title: 'Last dance', story: 'Curry is thirty-eight and there are two million left to spend. One more run, or the first day after it.', same: true, clubs: ['Golden State Warriors'], set: { ...START, minSales: 1, maxSales: 6 } },
  underdog: { id: 'underdog', title: 'Underdogs', story: 'Small towns, short payrolls, nobody on national television. The weaker roster gets a head start.', same: false, clubs: ['Memphis Grizzlies', 'Charlotte Hornets', 'Utah Jazz', 'Brooklyn Nets'], set: { ...START, balance: true } },
  custom: { id: 'custom', title: 'Your own story', story: 'Pick any teams and set every number yourself.', same: false, clubs: [], set: { budget: 0 } },
}
export const clubKey = plain
/** The teams a scenario gives to its managers, as far as the list has them. */
export function clubsFor(id: ScenarioId, clubs: readonly ClubView[], managers: number): (string | undefined)[] {
  const sc = SCENARIO[id]
  const wanted = sc.clubs.map(c => clubs.find(x => plain(x.name) === plain(c) || plain(x.name).split(' ').includes(plain(c)))?.name).filter(x => x !== undefined)
  const all = [...new Set([...wanted, ...clubs.map(c => c.name)])]
  return Array.from({ length: managers }, (_, i) => sc.same ? all[0] : all[i])
}
