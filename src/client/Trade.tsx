// The midseason trade window: the market, your own team, the other teams, and the offers between managers.
import { useEffect, useState } from 'preact/hooks'
import { seatOf, sits, squadIds } from '../shared/midseason'
import { saleOf, TRIES } from '../shared/trade'
import { POSITIONS, type GameView, type Offer, type ViewManager as Manager } from '../shared/types'
import { FormMark, Paddle, Shirt } from './art'
import { Left, Skip } from './End'
import type { Play } from './Game'
import { Icon } from './icons'
import { cash, money, plural, slotWord } from './lib'
import { Bench, nameOf, Pitch, playerById, TeamHead } from './pitch'
import { Player, wl } from './Season'
import { SeasonLine, Sheet } from './sheet'
import { barsNote, detailOf, Skills } from './stats'
import { play } from './sound'

type Tab = 'market' | 'mine' | 'teams'
type Draft = { to: string; get: string; give?: string; cash?: number }
const saleFor = (g: GameView, id: string) => { const p = playerById(g, id); return saleOf({ value: p.value ?? 4 }, g.season!.lines[id]?.form) }
const left = (g: GameView, m: Manager) => g.settings.deals - m.deals.length

export function Trade(t: Play & { wide: boolean }) {
  const { g, room, send, wide } = t, w = g.window!, me = g.managers.find(m => m.id === room.you)
  const [tab, setTab] = useState<Tab>('market'), [lot, setLot] = useState<string | null>(null), [draft, setDraft] = useState<Draft | null>(null)
  const mine = w.offers.filter(o => o.to === room.you), sent = w.offers.filter(o => o.from === room.you), n = me ? left(g, me) : 0
  useEffect(() => { if (mine.length) play('bid') }, [mine.map(o => o.id).join()])
  // Somebody else may take a player while his sheet is open.
  const gone = lot && !w.lots.includes(lot) && !(me && seatOf(me, lot))
  const market = (
    <section class="block" aria-label="On the market">
      <h2>On the market</h2>
      <p class="muted">Players of other NBA teams. Their team names a price, you may offer less.</p>
      <ul class="rows">{[...w.lots].sort((a, b) => POSITIONS.indexOf(playerById(g, a).position!) - POSITIONS.indexOf(playerById(g, b).position!) || w.asks[b]! - w.asks[a]!).map(id => {
        const talk = me && w.talks[me.id]?.[id]
        return <li key={id} class="lot"><button type="button" class="lotbtn" onClick={() => setLot(id)} aria-label={`Talk about ${playerById(g, id).name}`}><LotRow g={g} id={id} end={talk?.over ? 'No deal' : talk?.agreed !== undefined ? `Agreed ${money(talk.agreed)}` : money(talk?.ask ?? w.asks[id]!)} /></button></li>
      })}</ul>
      {!w.lots.length && <p class="muted">Everybody has a new team.</p>}
    </section>
  )
  const team = me && (
    <section class="block" aria-label="Your team">
      <h2>Your team</h2>
      <p class="muted">Tap a player for his numbers. The price is what he brings in: 80% of his worth, moved by his form.</p>
      <ul class="rows">{squadIds(me).map(id => <li key={id}><Player g={g} id={id} sub={slotWord(seatOf(me, id)!)} end={money(saleFor(g, id))} /></li>)}</ul>
    </section>
  )
  const others = (
    <section class="block" aria-label="Other teams">
      {g.managers.filter(m => m !== me).map(m => (
        <div class="block" key={m.id}>
          <div class="row nowrap"><Paddle n={m.paddle} name={m.name} size={28} /><h2 class="grow">{m.name}</h2><span class="muted">{wl(g.season!.half![m.id]!)}, {left(g, m) ? plural(left(g, m), 'trade') + ' left' : 'no trades left'}</span></div>
          <ul class="rows">{squadIds(m).map(id => <li key={id} class="lot"><button type="button" class="lotbtn" disabled={!n || !left(g, m)} aria-label={`Make an offer for ${playerById(g, id).name}`} onClick={() => setDraft({ to: m.id, get: id })}><LotRow g={g} id={id} sub={slotWord(seatOf(m, id)!)} {...(n && left(g, m) ? { end: <Icon name="next" /> } : {})} /></button></li>)}</ul>
        </div>
      ))}
    </section>
  )
  return (
    <>
      <main class="stage trade">
        <div class="row between"><p>{me ? n ? <>You may make {plural(n, 'more trade')}. You have <b>{cash(me.money)}</b>.</> : 'You have made all your trades.' : 'You are watching the trades.'}</p><Left {...t} /></div>
        {mine.map(o => <Incoming key={o.id} t={t} o={o} me={me!} counter={() => setDraft({ to: o.from, get: o.give, give: o.get, cash: -o.cash })} />)}
        {sent.map(o => <div class="offer sent" key={o.id}><p>Your offer to {nameOf(g, o.to, null)}: {playerById(g, o.give).name}{o.cash > 0 && ` and ${money(o.cash)}`} for {playerById(g, o.get).name}{o.cash < 0 && ` and ${money(-o.cash)}`}</p><button type="button" class="btn line small" onClick={() => send({ t: 'act', action: { type: 'answer', id: o.id, yes: false } })}>Take it back</button></div>)}
        {w.news.length > 0 && <ul class="news" aria-label="Trades so far">{[...w.news].reverse().slice(0, 4).map((x, i) => <li key={w.news.length - i}><Paddle n={g.managers.find(m => m.id === x.from)!.paddle} size={18} /><span>{nameOf(g, x.from, room.you)}: {playerById(g, x.in).name} for {playerById(g, x.out).name}{x.with && `, with ${nameOf(g, x.with, room.you) === 'You' ? 'you' : nameOf(g, x.with, room.you)}`}</span></li>)}</ul>}
        {wide ? <div class="trade-cols">{market}<div class="block wide-gap">{team}{others}</div></div> : <>
          <div class="seg" role="group" aria-label="What to look at">{([['market', 'Market'], ...(me ? [['mine', 'Your team']] : []), ['teams', 'Other teams']] as [Tab, string][]).map(([id, label]) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div>
          {tab === 'market' ? market : tab === 'mine' ? <>{team}{me && <section class="team"><TeamHead g={g} m={me} me={room.you} /><Bench g={g} m={me} /><Pitch g={g} m={me} /></section>}</> : others}
        </>}
      </main>
      <footer class="dock"><Skip {...t} label="I am done trading" /></footer>
      {lot && <LotSheet key={lot} t={t} id={lot} gone={!!gone} me={me} onClose={() => setLot(null)} />}
      {draft && me && <OfferSheet key={draft.to + draft.get} t={t} me={me} draft={draft} onClose={() => setDraft(null)} />}
    </>
  )
}
/** The same row as everywhere, without its own button. */
function LotRow({ g, id, sub, end }: { g: GameView; id: string; sub?: string; end?: preact.ComponentChildren }) {
  const p = playerById(g, id), l = g.season!.lines[id]
  return <><Shirt colors={p.colors} club={p.club} label={p.position ?? ''} size={36} /><span class="grow"><b>{p.name}</b><span class="muted">{sub ?? p.club}</span>{l && <span class="muted">{l.pts.toFixed(1)} pts, {l.reb.toFixed(1)} reb, {l.ast.toFixed(1)} ast</span>}</span>{l && <span class="rated"><b>{l.rating}</b><FormMark f={l.form} /></span>}{end !== undefined && <span class="end">{end}</span>}</>
}
function Price({ v, min, max, on, name }: { v: number; min: number; max: number; on: (v: number) => void; name: string }) {
  const set = (x: number) => on(Math.min(max, Math.max(min, x)))
  return <div class="step wide" role="group" aria-label={name}>
    <button type="button" aria-label={`${name}: 10 less`} disabled={v <= min} onClick={() => set(v - 10)}>−10</button><button type="button" aria-label={`${name}: 2 less`} disabled={v <= min} onClick={() => set(v - 2)}><Icon name="minus" /></button>
    <output>{money(v)}</output>
    <button type="button" aria-label={`${name}: 2 more`} disabled={v >= max} onClick={() => set(v + 2)}><Icon name="plus" /></button><button type="button" aria-label={`${name}: 10 more`} disabled={v >= max} onClick={() => set(v + 10)}>+10</button>
  </div>
}

/** Talks with the team of one player, then the choice of who makes room. */
function LotSheet({ t, id, gone, me, onClose }: { t: Play; id: string; gone: boolean; me: Manager | undefined; onClose: () => void }) {
  const { g, send } = t, p = playerById(g, id), w = g.window!, talk = me && w.talks[me.id]?.[id], ask = talk?.ask ?? w.asks[id] ?? 2, d = detailOf(p)
  const makers = me ? squadIds(me).filter(x => !me.locked.includes(x) && sits(p, seatOf(me, x)!)) : [], rich = Math.max(0, ...makers.map(x => saleFor(g, x))), most = Math.floor(((me?.money ?? 0) + rich) / 2) * 2
  const [v, set] = useState(() => Math.max(2, Math.min(most, Math.round(ask * .8 / 2) * 2)))
  const joined = me && seatOf(me, id), n = me ? left(g, me) : 0
  return (
    <Sheet title={p.name!} onClose={onClose} kind="details">
      <p>{slotWord(p.position!)[0]!.toUpperCase() + slotWord(p.position!).slice(1)}, {p.club}, age {p.age}</p>
      {joined ? <p class="agreed" role="status">{p.name} plays for you now, as your {slotWord(joined)}.</p> : gone ? <p class="agreed" role="status">He has a new team.</p>
        : !me ? null : !n ? <p>You have made all your trades.</p>
        : talk?.over ? <p class="agreed" role="status">They do not want to talk any more. Three offers were the limit.</p>
        : talk?.agreed !== undefined ? <div class="deal"><p class="agreed" role="status">They take {money(talk.agreed)}. Who makes room for him? He takes that exact place.</p>
          <ul class="rows">{makers.map(x => { const got = saleFor(g, x), rest = (me.money ?? 0) + got - talk.agreed!; return <li key={x} class="lot"><button type="button" class="lotbtn" disabled={rest < 0} onClick={() => { play('hammer'); send({ t: 'act', action: { type: 'land', playerId: id, out: x } }) }} aria-label={`Sell ${playerById(g, x).name} for ${money(got)}`}><LotRow g={g} id={x} sub={slotWord(seatOf(me, x)!)} end={<>{money(got)}<small>{rest < 0 ? `${money(-rest)} short` : `leaves ${money(rest)}`}</small></>} /></button></li> })}</ul></div>
        : <div class="deal"><p role="status">{talk ? <><b>They say no</b> and ask {money(ask)} now. {plural(TRIES - talk.tries, 'offer')} left.</> : <>His team asks <b>{money(ask)}</b>. Three offers, then it walks away.</>}</p>
          <Price name="Your offer" v={Math.min(v, most)} min={2} max={Math.max(2, most)} on={set} />
          <button type="button" class="btn yellow big" onClick={() => send({ t: 'act', action: { type: 'haggle', playerId: id, price: Math.min(v, most) } })}>Offer {money(Math.min(v, most))}</button>
          <p class="muted">You have {cash(me.money)}, and up to {money(rich)} for the player who makes room.</p></div>}
      {g.season!.lines[id] && <><h3>This season, first 41 games</h3><SeasonLine l={g.season!.lines[id]!} /></>}
      {d && <><h3>Skills</h3><Skills d={d} /><p class="muted">{barsNote(p, d)}</p></>}
    </Sheet>
  )
}

function Incoming({ t, o, me, counter }: { t: Play; o: Offer; me: Manager; counter: () => void }) {
  const { g, send } = t, from = g.managers.find(m => m.id === o.from)!, answer = (yes: boolean) => { if (yes) play('hammer'); send({ t: 'act', action: { type: 'answer', id: o.id, yes } }) }
  void me
  return (
    <section class="offer" aria-label={`Offer from ${from.name}`}>
      <div class="row nowrap"><Paddle n={from.paddle} name={from.name} size={24} /><h3>{from.name} makes an offer</h3></div>
      <div class="swap"><div><small>You get{o.cash > 0 && `, with ${money(o.cash)}`}</small><Player g={g} id={o.give} /></div><div><small>You give{o.cash < 0 && `, with ${money(-o.cash)}`}</small><Player g={g} id={o.get} /></div></div>
      <div class="row"><button type="button" class="btn yellow grow" onClick={() => answer(true)}>Accept</button><button type="button" class="btn line grow" onClick={counter}>Other price</button><button type="button" class="btn line grow" onClick={() => answer(false)}>Refuse</button></div>
    </section>
  )
}
/** One of theirs for one of yours, and money from either side. */
function OfferSheet({ t, me, draft, onClose }: { t: Play; me: Manager; draft: Draft; onClose: () => void }) {
  const { g, send, errors } = t, to = g.managers.find(m => m.id === draft.to)!, get = playerById(g, draft.get), at = seatOf(to, draft.get)
  const [give, setGive] = useState(draft.give), [v, set] = useState(draft.cash ?? 0), [tried, setTried] = useState(-1)
  const able = at ? squadIds(me).filter(id => !me.locked.includes(id) && sits(playerById(g, id), at) && sits(get, seatOf(me, id)!)) : []
  const sent = g.window!.offers.some(o => o.from === me.id && o.to === to.id && o.give === give && o.get === draft.get && o.cash === v)
  useEffect(() => { if (tried >= 0 && sent) onClose() }, [sent, tried])
  void errors
  return (
    <Sheet title={`Offer to ${to.name}`} onClose={onClose} kind="details">
      <h3>You want</h3>
      <ul class="rows"><li><Player g={g} id={draft.get} sub={at && slotWord(at)} /></li></ul>
      <h3>You give</h3>
      {!able.length && <p>Nobody in your team can take his place.</p>}
      <ul class="rows" role="radiogroup" aria-label="You give">{able.map(id => <li key={id} class="lot"><button type="button" class="lotbtn" role="radio" aria-checked={give === id} onClick={() => setGive(id)}><span class="dot" aria-hidden="true" /><LotRow g={g} id={id} sub={slotWord(seatOf(me, id)!)} /></button></li>)}</ul>
      <h3>{v > 0 ? `You add ${money(v)}` : v < 0 ? `They add ${money(-v)}` : 'No money'}</h3>
      <Price name="Money you add" v={v} min={-200} max={Math.max(0, Math.floor((me.money ?? 0) / 2) * 2)} on={set} />
      <button type="button" class="btn yellow big" disabled={!give} onClick={() => { setTried(errors); send({ t: 'act', action: { type: 'offer', to: to.id, give: give!, get: draft.get, cash: v } }) }}>Send the offer</button>
      <p class="muted">The league stops a trade when one side gives far more than it gets.</p>
    </Sheet>
  )
}
