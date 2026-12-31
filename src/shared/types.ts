// On the Clock: the shared contract. Money is whole, even millions of dollars. Times are server milliseconds.
export const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const
export type Position = typeof POSITIONS[number]
export const POSITION_NAME: Record<Position, string> = { PG: 'Point guard', SG: 'Shooting guard', SF: 'Small forward', PF: 'Power forward', C: 'Center' }
/** Places on the bench. They are filled in a second, quicker auction after the starting five. */
export const PLACES = ['BGU', 'BWI', 'BBI', 'BF1', 'BF2'] as const
export type Place = typeof PLACES[number]
export type Slot = Position | Place
export const SLOT_NAME: Record<Slot, string> = { ...POSITION_NAME, BGU: 'Bench guard', BWI: 'Bench wing', BBI: 'Bench big', BF1: 'Sixth man', BF2: 'Last seat' }
/** On a wheel or a small jersey there is no room for more. */
export const SLOT_SHORT: Record<Slot, string> = { PG: 'PG', SG: 'SG', SF: 'SF', PF: 'PF', C: 'C', BGU: 'Guard', BWI: 'Wing', BBI: 'Big', BF1: '6th', BF2: 'Last' }
export const isPlace = (s: Slot): s is Place => (PLACES as readonly string[]).includes(s)
/** These two take anybody. */
export const isFree = (s: Slot) => s === 'BF1' || s === 'BF2'
export const placesFor = (bench: Settings['bench']): readonly Place[] => bench === 5 ? PLACES : bench === 3 ? ['BGU', 'BWI', 'BBI'] : []
export type Mode = 'classic' | 'nailbiter'

/** One row of a player list, after import. */
export interface ListPlayer {
  name: string
  position: Position
  club: string
  colors: [string, string]     // shirt colour and trim, #rrggbb
  country?: string
  value: number                // what he is worth on the court, in millions a year
  salary?: number              // what his contract pays him this season. Only a club story uses it, the auction runs on worth.
  estimated?: true             // the list had no value, so it was worked out
  age: number
  award?: string               // free text, for example "MVP 2025, 2026; All-Star 2024"
  startingPrice?: number       // replaces the calculated opening price
  photo?: string               // https URL, or a small data:image URI
  number?: number              // jersey number
  legend?: string              // a retired great: the years he is rated by, "1987 to 1990". Never imported.
  form?: Form                  // this season against his own last three
  seasons?: Stats[]            // up to four, newest first
  gem?: Gem
  star?: boolean               // among the best at his position, by hand: true or false. Left out = worked out.
  top?: boolean                // the answer to that, worked out from the whole list, never imported
}
/** A talent whose best years are not in his price yet. Kept secret until he is sold. */
export interface Gem { potential?: number; overall?: number; note?: string }
/** hot and cold say how this season compares with the ones before. few = too few minutes to say, out = has not played. */
export const FORMS = ['hot', 'cold', 'steady', 'few', 'out'] as const
export type Form = typeof FORMS[number]
/** One season, per game. A missing number is unknown, 0 is a real zero. `impact` = box plus-minus. */
export interface Stats { season: string; games?: number; min?: number; pts?: number; reb?: number; ast?: number; stl?: number; blk?: number; impact?: number }
/** Facts about a team from the import. */
export interface ClubInfo { club: string; payroll?: number }

export const SCENARIOS = ['blank', 'rebuild', 'race', 'verdict', 'giant', 'dance', 'underdog', 'custom'] as const
export type ScenarioId = typeof SCENARIOS[number]
/** Who is in the pool of a blank auction. See themes.ts. */
export const THEME_IDS = ['mix', 'random', 'top', 'young', 'old', 'west', 'east', 'atlantic', 'central', 'southeast', 'northwest', 'pacific', 'southwest', 'contenders', 'lottery', 'big', 'small', 'own', 'legends', 'both'] as const
export type ThemeId = typeof THEME_IDS[number]
export const MAX_TEAMS = 30
export interface Settings {
  mode: Mode
  theme: ThemeId               // blank auction only
  teams: string[]              // the teams of the theme 'own'
  scenario: ScenarioId         // blank = empty teams; all others start with a real team
  budget: number               // even. Blank slate: the start money. With a team: on top of the room its payroll leaves, may be below zero
  resale: number               // how much of the money freed by a trade you may spend, percent
  maxSales: number             // how many players a manager may put up for sale himself
  minSales: number             // how many of his starting five must go, so that everybody needs the auction
  sellSec: number              // time to decide in each selling round
  perPosition: number          // auctioned players per position, 0 = managers minus one
  cards: 'off' | 'start' | 'both'   // club story: a management card at the start, one finance card in the early rounds, both = one more in the later rounds. Blank slate: both = one more money card halfway
  sameCards: boolean           // everybody gets the same cards
  balance: boolean             // a cheaper squad starts with more money
  judge: 'best' | 'improved'   // a team story: is the rating of the team counted, or how much better it became
  bench: 0 | 3 | 5             // places on the bench to bid for
  tax: boolean                 // big markets ask a tenth more
  showMoney: boolean           // everybody sees what the others have left
  lastFee: number              // price of every last option, even
  studySec: number             // 0 = off
  showLast: boolean            // show last options during study
  bidSec: number               // classic clock
  breakSec: number             // teams on the floor between rounds
  tap: 'instant' | 'hold'
  sealedFinal: boolean         // classic: two managers left = one secret bid each
  winner: 'playoffs' | 'score' // the champion on the court, or squad rating and vote
  deals: number                // how many trades a manager may make at midseason, 0 = no window
  host: 'computer' | 'owner'   // owner = the room owner hosts and does not bid
}
export const DEFAULT_SETTINGS: Settings = {
  mode: 'classic', theme: 'mix', teams: [], scenario: 'blank', resale: 100, minSales: 2, maxSales: 5, sellSec: 20, perPosition: 0, cards: 'off', sameCards: false, balance: false, judge: 'best', bench: 5, tax: false, showMoney: false,
  budget: 164, lastFee: 4, studySec: 300, showLast: false, bidSec: 30, breakSec: 10,
  tap: 'instant', sealedFinal: false, winner: 'playoffs', deals: 2, host: 'computer',
}

/** A player drawn into a game. */
export interface Player extends ListPlayer {
  id: string
  slot: Slot
  last: boolean                // never auctioned
  owner?: string               // came with this manager's club
  strength: number             // hidden until the end
  asking: number               // what the price is made from: a gem costs what he is today. Hidden.
  fair: number                 // estimate of a fair price, hidden until sold
  start: number                // starting price in this game type
  low?: number                 // team story: the lowest price he goes for
  midseason?: true             // came on the market in the trade window
  dear?: boolean               // the best on offer for his place and among the best at it: his team asks more
}
export type How = 'won' | 'floor' | 'last' | 'squad' | 'unsold' | 'trade'
export interface Sale { playerId: string; price: number; why: 'market' | 'board' | 'debt' | 'replaced' | 'trade' }
export interface Card {
  id: string; kind: 'board' | 'money'
  title: string; text: string; effect: string
  money: number                // what it did to the bank account
  bonus?: { on: 'star' | 'youth' | 'big' | 'veteran'; pay: number; paid: number }
}
export interface Signing { playerId: string; price: number; how: How }
export interface Manager {
  id: string; name: string; paddle: number; bot: boolean
  money: number
  team: Partial<Record<Position, Signing>>
  // Only when the game starts with clubs:
  club?: string
  startMoney: number
  startStrength: number        // the squad rating he came with
  fame?: number                // 0 to 1: how his club compares with the best eleven in the list. Decides who would join.
  bench: string[]              // came with the club, not in the five
  cover: Partial<Record<Position, string>>   // the one bench option for each position, drawn before the game. He does not see who it is.
  subs: Partial<Record<Place, Signing>>   // the bench places
  keep: boolean                // a squad player who is replaced goes to a free bench place instead of being sold
  sold: Sale[]
  plan: { sell: string[]; use: string[] }   // what he means to do in this selling round. Others do not see it.
  locked: string[]             // may not be sold
  minSales: number             // of the starting five, still to go
  maxSales: number             // he may still sell so many
  cards: Card[]
  head: number                 // rating points he starts the playoffs with, because his team is weaker
  deals: Deal[]                // what he did at midseason
}

// ---------- the season ----------
/** hot and cold are far from what he usually does, good and poor a little. */
export type SeasonForm = 'hot' | 'good' | 'steady' | 'poor' | 'cold'
/** A player's first 41 games. */
export interface Line { games: number; pts: number; reb: number; ast: number; rating: number; form: SeasonForm }
export interface Half { w: number; l: number }
export interface StarLine { id: string; pts: number; reb: number; ast: number }
/** Points of the two sides of the series, and the best player of each. */
export interface PlayGame { home: string; a: number; b: number; ot?: true; stars: [StarLine, StarLine] }
export interface Series { round: 'semi' | 'final'; a: string; b: string; games: PlayGame[] }
export interface Season {
  lines: Record<string, Line & { z?: number }>   // z = the exact form, in no view
  half: Record<string, Half> | null              // after 41 games
  table: Record<string, Half> | null             // after 82
  crowd: Record<string, number>                  // rating points from the vote
  series: Series[]                               // a view holds only the games that were played
  night: number                                  // how many nights of the playoffs are over
  mvp: StarLine | null                           // of the Finals, once they are over
  order: string[]                                // champion first, only at the end
}
/** paid is what it cost, got what the leaving player brought in. */
export interface Deal { with: string | null; in: string; out: string; paid: number; got: number }
export interface Offer { id: number; from: string; to: string; give: string; get: string; cash: number /* from pays it to the other; below zero he wants it */ }
/** Talks between a manager and the team of one player. */
export interface Talk { ask: number; tries: number; over?: true; agreed?: number }
export interface Window {
  lots: string[]
  asks: Record<string, number>                   // what each team wants at first
  floors: Record<string, number>                 // the least they take, in no view
  talks: Record<string, Record<string, Talk>>    // manager -> player. A view holds only the reader's own.
  offers: Offer[]                                // a view holds only those from or to the reader
  news: { from: string; with: string | null; in: string; out: string }[]
  next: number
  bots: { at: number; id: string }[]             // when the computers make a move, in no view
}

export interface Result {
  managerId: string | null; price: number; how: How         // null = nobody bought him
  bids?: number                                             // how many times somebody bid, open rounds only
  runnerUpId?: string; wonByMs?: number                     // Nail-Biter replay
  lasts?: { managerId: string; playerId: string; price: number }[]   // who had to take a last option after this round
  replaced?: { playerId: string; price: number; place?: Place }       // squad player who made room, `place` = he sits on the bench now
}
export interface Round {
  number: number; playerId: string; slot: Slot
  only?: string[]              // club story: the managers who picked him. Nobody else may bid.
  opensAt: number              // end of the 3-2-1 countdown
  endsAt: number               // classic: hammer. Nail-Biter: end of the three seconds at the floor
  startPrice: number; floor: number
  tickMs: number; tickAmount: number
  price: number; leaderId: string | null
  passed: string[]
  sealed: boolean
  sealedBids: Record<string, { amount: number; seq: number }>
  bids: { managerId: string; amount: number; at: number }[]
  firstAt?: number
  result?: Result
}
export type Phase = 'cards' | 'market' | 'study' | 'teams' | 'wheel' | 'bidding' | 'sold' | 'show' | 'half' | 'trade' | 'vote' | 'season' | 'playoffs' | 'done'
/** One selling round: every manager decides about his own player for this position, or about his spare players of this line. */
export interface SaleRound {
  slot: Slot                   // drawn when the round opens, so nobody can know what comes next
  past: Slot[]                 // the rounds before this one
  open: boolean                // false = decided, everybody sees `done`
  lots: string[]               // who is on offer for this place once the choices are shown; empty = nobody buys now
  call?: boolean               // the last call: no selling, only the players who are left
  picking: boolean             // everybody with the place open picks one of `lots` in secret, or lets it pass
  picks: Record<string, string | null>   // who picked whom. A view holds only the reader's own.
  want: Record<string, string[]>         // after the picks: player -> the managers who went for him. Two or more bid against each other.
  out: string[]                // managers who let this place pass: they wait for the last call
  gone: string[]               // lots that had their round
  since?: number               // when the choices were shown
  done: { managerId: string; kept: string[]; sold: { playerId: string; price: number }[]; use?: string }[]   // use = the bench player who steps in
}
/** by: what made the difference. rating = the best squad, votes = the votes lifted him over a better squad, money = level on everything. */
export interface Outcome {
  winnerId: string; votes: Record<string, number>; by: 'rating' | 'votes' | 'money' | 'court'
  rating: Record<string, { talent: number; fit: number; net: number; bad: { check: string; cost: number }[] }>
  points: Record<string, { rating: number; votes: number; total: number }>
  order: string[]              // best first
}

export interface GameState {
  settings: Settings
  stage: 'setup' | 'auction' | 'bench'
  shocked: boolean             // the halfway card has been dealt
  phase: Phase
  until: number | null         // when the phase ends by itself; null = someone must act
  pausedAt: number | null
  managers: Manager[]
  players: Player[]
  queue: string[]              // secret
  returned: string[]
  sale: SaleRound | null
  fresh: string[]              // the cards dealt just now
  cardsAt: number[]            // after so many positions a finance card comes. Nobody sees it.
  round: Round | null          // stays readable through sold and teams
  results: { playerId: string; result: Result }[]
  ready: string[]
  votes: Record<string, string>
  crowd: Record<string, string>   // votes of people who only watch
  outcome: Outcome | null
  bot: { at: number; id: string } | null   // secret
  taste: Record<string, number>            // secret: how much a computer likes a player
  season: Season | null
  window: Window | null
  reserve: Player[]            // who may come on the market at midseason. Secret.
  seq: number
  changes: number              // how often the owner changed the options
}
/** Somebody who could still come into the draw. `at` = place in the room's list. */
export interface OptionRow { at: number; name: string; club: string; colors: [string, string]; age: number; value: number }

export type Action =
  | { type: 'bid'; amount: number }        // classic, open or sealed
  | { type: 'pass' }                       // classic
  | { type: 'claim' }                      // Nail-Biter
  | { type: 'ready' }                      // cards, market, study, teams, show: skip the wait
  | { type: 'sell'; playerId: string; on: boolean }   // selling round of the bench
  | { type: 'pick'; playerId: string | null }   // club story: the option he goes for, null = none of them
  | { type: 'decide'; sell: boolean; use: boolean }   // selling round of the starting five; use = his bench option takes the open place, unseen
  | { type: 'keep'; on: boolean }          // where replaced squad players go
  | { type: 'sub'; place: Place; slot: Position }     // before the vote: a bench player for a starter
  | { type: 'vote'; managerId: string }
  | { type: 'haggle'; playerId: string; price: number }   // midseason: an offer to the team of a player
  | { type: 'land'; playerId: string; out: string }       // the agreed player comes, `out` goes
  | { type: 'offer'; to: string; give: string; get: string; cash: number }
  | { type: 'answer'; id: number; yes: boolean }          // also to take back your own
  | { type: 'skip' }                       // room owner: straight to the end of the season
  | { type: 'next' } | { type: 'pause' } | { type: 'resume' }   // room owner only

/** What a browser gets. Hidden players have no name: only id, slot and last. */
export type PublicPlayer = Partial<Omit<Player, 'id' | 'slot' | 'last'>> & { id: string; slot: Slot; last: boolean }
/** `money` is null when the budgets are hidden and this is somebody else. */
export type ViewManager = Omit<Manager, 'money'> & { money: number | null }
export interface GameView extends Omit<GameState, 'managers' | 'queue' | 'bot' | 'taste' | 'players' | 'crowd' | 'votes' | 'round' | 'cardsAt' | 'reserve'> {
  managers: ViewManager[]
  players: PublicPlayer[]
  round: (Omit<Round, 'sealedBids'> & { sealedIn: string[]; mySealed?: number }) | null
  limits: Record<string, number>           // highest price each manager may pay for the player in the round, 0 = may not. Missing = hidden.
  reserved: Record<string, number>         // money kept back for last options, whole team
  upcoming: number                         // players still to be auctioned
  total: number
  voted: string[]
  myVote: string | null
}

export interface Seat { id: string; name: string; paddle: number; bot: boolean; connected: boolean; club?: string; extra: number /* start money added by the host */ }
/** A club somebody can start with. */
export interface ClubView { name: string; colors: [string, string]; players: number; worth: number; missing: number /* places filled from the academy */; money: number /* start money with these settings */; stars: string[]; info?: ClubInfo }
/** Goes up with every change to the messages or the screens. A page that knows an older number reloads itself. */
export const PROTOCOL = 6
export interface RoomView {
  protocol?: number
  code: string; you: string | null; watcherId: string; owner: string
  status: 'lobby' | 'playing'
  seats: Seat[]; watchers: number
  settings: Settings
  list: { name: string; count: number; photos: number }
  group: { name: string; code: string | null } | null   // the friends who keep this game, the code only for who has a seat
  kept: boolean                            // the finished game is in the group's history
  clubs: ClubView[]                        // best squads first, only in the lobby
  money: number[]                          // start money per manager, in paddle order, only in the lobby
  heads: number[]                          // rating points a weaker team starts with, in paddle order, only in the lobby
  listProblems: string[]                   // why the list is too small for this many managers
  game: GameView | null
  serverNow: number
}
export const REACTIONS = ['👏', '😂', '😱', '🔥', '🤡', '💸'] as const
export const MAX_MANAGERS = 4
export const MAX_LIST = 1000

export type ClientMsg =
  | { t: 'join'; name: string; token: string }
  | { t: 'watch' } | { t: 'leave' }
  | { t: 'settings'; settings: Settings }
  | { t: 'club'; seat: string; club: string }        // your own seat, or any seat for the owner
  | { t: 'extra'; seat: string; money: number }      // owner
  | { t: 'group'; code: string | null }    // owner: the friends who keep the history of this room
  | { t: 'addBot' } | { t: 'kick'; seat: string }
  | { t: 'start' } | { t: 'again' }        // again = back to the lobby with the same people
  | { t: 'options'; slot: Slot }         // owner, before the first lot: who else could be on offer
  | { t: 'redraw'; slot: Slot | null }   // owner: one position again, or all
  | { t: 'swap'; playerId: string; to: number | null }   // owner: one option for another, null = at random
  | { t: 'edit'; playerId: string; player: ListPlayer }   // owner: other facts about a player on offer
  | { t: 'add'; slot: Slot; to: number | null; player?: ListPlayer }   // owner: one more option, from the list or new
  | { t: 'drop'; playerId: string }                       // owner: one option less, never fewer than the game needs
  | { t: 'act'; action: Action }
  | { t: 'react'; emoji: string }
export type ServerMsg =
  | { t: 'room'; room: RoomView }
  | { t: 'react'; from: string; emoji: string }
  | { t: 'options'; slot: Slot; players: OptionRow[] }
  | { t: 'error'; message: string }
  | { t: 'gone'; message: string }
