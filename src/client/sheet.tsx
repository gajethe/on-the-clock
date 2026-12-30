import { useEffect, useRef } from 'preact/hooks'
import { bigMarket, lateOffer, offerFor, feeAt } from '../shared/value'
import { fits } from '../shared/clubs'
import { onSale } from '../shared/game'
import { isPlace, placesFor, POSITIONS, type Form, type GameView, type Gem, type Position, type Settings, type Stats, type ViewManager as Manager } from '../shared/types'
import { awardLine, Face, FormMark, photoOf, slotName } from './art'
import { Icon } from './icons'
import { marksLine } from './fit'
import { money, slotWord } from './lib'
import type { Table } from './Room'

/** A sheet from the bottom on a phone, a panel at the side on a wide screen. `bottom` keeps the buttons below free. */
export function Sheet({ title, onClose, bottom = 0, kind = '', children }: { title: string; onClose: () => void; bottom?: number; kind?: string; children: preact.ComponentChildren }) {
  const closer = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    closer.current?.focus({ preventScroll: true })
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [])
  return (
    <div class={'sheet ' + kind} role="dialog" aria-label={title} style={{ bottom: `${bottom}px` }}>
      <button type="button" class="scrim" aria-label="Close" tabIndex={-1} onClick={onClose} />
      <div class="panel">
        <div class="sheet-head"><h2>{title}</h2><button type="button" ref={closer} class="ib close" aria-label={`Close ${title.toLowerCase()}`} onClick={onClose}><Icon name="close" /></button></div>
        <div class="sheet-body">{children}</div>
      </div>
    </div>
  )
}

/** Only known once he belongs to somebody. */
export const gemText = (x: Gem) => [x.potential && `Potential ${x.potential}${x.overall ? `, today ${x.overall}` : ''}`, x.note].filter(Boolean).join('. ')

const FORM_TEXT: Record<Form, string> = {
  hot: 'better than his last three seasons', cold: 'below his last three seasons', steady: 'like his last three seasons', few: 'too few to judge this season', out: 'his worth comes from earlier seasons',
}
const COLS = [['games', 'Games'], ['pts', 'Pts'], ['reb', 'Reb'], ['ast', 'Ast'], ['stl', 'Stl'], ['blk', 'Blk'], ['impact', 'Impact']] as const
/** Four seasons, newest first. Impact is box plus-minus: 0 is an average player. */
function Seasons({ list }: { list: Stats[] }) {
  const say = (k: typeof COLS[number][0], v: number | undefined) => v === undefined ? '' : k === 'games' ? String(v) : `${k === 'impact' && v > 0 ? '+' : ''}${v.toFixed(1)}`.replace('-', '−')
  return (
    <table class="seasons">
      <thead><tr><th scope="col">Season</th>{COLS.map(([k, l]) => <th scope="col" key={k}>{l}</th>)}</tr></thead>
      <tbody>{list.map(y => <tr key={y.season}><th scope="row">{y.season || 'This one'}</th>{COLS.map(([k]) => <td key={k}>{say(k, y[k])}</td>)}</tr>)}</tbody>
    </table>
  )
}

/** What this player brings if he goes now. */
const priceOf = (p: { value?: number; salary?: number }, s: Settings, market: boolean) => market ? offerFor(p, s) : lateOffer(p, s)

export function Details({ id, g, me, send, bottom, onClose }: { id: string; g: GameView; me: string | null; send: Table['send']; bottom: number; onClose: () => void }) {
  const p = g.players.find(x => x.id === id)
  if (!p) return null
  const m = g.managers.find(x => x.id === me)
  const market = g.phase === 'market'
  const starter = m && POSITIONS.find(s => m.team[s]?.playerId === id)
  const onBench = !!m?.bench.includes(id)
  const place = m && placesFor(g.settings.bench).find(s => m.subs[s]?.playerId === id)
  const mine = !!m && (onBench || (!!starter && m.team[starter]!.how === 'squad') || (!!place && m.subs[place]!.how === 'squad'))
  // Before the vote he may still change places with a starter.
  const ons = g.phase === 'show' && m && place ? POSITIONS.filter(s => m.team[s] && fits(p, s)) : []
  const all = (x: Manager) => [...Object.values(x.team), ...Object.values(x.subs)]
  const signedBy = g.managers.find(x => all(x).some(s => s!.playerId === id && s!.how !== 'squad'))
  const paid = signedBy && all(signedBy).find(s => s!.playerId === id)!.price
  const slot = starter ?? p.slot
  const facts: [string, string | undefined][] = [
    ['Position', slotName((p.position ?? slot) as Position)],
    ['Age', p.age === undefined ? undefined : String(p.age)],
    ['Worth', p.value === undefined ? undefined : `${money(p.value)}${p.estimated ? ', estimated' : ''}`],
    ['Good at', marksLine(p) || undefined],
    ['Real salary', p.salary === undefined ? undefined : money(p.salary)],
    ['Opening price', p.last || p.start === undefined ? undefined : !p.start ? 'set when the bench starts' : `${money(p.start)}${p.dear ? ', his team does not want to let him go' : g.settings.tax && bigMarket(p.club) && p.startingPrice === undefined ? ', with big market tax' : ''}`],
    ['Last option price', p.last ? money(feeAt(p.slot, g.settings)) : undefined],
    [market ? 'A trade frees' : 'If you replace him', mine && (market || !!place) ? money(priceOf(p, g.settings, market)) : undefined],
    [signedBy ? `Paid by ${signedBy.id === me ? 'you' : signedBy.name}` : 'Paid', paid === undefined ? undefined : money(paid)],
  ]
  // The starting five are decided on the page itself, the bench here too.
  const spare = market && mine && !!g.sale?.open && isPlace(g.sale.slot) && onSale(g, m!).includes(id)
  const selling = !!m && m.plan.sell.includes(id)
  const locked = !!m && m.locked.includes(id)
  const why = locked ? `He cannot be traded${m!.cards.find(c => p.name && c.effect.startsWith(p.name)) ? `: “${m!.cards.find(c => p.name && c.effect.startsWith(p.name))!.title}”` : ''}.`
    : !selling && m && m.plan.sell.length >= m.maxSales ? 'You have traded as many as you may.' : ''
  const sell = (on: boolean) => send({ t: 'act', action: { type: 'sell', playerId: id, on } })
  const named = (b: string) => g.players.find(x => x.id === b)!

  return (
    <Sheet title={p.name ?? 'Hidden player'} onClose={onClose} bottom={bottom} kind="details">
      <div class="who-is">
        <Face p={p} numbered />
        <div>
          <p>{[p.number !== undefined && `No. ${p.number}`, p.club, p.country].filter(Boolean).join(', ')}</p>
          {p.top && <p><b>One of the best four</b> at his position</p>}
          {p.form && <p><FormMark f={p.form} /> <span class="muted">{FORM_TEXT[p.form]}</span></p>}
          {p.award && <p class="award">{awardLine(p.award)}</p>}
          {photoOf(p) === null && !p.name && <p class="muted">He stays hidden until somebody has to take him.</p>}
        </div>
      </div>
      {ons.length > 0 && <div class="deal">
        {ons.map(s => <p class="cover" key={s}><span class="grow">For {named(m!.team[s]!.playerId).name}, {slotWord(s)}</span><button type="button" class="btn yellow small" aria-label={`Bring him on for ${named(m!.team[s]!.playerId).name}`} onClick={() => { send({ t: 'act', action: { type: 'sub', place: place!, slot: s } }); onClose() }}>Bring him on</button></p>)}
      </div>}
      {spare && (
        <div class="deal">
          {selling ? <button type="button" class="btn solid big" onClick={() => sell(false)}>Keep him after all</button>
            : <button type="button" class="btn yellow big" disabled={!!why} onClick={() => sell(true)}>Trade for {money(offerFor(p, g.settings))}</button>}
          {why && <p class="reason">{locked && <Icon name="lock" size={16} />} {why}</p>}
        </div>
      )}
      <dl class="rows">{facts.filter(([, v]) => v !== undefined).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {p.gem && <p class="gem"><b>Hidden gem</b> {gemText(p.gem)}</p>}
      <h3>Season by season</h3>
      {p.seasons?.length ? <Seasons list={p.seasons} /> : <p class="muted">No season numbers in this list</p>}
    </Sheet>
  )
}
