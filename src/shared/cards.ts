// Front office and money cards. They only ever touch your own team: no card blocks a rival or takes a bought player.
import { plain } from './clubs'
import type { Rng } from './draw'
import type { Card, Player, Settings } from './types'
import { offerFor, even } from './value'

type Who = 'u23' | 'o30' | 'top' | 'top2'
type Do =
  | { money: number }                       // share of the money scale
  | { set: number }                         // the account is now this share of the money scale
  | { sell: Who; pay: number }              // sold at once, at this share of the normal offer
  | { lock: true } | { cap: number }        // the best player may not be sold; at most this many sales
  | { on: NonNullable<Card['bonus']>['on']; pay: number }   // paid for every signing of this kind
interface Def { id: string; kind: 'board' | 'money'; club?: string; title: string; text: string; do: Do }

const m = (id: string, title: string, text: string, share: number, club?: string): Def => ({ id, kind: 'money', title, text, do: { money: share }, ...(club && { club }) })
const b = (id: string, title: string, text: string, d: Do, club?: string): Def => ({ id, kind: 'board', title, text, do: d, ...(club && { club }) })

export const CARDS: Def[] = [
  // money, for everybody
  m('tv', 'National TV money', 'Three networks and a shopping app now show every game twice.', .3),
  m('jersey', 'The jersey sells out', 'The alternate jersey is hideous. Teenagers are camping outside the store.', .2),
  m('abroad', 'Two games in Paris', 'Nine hours of jet lag, one very happy accountant.', .25),
  m('patch', 'New jersey patch', 'A company that sells phone cases. The money arrived, so nobody asked.', .35),
  m('minority', 'A new minority owner', 'He bought five percent of the team and all of the courtside seats.', .5),
  m('naming', 'The arena has a new name', 'It is now named after a mattress. The rent is paid.', .3),
  m('luxury', 'Luxury tax bill', 'It is not called luxury because it feels nice.', -.35),
  m('roof', 'The scoreboard fell down', 'Nobody was hurt. The insurance has questions.', -.2),
  m('buyout', 'Old contract, new payment', 'You are still paying a man who retired three years ago.', -.3),
  m('fine', 'League fine', 'Your coach said what everybody thinks about the referees. Into a microphone.', -.2),
  m('coach', 'Three head coaches', 'One of them works for you. You pay all three.', -.35),
  m('empty', 'Half-empty Tuesday', 'The mascot counted the crowd. Twice.', -.25),
  { id: 'wipe', kind: 'money', title: 'Second apron', text: 'The league reads your books line by line. Until it is done, a part of your money is locked away.', do: { set: 0 } },
  { id: 'red', kind: 'money', title: 'The capologist resigned', text: 'He left a note. The note says sorry.', do: { set: -.25 } },
  // money, for one team
  m('lal', 'Hollywood pays', 'Front row seats now cost as much as a house in the Valley.', .5, 'lakers'),
  m('nyk', 'The Garden is full', 'It is always full. This year they raised the price of the pretzel.', .45, 'knicks'),
  m('gsw', 'The tax bill of a dynasty', 'Four banners, one invoice. The invoice is longer.', -.45, 'warriors'),
  m('bos', 'The new owners look at the bill', 'They bought the team. They had not opened the envelope.', -.35, 'celtics'),
  m('lac', 'One more envelope', 'The lawyers found another tree.', -.4, 'clippers'),
  m('mil', 'Small town, big heart', 'The whole state bought a jersey. Some bought two.', .35, 'bucks'),
  m('sac', 'Light the beam', 'Purple light, sold by the minute.', .3, 'kings'),
  m('sas', 'French television calls', 'It calls every night, at three in the morning, with money.', .4, 'spurs'),
  m('hou', 'Rocket fuel', 'The owner sold a restaurant. He has forty more.', .35, 'rockets'),
  m('mem', 'Grit and rent', 'The pyramid next door is a fishing store and earns more than you.', -.2, 'grizzlies'),
  m('cha', 'Teal is back', 'The nineties called and bought eleven thousand caps.', .4, 'hornets'),
  // front office, for everybody
  b('star', 'The owner sold the poster boy', 'He took the biggest offer on the table while you were at practice.', { sell: 'top', pay: 1.2 }),
  b('youth', 'Youth movement', 'Everybody over thirty-one is gone by the morning. The van is already running.', { sell: 'o30', pay: 1 }),
  b('love', 'No-trade clause', 'You signed it yourself, two summers ago, after a very good dinner.', { lock: true }),
  b('calm', 'Trust the process', 'The owner read a book about patience.', { cap: 2 }),
  b('name', 'The owner wants a star', 'He pays for every signing worth $30m or more.', { on: 'star', pay: .2 }),
  b('kids', 'Play the kids', 'The owner pays for every signing aged 22 or younger.', { on: 'youth', pay: .15 }),
  b('size', 'Size wins in May', 'The owner pays for every power forward and center you sign.', { on: 'big', pay: .12 }),
  b('vets', 'Grown men wanted', 'The owner pays for every signing aged 32 or older.', { on: 'veteran', pay: .15 }),
  // front office, for one team
  b('laker', 'Banner or bust', 'Only stars hang from this ceiling. The owner pays for every signing worth $30m or more.', { on: 'star', pay: .35 }, 'lakers'),
  b('splash', 'Thirty stays', 'There is a statue outside already. He is not for trade.', { lock: true }, 'warriors'),
  b('beam', 'New front office, again', 'The fourth in five years. It traded your best player before it found the light switch.', { sell: 'top', pay: 1.3 }, 'kings'),
  b('pop', 'Pounding the rock', 'San Antonio waits for its own. The best player stays, whatever it costs.', { lock: true }, 'spurs'),
  b('clip', 'Old legs', 'The youngest man in the room is the trainer. Money for every signing aged 22 or younger.', { on: 'youth', pay: .25 }, 'clippers'),
  b('deer', 'Fear the big man', 'Milwaukee misses its giant. Money for every power forward and center.', { on: 'big', pay: .25 }, 'bucks'),
  b('green', 'Another banner, please', 'There is no room left on the ceiling. Money for every signing worth $30m or more.', { on: 'star', pay: .3 }, 'celtics'),
  b('hoorockets', 'The young ones need a grown-up', 'Money for every signing aged 32 or older.', { on: 'veteran', pay: .25 }, 'rockets'),
  b('griz', 'Second draft in a row', 'Memphis builds from the ground. Money for every signing aged 22 or younger.', { on: 'youth', pay: .25 }, 'grizzlies'),
  b('buzz', 'Hornets need a big', 'They have needed one since 1996. Money for every power forward and center.', { on: 'big', pay: .25 }, 'hornets'),
]

/** No money card gives or takes more than this: the football game's $100m, at this game's prices. */
export const MOST = 30
const says = (x: number) => `${x < 0 ? '−' : ''}$${Math.abs(x)}m`
export interface Target {
  club?: string; money: number; owned: Player[]; scale: number
  mustKeep: number             // blank slate and halfway: a card never takes the money for the last options
}
export interface Effect { card: Card; sell: { playerId: string; price: number }[]; lock: string[]; cap?: number }

function chosen(who: Who, owned: Player[]): Player[] {
  const real = owned.filter(p => p.value >= 3), dear = [...real].sort((x, y) => y.value - x.value)
  return who === 'u23' ? real.filter(p => p.age < 23) : who === 'o30' ? real.filter(p => p.age > 31) : dear.slice(0, who === 'top' ? 1 : 2)
}
/** What a card does to one manager, or null when it would do nothing. */
export function play(d: Def, t: Target, s: Settings): Effect | null {
  const card: Card = { id: d.id, kind: d.kind, title: d.title, text: d.text, effect: '', money: 0 }, out: Effect = { card, sell: [], lock: [] }
  const x = d.do, change = (to: number) => { card.money = Math.min(MOST, Math.max(-MOST, Math.max(to, t.mustKeep) - t.money)) }
  if ('money' in x) {
    change(t.money + even(x.money * t.scale))
    card.effect = card.money > 0 ? `You get ${says(card.money)}` : card.money < 0 ? `You lose ${says(-card.money)}` : 'You had nothing left to lose'
  } else if ('set' in x) {
    const to = even(x.set * t.scale)
    if (t.money <= to) return null
    change(to)
    card.effect = `Your budget is now ${says(t.money + card.money)}`
  } else if ('sell' in x) {
    const list = chosen(x.sell, t.owned)
    if (!list.length || list.length > 7) return null
    out.sell = list.map(p => ({ playerId: p.id, price: even(offerFor(p, s) * x.pay) }))
    card.money = out.sell.reduce((sum, y) => sum + y.price, 0)
    card.effect = `Traded for ${says(card.money)}: ${list.map(p => p.name).join(', ')}`
  } else if ('lock' in x) {
    const best = [...t.owned].sort((p, q) => q.strength - p.strength)[0]
    if (!best) return null
    out.lock = [best.id]
    card.effect = `${best.name} cannot be traded`
  } else if ('cap' in x) {
    if (!t.owned.length || s.maxSales <= x.cap || t.money < 0) return null
    out.cap = x.cap
    card.effect = `You may trade at most ${x.cap} players`
  } else {
    const pay = Math.max(2, even(x.pay * t.scale))
    card.bonus = { on: x.on, pay, paid: 0 }
    card.effect = `${says(pay)} for each one`
  }
  return out
}
/** Draws one card of a kind that does something to every target it is meant for. */
export function draw(kind: Def['kind'], targets: Target[], s: Settings, used: ReadonlySet<string>, rng: Rng): Effect[] {
  const club = plain(targets[0]!.club ?? ''), one = targets.every(t => plain(t.club ?? '') === club)
  const own = (d: Def) => d.club !== undefined && one && !!club && club.includes(d.club)
  const pool = CARDS.filter(d => d.kind === kind && !used.has(d.id) && (!d.club || own(d))).map(d => ({ d, at: rng() ** (1 / (own(d) ? 4 : /^(wipe|red|star)$/.test(d.id) ? .6 : 1)) })).sort((x, y) => y.at - x.at)
  for (const { d } of pool) {
    const all = targets.map(t => play(d, t, s))
    if (all.every(x => x !== null)) return all
  }
  return []
}
export function earns(on: NonNullable<Card['bonus']>['on'], p: Player): boolean {
  return on === 'star' ? p.value >= 30 : on === 'youth' ? p.age <= 22 : on === 'veteran' ? p.age >= 32 : p.position === 'PF' || p.position === 'C'
}
