import { createContext } from 'preact'
import { useContext, useState } from 'preact/hooks'
import { isPlace, type Form, type PublicPlayer, type SeasonForm, type Slot, type Stats } from '../shared/types'
import { marksLine } from './fit'
import { detailOf, percents, Skills } from './stats'
import { money, slotWord } from './lib'

/** Opens the details of a player, from any jersey, row or card. */
export const OpenPlayer = createContext<(id: string) => void>(() => {})

const MAGNET = ['#4A82BD', '#D3A23C', '#4F936C', '#DCD8CE']
const hex = (c: unknown, f: string) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c) ? c : f
const lum = (c: string) => {
  const [r, g, b] = [1, 3, 5].map(i => { const v = parseInt(c.slice(i, i + 2), 16) / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 })
  return .2126 * r! + .7152 * g! + .0722 * b!
}
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05)

const COTTON = '#EDEAE2', INK = '#17181A'
/** Pure white glares in a dark room. */
const soft = (c: string) => lum(c) > .82 ? COTTON : c
/** The wall behind a jersey on his card: his team's own colour, with the lights down. */
const panel = ([a, b]: [string, string]) => {
  const f = soft(hex(a, '#888888')), t = soft(hex(b, '#FFFFFF')), own = f !== COTTON && lum(f) >= .02 ? f : t
  return own === COTTON || lum(own) < .02 ? '#6B6E73' : `color-mix(in srgb, ${own} 42%, #17181A)`
}

type Cut = 'plain' | 'sides' | 'pins' | 'chest' | 'yoke' | 'sash'
const KNOWN: [RegExp, Cut][] = [
  [/hornets|magic|rockets/i, 'pins'], [/celtics|bulls|nets|knicks/i, 'plain'], [/lakers|suns|hawks|bucks|thunder|clippers/i, 'sides'],
  [/heat|spurs|cavaliers|wizards/i, 'chest'], [/warriors|nuggets|jazz|kings/i, 'yoke'], [/blazers/i, 'sash'],
]
const CUTS: Cut[] = ['sides', 'plain', 'yoke', 'chest', 'pins', 'sash']
export function cutOf(club = ''): Cut {
  const known = KNOWN.find(([re]) => re.test(club))
  if (known) return known[1]
  let h = 0
  for (const c of club) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return club ? CUTS[h % CUTS.length]! : 'plain'
}

// A sleeveless game jersey: narrow straps, deep armholes, a scooped neck.
const BODY = 'M26 5L38 4Q41 25 50 25Q59 25 62 4L74 5Q73 30 86 42L85 94Q50 99 15 94L14 42Q27 30 26 5Z'
const PATTERN: Record<Cut, string> = {
  plain: '',
  sides: 'M14 42Q19 38 22 31Q27 60 24 95L15 94ZM86 42Q81 38 78 31Q73 60 76 95L85 94Z',
  pins: 'M29 34H30.500V96H29ZM39.500 25H41V97H39.500ZM49.300 26H50.800V97H49.300ZM59 25H60.500V97H59ZM69.500 34H71V96H69.500Z',
  chest: 'M14.200 48H85.800V54H14.200ZM14.400 58H85.600V60.500H14.400Z',
  yoke: 'M26 5L38 4Q41 25 50 25Q59 25 62 4L74 5Q73 24 79 34Q50 44 21 34Q27 24 26 5Z',
  sash: 'M24 28L33 22L85.500 74V90Z',
}
const FOLDS = 'M85.800 52L85 94Q79 95 73 96Q80 76 77 60ZM14.200 52L15 94Q20 95 25 95.600Q18 78 21 62Z'

/**
 * A jersey. Without colours it is the outline of an open position or of a hidden player.
 * With a number, the position sits small above it.
 */
export function Shirt({ colors, label, club, number, size }: { colors?: [string, string]; label: string; club?: string; number?: number; size?: number }) {
  const fill = colors && soft(hex(colors[0], '#888888')), trim = colors && soft(hex(colors[1], '#FFFFFF'))
  const ink = !fill ? 'currentColor' : contrast(fill, trim!) >= 3.500 ? trim! : contrast(fill, COTTON) > contrast(fill, INK) ? COTTON : INK
  const cut = cutOf(club), long = label.length > 2
  const halo = fill ? { stroke: cut === 'plain' || cut === 'sides' ? 'none' : fill, 'stroke-width': 7, 'paint-order': 'stroke', 'stroke-linejoin': 'round' as const } : {}
  return (
    <svg class="shirt" viewBox="0 0 100 100" aria-hidden="true" style={size ? { width: size, height: size } : undefined}>
      {fill ? <>
        <path d={BODY} fill={fill} />
        {PATTERN[cut] && <path d={PATTERN[cut]} fill={trim} fill-opacity={cut === 'pins' ? .55 : 1} />}
        <path d={FOLDS} fill="#000" opacity=".14" />
        <path d="M38 4Q41 25 50 25Q59 25 62 4M26 5Q27 30 14 42M74 5Q73 30 86 42" fill="none" stroke={trim} stroke-width="3.500" />
        <path d={BODY} fill="none" stroke="#0E1013" stroke-opacity=".55" stroke-width="1.400" stroke-linejoin="round" />
      </> : <path d={BODY} fill="currentColor" fill-opacity=".08" stroke="currentColor" stroke-opacity=".6" stroke-width="1.500" stroke-dasharray="4 3" stroke-linejoin="round" />}
      {number !== undefined && fill ? <>
        <text x="50" y="41" text-anchor="middle" font-weight="600" font-size="12" fill={ink} {...halo}>{label}</text>
        <text x="50" y="82" text-anchor="middle" font-weight="700" font-size="44" fill={ink} {...halo}>{number}</text>
      </> : <text x="50" y={long ? 68 : 72} text-anchor="middle" font-weight={fill ? 700 : 600} font-size={long ? 24 : 34} fill={ink} {...halo}>{label}</text>}
    </svg>
  )
}

/** The numbered magnet of a manager. */
export function Paddle({ n, name, size = 36 }: { n: number; name?: string; size?: number }) {
  const i = Math.min(4, Math.max(1, n)) - 1
  return (
    <svg class="paddle" width={size} height={size} viewBox="0 0 60 60" role="img" aria-label={`Manager ${n}${name ? ', ' + name : ''}`}>
      <circle cx="30" cy="30" r="28" fill={MAGNET[i]} />
      <circle cx="30" cy="30" r="23" fill="none" stroke={INK} stroke-opacity=".28" stroke-width="2" />
      <text x="30" y="42.500" text-anchor="middle" font-weight="700" font-size="36" fill={INK}>{n}</text>
    </svg>
  )
}

/** What stands on his jersey: his place in the five, or for the bench what he plays. */
export const labelOf = (p: { slot: Slot; position?: string }) => isPlace(p.slot) ? p.position ?? '?' : p.slot
export const photoOf = (p: PublicPlayer) => p.photo && /^(https:\/\/|data:image\/|\/api\/rooms\/)/.test(p.photo) ? p.photo : null
/** The photo with the small jersey beside it; the jersey alone when there is no photo or it fails to load. */
export function Face({ p, numbered }: { p: PublicPlayer; numbered?: boolean }) {
  const [bad, setBad] = useState('')
  const src = photoOf(p), photo = src && bad !== src ? src : null
  return (
    <span class={photo ? 'face photo' : 'face'}>
      {photo && <img src={photo} alt="" referrerpolicy="no-referrer" onError={() => setBad(photo)} />}
      <Shirt colors={p.colors} club={p.club} label={labelOf(p)} number={numbered ? p.number : undefined} />
    </span>
  )
}

const FORM: Record<Form | SeasonForm, [string, string]> = {
  good: ['Good', 'M3 10L8 5L13 10'], poor: ['Poor', 'M3 6L8 11L13 6'],
  hot: ['Hot', 'M3 11L8 6L13 11M3 7L8 2L13 7'], cold: ['Cold', 'M3 5L8 10L13 5M3 9L8 14L13 9'], steady: ['Steady', 'M2 6H14M2 10H14'],
  few: ['Few minutes', 'M8 4V8L11 10M8 1.500A6.500 6.500 0 108 14.500 6.500 6.500 0 008 1.500'], out: ['Not played yet', 'M4 4L12 12M12 4L4 12'],
}
export const formWord = (f: Form | SeasonForm) => FORM[f][0]
/** This season against his own last three. */
export const FormMark = ({ f }: { f: Form | SeasonForm }) => <span class={'form ' + f}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d={FORM[f][1]} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>{FORM[f][0]}</span>

/** A legend is judged by his three seasons together. */
const together = (all: Stats[]) => { const n = all.reduce((x, s) => x + (s.games ?? 0), 0), of = (k: 'pts' | 'reb' | 'ast') => all.reduce((x, s) => x + (s[k] ?? 0) * (s.games ?? 0), 0) / n; return { pts: of('pts'), reb: of('reb'), ast: of('ast') } }
/** Only known numbers of the newest season. 0 is a real number. */
export function season(p: PublicPlayer): [string, string][] {
  const s = p.legend ? together(p.seasons!) : p.seasons?.[0], out: [string, string][] = []
  const add = (label: string, v: number | undefined) => { if (v !== undefined) out.push([label, v.toFixed(1)]) }
  add('Points', s?.pts); add('Rebounds', s?.reb); add('Assists', s?.ast)
  return out
}
export const slotName = (s: Slot) => { const w = slotWord(s); return w[0]!.toUpperCase() + w.slice(1) }

/** "All-NBA 2026; All-NBA 2025" reads better as one line with two years. */
export function awardLine(text: string): string {
  const by = new Map<string, string[]>()
  for (const part of text.split(';').map(x => x.trim()).filter(Boolean)) {
    const years = part.match(/\b(19|20)\d\d([/-]\d\d)?\b/g) ?? []
    const what = years.reduce((s, y) => s.replace(y, ''), part).replace(/[\s,]+$/, '').replace(/\s+/g, ' ').trim()
    by.set(what, [...(by.get(what) ?? []), ...years])
  }
  return [...by].map(([what, years]) => [what, years.sort().join(', ')].filter(Boolean).join(' ')).join('. ')
}

// ---------- the shot clock ----------
const SEGMENT = ['M9 3H47L38 13H18Z', 'M50 6V46L45 49L40 44V16Z', 'M50 94V54L45 51L40 56V84Z', 'M9 97H47L38 87H18Z', 'M6 94V54L11 51L16 56V84Z', 'M6 6V46L11 49L16 44V16Z', 'M14 50L19 45H37L42 50L37 55H19Z']
const LIT = ['012345', '12', '01346', '01236', '1256', '02356', '023456', '012', '0123456', '012356']
/** Lamps, as on the box above a backboard: seven to a figure, and the dark ones stay visible. */
export function Led({ text, label }: { text: string; label?: string }) {
  return (
    <span class="led" aria-label={label ?? text} role="img">
      {[...text].map((c, i) => /\d/.test(c)
        ? <svg key={text.length - i} viewBox="0 0 56 100" aria-hidden="true">{SEGMENT.map((d, n) => <path key={n} d={d} class={LIT[+c]!.includes(String(n)) ? 'on' : ''} />)}</svg>
        : c === ':' ? <svg key={text.length - i} class="colon" viewBox="0 0 20 100" aria-hidden="true"><path class="on" d="M5 28h10v11H5zM5 62h10v11H5z" /></svg>
        : <i key={text.length - i} aria-hidden="true">{c}</i>)}
    </span>
  )
}
/** A sum on the clock. */
export const Plates = ({ m }: { m: number }) => <Led text={money(m).replace(/,/g, '')} label={money(m)} />

/** The card of a player on the clock: his jersey or photo on his team's colour, his name on a strip, the facts beside it. */
export function Ticket({ p, head, note, stamp, flip }: { p: PublicPlayer; head: string; note?: string; stamp?: boolean; flip?: boolean }) {
  const open = useContext(OpenPlayer)
  const now = season(p), name = p.name ?? 'Hidden player'
  // What he is worth stays out of it: the room has to judge that from what he does.
  const d = detailOf(p), figures = [...now, ...percents(d)]
  const extra = !/^(Player|Option) |^(Bidding war|Done deal)$/.test(head) && head
  return (
    <button type="button" class={'ticket' + (flip ? ' flip' : '')} disabled={!p.name} onClick={() => open(p.id)} aria-label={`${head}. Details of ${name}`}>
      <span class="plate" style={p.colors ? { '--panel': panel(p.colors) } : undefined}>
        <Face p={p} numbered />
        {stamp && <span class="stamp">Signed</span>}
      </span>
      <span class="ticket-text">
        <span class="what">{[slotName(p.slot), p.legend && 'legend', p.top && 'among the best four', extra && `${extra[0]!.toLowerCase()}${extra.slice(1)}`].filter(Boolean).join(', ')}</span>
        <span class={'tname' + (name.length > 15 ? ' long' : '')}>{name}</span>
        <span class="from">{[p.club, p.legend ?? (p.age !== undefined && `age ${p.age}`)].filter(Boolean).join(', ')}{p.form && <FormMark f={p.form} />}</span>
        {marksLine(p) && <span class="good">{marksLine(p)}</span>}
        {p.award && <span class="award">{awardLine(p.award)}</span>}
        {note && <span class="note">{note}</span>}
      </span>
      {figures.length > 0 && <span class="figures">{figures.map(([k, v]) => <span key={k}><b>{v}</b><i>{k}</i></span>)}</span>}
      {d && <Skills d={d} />}
    </button>
  )
}
