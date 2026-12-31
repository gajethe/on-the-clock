import { useContext, useState } from 'preact/hooks'
import { isPlace, placesFor, POSITIONS, type GameView, type Position, type RoomView, type Slot, type ViewManager as Manager } from '../shared/types'
import { signingAt } from '../shared/game'
import { labelOf, OpenPlayer, Paddle, Shirt } from './art'
import { cash, money, plural, slotWord } from './lib'
import { FitChecks } from './fit'
import { playerById } from './lookup'
export { playerById }

export const nameOf = (g: GameView, id: string | null, me: string | null) => id === null ? 'Nobody' : id === me ? 'You' : g.managers.find(m => m.id === id)?.name ?? 'Someone'
export const withClubs = (g: GameView) => g.settings.scenario !== 'blank'
export const signings = (m: Manager) => Object.values(m.team).filter(s => s!.how !== 'squad').length

/** Where everybody stands on the half court, in percent. The basket is at the top. */
const SPOTS: Record<Position, [number, number]> = { C: [32, 23], PF: [68, 29], SF: [15, 52], SG: [85, 56], PG: [50, 80] }

/** The players signed by the latest sale, so that they can be marked. */
function justSigned(g: GameView): string[] {
  const r = g.phase === 'sold' || g.phase === 'teams' ? g.round?.result : undefined
  return r ? [g.round!.playerId, ...(r.lasts ?? []).map(x => x.playerId)] : []
}

/** A player in a team story is one of the few options for a place; elsewhere it is one of all. */
export function lotOf(g: GameView): { word: string; n: number; of: number; text: string } {
  const picked = g.round?.only && g.sale ? Object.keys(g.sale.want) : [], i = picked.indexOf(g.round?.playerId ?? '')
  const n = g.round?.number ?? 0
  return i >= 0 ? { word: g.round!.only!.length > 1 ? 'Bidding war' : 'Done deal', n: 0, of: 0, text: g.round!.only!.length > 1 ? 'Bidding war' : 'Done deal' } : withClubs(g) ? { word: `Player ${n}`, n: 0, of: 0, text: `Player ${n}` } : { word: 'Player', n, of: g.total, text: `Player ${n} of ${g.total}` }
}
/** "Gilgeous-Alexander", "Porter Jr.": the last name, with what belongs to it. */
export const shortName = (n: string) => n.includes(' ') ? n.slice(n.indexOf(' ') + 1) : n

export interface Mark { id?: string; line?: string; tone?: 'sell' | 'in' | 'new' | 'locked' }
/** The half court with five places. `mark` decides who stands where and what is written under him. */
export function Board({ g, label, mark }: { g: GameView; label: string; mark: (slot: Position) => Mark }) {
  const open = useContext(OpenPlayer)
  return (
    <div class="pitch" role="group" aria-label={label}>
      <svg class="lines" viewBox="0 0 500 470" preserveAspectRatio="none" aria-hidden="true">
        {/* maple boards of uneven length, then the paint and the lines */}
        <g class="planks">{Array.from({ length: 25 }, (_, i) => <path key={i} d={`M${i * 20} 0V470M${i * 20} ${(i * 173) % 230 + 20}h20M${i * 20} ${(i * 173) % 230 + 250}h20`} />)}</g>
        <path class="paint" d="M170 0h160v190H170z" />
        <g class="chalk"><path d="M170 0v190h160V0M30 0v140A237.500 237.500 0 00470 140V0M220 40h60M2 2h496v466H2zM190 470a60 60 0 01120 0" /><path d="M190 190a60 60 0 00120 0" /><path d="M190 190a60 60 0 01120 0" stroke-dasharray="14 12" /></g>
        <circle class="rim" cx="250" cy="52" r="9" />
      </svg>
      {POSITIONS.map(slot => {
        const { id, line, tone } = mark(slot), p = id ? playerById(g, id) : undefined, [x, y] = SPOTS[slot]
        const cls = 'spot' + (tone ? ' ' + tone : '') + (p ? '' : ' empty'), at = { left: `${x}%`, top: `${y}%` }
        if (!p) return <div key={slot} class={cls} style={at} role="img" aria-label={`${slotWord(slot)}: empty`}><Shirt label={slot} />{line && <span class="line">{line}</span>}</div>
        return (
          <button type="button" key={slot} class={cls} style={at} aria-label={`${slotWord(slot)}: ${p.name}${line ? ', ' + line : ''}`} onClick={() => open(p.id)}>
            <Shirt colors={p.colors} club={p.club} label={slot} />
            <span class="who">{shortName(p.name!)}</span>
            {line && <span class="line">{line}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function Pitch({ g, m }: { g: GameView; m: Manager }) {
  const fresh = justSigned(g)
  return <Board g={g} label={`Team of ${m.name}`} mark={slot => {
    const s = m.team[slot]
    if (!s) return {}
    if (s.how === 'squad') return { id: s.playerId }
    if (s.how === 'last' && !s.price) return { id: s.playerId, line: 'G League' }
    const price = s.how === 'won' || s.how === 'trade' ? money(s.price) : `${s.how === 'last' ? 'Last' : 'Floor'} ${money(s.price)}`
    return { id: s.playerId, line: price, ...((fresh.includes(s.playerId) || withClubs(g)) && { tone: 'new' as const }) }
  }} />
}

/** The bench under a team. */
export function Bench({ g, m }: { g: GameView; m: Manager }) {
  const open = useContext(OpenPlayer), places = placesFor(g.settings.bench), fresh = justSigned(g)
  if (!places.length) return null
  return (
    <div class="subs" role="group" aria-label={`Bench of ${m.name}`}>
      {places.map(place => {
        const x = m.subs[place], p = x && playerById(g, x.playerId), what = slotWord(place).replace('bench ', '')
        if (!p) return <div key={place} class="spot empty" role="img" aria-label={`${slotWord(place)}: empty`}><Shirt label="" /><span>{what}</span></div>
        return <button type="button" key={place} class={'spot' + (fresh.includes(p.id) ? ' new' : '')} aria-label={`${slotWord(place)}: ${p.name}`} onClick={() => open(p.id)}>
          <Shirt colors={p.colors} club={p.club} label={labelOf(p)} /><span class="who">{shortName(p.name!)}</span>{x.how !== 'squad' && <span class="line">{money(x.price)}</span>}</button>
      })}
    </div>
  )
}

export function TeamHead({ g, m, me }: { g: GameView; m: Manager; me: string | null }) {
  const open = g.phase === 'done' ? 0 : POSITIONS.length - Object.keys(m.team).length, subs = g.stage === 'setup' ? 0 : placesFor(g.settings.bench).length - Object.keys(m.subs).length, n = signings(m)
  return (
    <div class="teamhead">
      <Paddle n={m.paddle} name={m.name} size={28} />
      <div class="grow">
        <h3>{nameOf(g, m.id, me)}{m.bot && <small> computer</small>}</h3>
        <small>{[withClubs(g) && `${m.club}, ${plural(n, 'signing')}`, open ? `${open} to fill` : !withClubs(g) && !subs && 'Roster full', subs > 0 && `${open ? '' : 'bench: '}${subs} ${open ? 'on the bench' : 'to fill'}`].filter(Boolean).join(', ')}</small>
      </div>
      <div class="right"><b>{cash(m.money)}</b><small>{m.money === null ? 'budget' : open || subs ? `${money(g.reserved[m.id] ?? 0)} kept back` : 'left over'}</small></div>
    </div>
  )
}

/** One row per team: money and small jerseys. */
export function Strips({ room, g }: { room: RoomView; g: GameView }) {
  const r = g.round
  return (
    <>
      {g.managers.map(m => {
        const at = r && signingAt(m, r.slot), won = r?.result?.managerId === m.id
        const note = at && !won && r ? at.how === 'squad' ? `${slotName_(r.slot)}: ${playerById(g, at.playerId).name}` : `Signed ${/^[aeiou]/.test(slotWord(r.slot)) ? 'an' : 'a'} ${slotWord(r.slot)} already`
          : withClubs(g) ? plural(signings(m), 'signing') : g.stage === 'bench' ? `${Object.keys(m.subs).length} of ${g.settings.bench} on the bench` : `${Object.keys(m.team).length} of 5 signed`
        return (
          <section key={m.id} class={'strip' + (r?.leaderId === m.id ? ' leading' : '')}>
            <div class="teamhead">
              <Paddle n={m.paddle} name={m.name} size={30} />
              <div class="grow"><h3>{nameOf(g, m.id, room.you)}</h3><small>{note}</small></div>
              <div class="right"><b class={m.money === null ? '' : 'big'}>{cash(m.money)}</b><small>{m.money === null ? 'budget' : r && !r.result ? (g.limits[m.id] ? `may pay ${money(g.limits[m.id]!)}` : 'cannot bid') : `${money(g.reserved[m.id] ?? 0)} kept back`}</small></div>
            </div>
            <div class="shirts">{POSITIONS.map(s => { const p = m.team[s] && playerById(g, m.team[s]!.playerId); return <Shirt key={s} label="" colors={p?.colors} club={p?.club} /> })}</div>
            {g.stage === 'bench' && <div class="shirts">{placesFor(g.settings.bench).map(s => { const p = m.subs[s] && playerById(g, m.subs[s]!.playerId); return <Shirt key={s} label="" colors={p?.colors} club={p?.club} /> })}</div>}
          </section>
        )
      })}
    </>
  )
}
const slotName_ = (p: Slot) => { const w = slotWord(p); return w[0]!.toUpperCase() + w.slice(1) }

export function Tabs({ g, me, at, onPick }: { g: GameView; me: string | null; at: string; onPick: (id: string) => void }) {
  return (
    <div class="tabs" role="group" aria-label="Which team">
      {g.managers.map(m => (
        <button type="button" key={m.id} aria-pressed={m.id === at} onClick={() => onPick(m.id)}>
          <Paddle n={m.paddle} name={m.name} size={16} /><span>{nameOf(g, m.id, me)}</span>
        </button>
      ))}
    </div>
  )
}
export const myTeamFirst = (g: GameView, me: string | null) => [...g.managers].sort((a, b) => Number(b.id === me) - Number(a.id === me))

/** One court with tabs on a phone, all of them side by side on a wide screen. */
export function TeamsView({ g, me, wide, foot, first }: { g: GameView; me: string | null; wide: boolean; foot?: (m: Manager) => preact.ComponentChildren; first?: string }) {
  const list = myTeamFirst(g, me)
  const [pick, setPick] = useState<string>('')
  const m = list.find(x => x.id === (pick || first)) ?? list[0]!
  return (
    <div class={'teams' + (wide ? ' side-by-side n' + list.length : '')}>
      {!wide && <div class="teams-bar"><Tabs g={g} me={me} at={m.id} onPick={setPick} /></div>}
      <div class="teams-list">
        {(wide ? list : [m]).map(t => (
          <section key={t.id} class="team">
            <TeamHead g={g} m={t} me={me} />
            {g.stage === 'bench' && <Bench g={g} m={t} />}
            <Pitch g={g} m={t} />
            {g.stage !== 'bench' && <Bench g={g} m={t} />}
            {t.id === me && g.phase !== 'done' && !(withClubs(g) && g.stage === 'setup') && <FitChecks g={g} m={t} />}
            {foot?.(t)}
          </section>
        ))}
      </div>
    </div>
  )
}
