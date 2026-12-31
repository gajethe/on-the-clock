import { fitNote } from './fit'
import { useContext, useEffect, useRef, useState } from 'preact/hooks'
import { BENCH_BID, fallingPrice, home, leastBid, signingAt, SOLD, STEP, WHEEL } from '../shared/game'
import { isPlace, placesFor, POSITIONS, type GameView, type Slot, type ViewManager as Manager } from '../shared/types'
import { lateOffer } from '../shared/value'
import { labelOf, Led, OpenPlayer, Paddle, Plates, Shirt, slotName, Ticket } from './art'
import { aSlot, slotWord, cash, clock, money, plural, reducedMotion, useTicker } from './lib'
import { lotOf, nameOf, playerById } from './pitch'
import { play, say, tick as tickSound } from './sound'
import { gemText } from './sheet'
import { Reactions, type Play } from './Game'
import { Icon } from './icons'
import { PlayerRow } from './catalogue'

const HEADLINE: Partial<Record<GameView['phase'], string>> = {
  cards: 'Cards', market: 'Keep or trade', study: 'The player pool', show: 'Make your case', half: 'Halfway', trade: 'Trade window', season: 'Final table', playoffs: 'Playoffs', vote: 'Vote', done: 'Final', teams: 'Rosters',
}
export const headline = (g: GameView): string => (g.phase === 'market' && g.sale?.call ? 'Last call' : HEADLINE[g.phase]) ?? (g.settings.mode === 'classic' ? 'Classic' : 'Nail-Biter')

type A = Play & { wide: boolean }

export function Auction(t: A) {
  const { g, room, now, send } = t
  const r = g.round!
  const at = () => g.pausedAt ?? now()
  const nail = g.settings.mode === 'nailbiter'
  useTicker(g.pausedAt !== null || g.phase === 'sold' ? 0 : g.phase === 'wheel' ? 30 : nail ? 40 : 100)

  const p = playerById(g, r.playerId)
  const me = g.managers.find(m => m.id === room.you)
  const spinLeft = g.phase === 'wheel' ? (g.until ?? 0) - at() : 0
  const spinning = g.phase === 'wheel' && WHEEL - spinLeft < 3000
  const count = g.phase !== 'sold' && !spinning ? Math.ceil((r.opensAt - at()) / 1000) : 0
  const counting = count > 0 && count <= 3

  useEffect(() => { if (g.phase === 'wheel' && spinning) { play('spin'); say(`Next, ${aSlot(r.slot)}.`) } }, [r.playerId, g.phase === 'wheel'])
  useEffect(() => { if (g.phase !== 'sold' && !spinning && p.name) say(`${p.name}. ${p.club ?? ''}.`) }, [r.playerId, spinning])
  useEffect(() => { if (counting) play('beep') }, [r.playerId, counting && count])
  useEffect(() => { if (g.phase === 'bidding' && !counting) play('go') }, [r.playerId, g.phase === 'bidding' && !counting])

  if (spinning) return <WheelView {...t} elapsed={WHEEL - spinLeft} />
  if (g.phase === 'sold') return <Sold {...t} />

  const lot = lotOf(g), head = lot.text
  const ticket = <Ticket p={p} head={head} flip={g.phase === 'wheel'} note={fitNote(g, me, p)} />
  if (counting || (g.phase === 'wheel' && count > 0)) return (
    <>
      <main class="stage">
        {ticket}
        <Replaces g={g} me={me} send={send} />
        <div class="countdown" role="status">
          {count <= 3 ? <><b key={count}>{Math.max(1, count)}</b><span>{nail ? 'Get ready to press' : 'Get ready to bid'}</span></> : <span class="soon">{nail ? `Starts at ${money(r.startPrice)}` : `Bidding starts at ${money(r.startPrice)}`}</span>}
        </div>
      </main>
      <footer class="dock"><MoneyLine g={g} me={me} /></footer>
    </>
  )
  return nail ? <Nail {...t} me={me} ticket={ticket} /> : <Classic {...t} me={me} ticket={ticket} />
}

/** Why this person cannot take part in this round at all. */
function blocked(g: GameView, me: Manager | undefined): string {
  if (!me) return 'You are watching.'
  const at = signingAt(me, g.round!.slot)
  if (!at && g.round!.only && !g.round!.only.includes(me.id)) return 'You did not go for him.'
  if (at && at.how === 'squad' && !isPlace(g.round!.slot)) return `You kept your ${slotWord(g.round!.slot)}.`
  if (at && at.how !== 'squad') return `You already signed ${aSlot(g.round!.slot)}.`
  return ''
}
/** Who would go if this person won the lot. */
function Replaces({ g, me, send }: { g: GameView; me: Manager | undefined; send: Play['send'] }) {
  const open = useContext(OpenPlayer)
  const slot = g.round!.slot, at = me && signingAt(me, slot)
  if (!me || !at || at.how !== 'squad') return null
  const p = playerById(g, at.playerId)
  const seat = home(g, { ...me, keep: true }, slot), stays = me.keep && seat, stands = g.round!.leaderId === me.id || g.round!.sealedIn.includes(me.id)
  return (
    <div class="replacing">
      <button type="button" class="replaces" onClick={() => open(p.id)}><Shirt colors={p.colors} club={p.club} label={labelOf(p)} size={24} />Replaces {p.name}, {stays ? 'who goes to your bench' : `you get ${money(lateOffer(p, g.settings))} back`}</button>
      {seat && !stands && <button type="button" class="link" onClick={() => send({ t: 'act', action: { type: 'keep', on: !me.keep } })}>{stays ? 'Trade him instead' : 'Bench him instead'}</button>}
    </div>
  )
}
function MoneyLine({ g, me, why }: { g: GameView; me: Manager | undefined; why?: string }) {
  if (!me) return <div class="moneyline"><span class="grow">You are watching.</span><Reactions /></div>
  const no = why ?? blocked(g, me)
  return (
    <div class="moneyline">
      <span>You have <b>{cash(me.money)}</b></span>
      {no ? <span class="no grow">{no}</span> : <span class="grow right">Your limit <b>{money(g.limits[me.id] ?? 0)}</b></span>}
      <Reactions />
    </div>
  )
}

function WheelView({ g, room, elapsed }: A & { elapsed: number }) {
  const r = g.round!
  const slots = wheelOf(g), i = slots.indexOf(r.slot)
  const k = reducedMotion() ? 1 : Math.min(1, elapsed / 2800)
  const landed = k === 1
  return (
    <>
      <main class="stage wheelstage">
        <h2 class="wheelhead" aria-live="polite">{landed ? `Next, ${aSlot(r.slot)}` : 'Who is next'}</h2>
        <Wheel slots={slots} at={landed ? i : Math.floor((1 - (1 - k) ** 3) * (slots.length * 5 + i + .999)) % slots.length} landed={landed} />
        <div class="who-bids">
          {g.managers.map(m => { const at = signingAt(m, r.slot); return <div key={m.id} class={at && at.how !== 'squad' ? 'has' : ''}><Paddle n={m.paddle} name={m.name} size={22} /><span>{nameOf(g, m.id, room.you)}</span><b>{!landed ? '' : !at ? 'Needs one' : at.how === 'squad' ? `Has ${playerById(g, at.playerId).name}` : 'Signed one'}</b></div> })}
        </div>
      </main>
      <footer class="dock"><MoneyLine g={g} me={g.managers.find(m => m.id === room.you)} /></footer>
    </>
  )
}
const wheelOf = (g: GameView): Slot[] => isPlace(g.round!.slot) ? [...placesFor(g.settings.bench)] : [...POSITIONS]
/** The lottery: a light runs down the strips on the board and stops. */
function Wheel({ slots, at, landed }: { slots: Slot[]; at: number; landed: boolean }) {
  return <ul class={'lottery' + (landed ? ' landed' : '')} aria-hidden="true">{slots.map((s, i) => <li key={s} class={i === at ? 'lit' : ''}><i /><b>{slotName(s)}</b></li>)}</ul>
}

type B = A & { me: Manager | undefined; ticket: preact.ComponentChildren }

const typing = (e: KeyboardEvent) => e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)
function useKeys(down: (e: KeyboardEvent) => void, up?: (e: KeyboardEvent) => void) {
  const ref = useRef({ down, up })
  ref.current = { down, up }
  useEffect(() => {
    const d = (e: KeyboardEvent) => { if (!typing(e)) ref.current.down(e) }, u = (e: KeyboardEvent) => ref.current.up?.(e)
    addEventListener('keydown', d); addEventListener('keyup', u)
    return () => { removeEventListener('keydown', d); removeEventListener('keyup', u) }
  }, [])
}

function Classic({ g, room, send, now, me, ticket }: B) {
  const r = g.round!
  const at = g.pausedAt ?? now()
  const left = Math.max(0, r.endsAt - at)
  const clockMs = Math.min(g.settings.bidSec * 1000, isPlace(r.slot) ? BENCH_BID : Infinity), total = Math.max(left, r.sealed ? Math.min(20_000, clockMs) : clockMs)
  const call = r.sealed ? '' : r.leaderId && left < 2500 ? 'At the buzzer' : r.leaderId && left < 5000 ? 'Clock is running out' : ''
  const least = leastBid(r)
  const limit = me ? g.limits[me.id] ?? 0 : 0
  const [picked, setPicked] = useState(0)
  const base = r.sealed ? r.startPrice : least
  const amount = Math.min(Math.max(picked || (r.sealed ? base : least + STEP), base), Math.max(limit, base))

  const no = blocked(g, me)
  const passed = !!me && r.passed.includes(me.id)
  const lead = !!me && r.leaderId === me.id
  const sealedIn = !!me && r.sealedIn.includes(me.id)
  const paused = g.pausedAt !== null
  const bidWhy = no || (limit < base ? `Above your limit of ${money(limit)}.` : lead ? 'You lead. Wait for a rival.' : '')
  const canBid = (x: number) => !paused && !bidWhy && !sealedIn && x <= limit && x >= base
  const bid = (x: number) => { if (canBid(x)) { send({ t: 'act', action: { type: 'bid', amount: x } }); setPicked(0) } }
  const canPass = !paused && !no && !lead && !passed && !sealedIn
  const pass = () => { if (canPass) send({ t: 'act', action: { type: 'pass' } }) }
  /** Two, four or ten more than the last bid. */
  const quick = [0, 2, 8].map(x => least + x)
  useKeys(e => {
    if (r.sealed) { if (e.key.toLowerCase() === 'p') pass(); return }
    const i = ['1', '2', '3'].indexOf(e.key)
    if (i >= 0 && !e.repeat) bid(quick[i]!)
    else if (e.key.toLowerCase() === 'p') pass()
  })

  const [added, setAdded] = useState(0)
  const end = useRef({ n: r.number, e: r.endsAt, paused: g.pausedAt })
  useEffect(() => {
    const was = end.current
    if (was.n === r.number && r.endsAt > was.e && was.paused === null && !paused) setAdded(a => a + 1)
    end.current = { n: r.number, e: r.endsAt, paused: g.pausedAt }
  }, [r.endsAt, r.number, g.pausedAt])
  useEffect(() => {
    if (!added) return
    const t = setTimeout(() => setAdded(0), 1800)
    return () => clearTimeout(t)
  }, [added])
  useEffect(() => { if (r.leaderId) { play('bid'); say(`${nameOf(g, r.leaderId, null)}, ${r.price} million.`) } }, [r.price, r.leaderId])
  useEffect(() => { if (call) say(call) }, [call])
  const secs = Math.ceil(left / 1000)
  // Two managers who keep raising each other: the clock ticks twice as fast.
  const last = r.sealed ? [] : r.bids.slice(-4).map(b => b.managerId), war = last.length === 4 && new Set(last).size === 2 && last.every((id, i) => !i || id !== last[i - 1])
  const beat = Math.ceil(left / (war ? 500 : 1000))
  useEffect(() => { if ((war ? left < 10_000 : secs <= 5) && left > 0 && !paused) tickSound(.3 + Math.max(0, 5 - secs) / 10) }, [beat])
  useEffect(() => { if (war) say('Bidding war.') }, [war])

  const leader = g.managers.find(m => m.id === r.leaderId)
  const secsNow = <b class="secs" role="timer" aria-label="Seconds left"><Led text={clock(left)} /></b>
  return (
    <>
      <main class="stage">
        {ticket}
        <Replaces g={g} me={me} send={send} />
        <div class={'board' + (left < 5000 ? ' low' : '')}>
          {r.sealed ? (
            <div class="sealed">
              <h2>One secret bid each</h2>
              <p>Lowest bid {money(r.startPrice)}. The higher bid wins when both are in.</p>
              <div class="who-bids">{g.managers.filter(m => (signingAt(m, r.slot)?.how ?? 'squad') === 'squad').map(m => <div key={m.id}><Paddle n={m.paddle} name={m.name} size={22} /><span>{nameOf(g, m.id, room.you)}</span><b>{r.sealedIn.includes(m.id) ? 'Bid in' : r.passed.includes(m.id) ? 'Passed' : 'Thinking…'}</b></div>)}</div>
            </div>
          ) : (
            <div class="price-row" aria-live="polite">
              {leader && <Paddle n={leader.paddle} name={leader.name} size={52} />}
              <div class="grow">
                <div class="lead">{leader ? (leader.id === room.you ? 'You lead at' : `${leader.name} leads at`) : 'Who opens at'}</div>
                <div class="price"><Plates m={r.price} /></div>
              </div>
              {secsNow}
            </div>
          )}
          <div class="bar"><div style={{ width: `${Math.min(100, left / total * 100)}%` }} /></div>
          <div class="clockrow">
            <b class={'call' + (call ? ' hammer' : war ? ' hammer war' : '')} role="status">{call || (war ? `Bidding war: ${[...new Set(last)].map(id => nameOf(g, id, room.you)).join(' and ')}` : r.passed.length ? `${plural(r.passed.length, 'manager')} passed` : '')}</b>
            {added > 0 && <span class="plus" key={added}>+5 s</span>}
            {r.sealed && secsNow}
          </div>
        </div>
      </main>
      <footer class="dock">
        <MoneyLine g={g} me={me} why={no || (passed ? 'You passed. Bid to come back.' : bidWhy) || undefined} />
        {me && (r.sealed && sealedIn ? <p class="secret" role="status">Your secret bid is in{r.mySealed !== undefined ? `: ${money(r.mySealed)}` : ''}.</p> : <>
          {!r.sealed && <div class="quick">{quick.map((x, i) => (
            <button type="button" key={i} class={'btn ' + (i ? 'felt' : 'yellow')} disabled={!canBid(x)} title={bidWhy || (x > limit ? `Above your limit of ${money(limit)}` : '')} onClick={() => bid(x)}>
              <b>{money(x)}</b><small>{leader ? `+${x - r.price}` : x === least ? 'Open' : `+${x - least}`}</small>
            </button>
          ))}</div>}
          <div class="stepper">
            <button type="button" class="btn line" aria-label="Lower by 2" disabled={!!bidWhy || amount <= base} onClick={() => setPicked(amount - STEP)}><Icon name="minus" /></button>
            <button type="button" class={'btn grow ' + (r.sealed ? 'yellow' : 'line')} disabled={!canBid(amount)} onClick={() => bid(amount)}>{r.sealed ? `Send ${money(amount)} in secret` : `Bid ${money(amount)}`}</button>
            <button type="button" class="btn line" aria-label="Raise by 2" disabled={!!bidWhy || amount + STEP > limit} onClick={() => setPicked(amount + STEP)}><Icon name="plus" /></button>
            <button type="button" class="btn line pass" disabled={!canPass} onClick={pass}>{passed ? 'Passed' : 'Pass'}</button>
          </div>
        </>)}
      </footer>
    </>
  )
}

function Nail({ g, send, now, me, ticket, errors }: B) {
  const r = g.round!
  const at = g.pausedAt ?? now()
  const price = fallingPrice(r, at)
  const heat = r.startPrice > r.floor ? (r.startPrice - price) / (r.startPrice - r.floor) : 1
  const atFloor = price <= r.floor
  const [pressed, setPressed] = useState(false)
  const [holding, setHolding] = useState(false)
  useEffect(() => { setPressed(false) }, [errors, r.number])
  const limit = me ? g.limits[me.id] ?? 0 : 0
  const no = blocked(g, me) || (price > limit ? `Above your limit of ${money(limit)}. Wait for the price to fall.` : '')
  const can = !no && !pressed && g.pausedAt === null
  const claim = () => { if (!can) return; setPressed(true); send({ t: 'act', action: { type: 'claim' } }) }

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef(claim)
  latest.current = claim
  const down = () => {
    if (!can) return
    if (g.settings.tap !== 'hold') return latest.current()
    setHolding(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { setHolding(false); latest.current() }, 150)
  }
  const up = () => { clearTimeout(timer.current); setHolding(false) }
  useEffect(() => () => clearTimeout(timer.current), [])
  useKeys(e => { if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) down() } }, e => { if (e.code === 'Space') { e.preventDefault(); up() } })
  useEffect(() => { if (g.pausedAt === null) tickSound(heat) }, [price])
  useEffect(() => { if (atFloor) say(`${r.floor} million. Last chance.`) }, [atFloor])

  const shake = heat > .75 && !reducedMotion() && g.pausedAt === null
  return (
    <>
      <main class="stage">
        {ticket}
        <Replaces g={g} me={me} send={send} />
        <div class={'board fall' + (heat > .66 ? ' hot' : '')}>
          <div class="lead">{atFloor ? 'As low as it goes. Press, or somebody is made to take him.' : `Down from ${money(r.startPrice)}`}</div>
          <div class={'price' + (shake ? ' shake' : '')} role="timer" aria-label="Price now"><Plates m={price} /></div>
          <div class="bar"><div style={{ width: `${(1 - heat) * 100}%` }} /></div>
          <div class="floorline"><span>Floor {money(r.floor)}</span>{atFloor && <b>{clock(r.endsAt - at)} s</b>}</div>
        </div>
      </main>
      <footer class="dock">
        <MoneyLine g={g} me={me} why={no || undefined} />
        {me && <button type="button" class={'buy' + (holding ? ' holding' : '')} disabled={!can && !pressed} aria-disabled={pressed}
          onPointerDown={e => { if (e.button === 0) down() }} onPointerUp={up} onPointerLeave={up} onPointerCancel={up}
          onKeyDown={e => { if (e.key === 'Enter' && !e.repeat) claim() }} onContextMenu={e => e.preventDefault()}>
          <b>{pressed ? 'Pressed' : 'Buy'}</b>
          <small>{pressed ? 'Waiting for the horn' : no ? 'Not now' : g.settings.tap === 'hold' ? `Hold to pay ${money(price)}` : `Pay ${money(price)}`}</small>
        </button>}
      </footer>
    </>
  )
}

export function verdict(price: number, fair: number): { text: string; tone: string; short: string } {
  const d = price - fair
  if (Math.abs(d) <= Math.max(2, fair * .08)) return { text: 'About what he is worth.', tone: 'ok', short: 'Fair price' }
  return d > 0 ? { text: `${money(d)} over his worth.`, tone: 'over', short: 'Overpaid' } : { text: `${money(-d)} under his worth.`, tone: 'under', short: 'A steal' }
}

function Sold({ g, room, now }: A) {
  const r = g.round!, res = r.result!
  useTicker(50)
  const p = playerById(g, r.playerId), buyer = g.managers.find(m => m.id === res.managerId)
  const you = !!buyer && buyer.id === room.you
  const v = p.fair !== undefined ? verdict(res.price, p.fair) : null
  const lasts = res.lasts ?? []
  const gone = res.replaced && playerById(g, res.replaced.playerId)
  const open = useContext(OpenPlayer)
  const rival = res.runnerUpId ? g.managers.find(m => m.id === res.runnerUpId) : undefined
  useEffect(() => { if (buyer) { const late = g.settings.mode === 'classic' && !r.sealed && !r.only?.length; if (late) play('horn'); setTimeout(() => play('hammer'), late ? 420 : 0); say(`Signed by ${buyer.name} for ${res.price} million.`) } else say('Not signed.') }, [r.number])
  const next = g.until !== null ? Math.max(0, g.until - (g.pausedAt ?? now())) : null
  // First the hammer, then a breath, then what he is really worth.
  const since = next === null ? SOLD : SOLD - next, k = reducedMotion() ? Number(since > 1000) : Math.min(1, Math.max(0, (since - 1000) / 900)), told = k >= 1
  const hot = !!v && !!buyer && res.how === 'won'
  useEffect(() => { if (told && hot) play('reveal') }, [told])
  const taker = (id: string) => g.managers.find(m => m.id === id)!
  return (
    <>
      <main class="stage sold">
        <Ticket p={p} head={lotOf(g).text} stamp={!!buyer} />
        {buyer ? <div class="price-row">
          <Paddle n={buyer.paddle} name={buyer.name} size={46} />
          <div class="grow">
            <div class="lead">{res.how === 'floor' ? `Nobody pressed. ${you ? 'You take' : `${buyer.name} takes`} him for` : you ? 'You pay' : `${buyer.name} pays`}</div>
            <div class="price"><Plates m={res.price} /></div>
          </div>
        </div> : <p class="verdict">Nobody signed him. He flies home.</p>}
        {hot && <div class={'worth ' + (told ? v.tone : 'wait')} role="status">
          <span class="price small"><Plates m={k ? Math.round(p.fair! * (1 - (1 - k) ** 3)) : 0} /></span>
          <span class="grow"><b>{told ? v.short : 'What is he worth?'}</b>{told && <span>{v.text}</span>}</span>
        </div>}
        {buyer && p.gem && <p class="gem"><b>Hidden gem</b> {gemText(p.gem)}</p>}
        {buyer && gone && <button type="button" class="leaves" onClick={() => open(gone.id)}><Shirt colors={gone.colors} club={gone.club} label={labelOf(gone)} size={32} /><span>{gone.name} {res.replaced!.place ? 'sits on the bench now.' : <>makes room. {you ? 'You get' : `${buyer.name} gets`} {money(res.replaced!.price)} back.</>}</span></button>}
        {rival && buyer && res.wonByMs !== undefined && (
          <div class="replay">
            <div class="row between"><b>Instant replay</b><b>Won by {res.wonByMs} ms</b></div>
            <div class="line">
              <span style={{ left: '12%' }}><Paddle n={buyer.paddle} name={buyer.name} size={28} /></span>
              <span style={{ left: `${Math.min(84, 24 + res.wonByMs / 25)}%` }}><Paddle n={rival.paddle} name={rival.name} size={28} /></span>
            </div>
          </div>
        )}
        {lasts.length === 1 && (
          <div class="lastbox">
            <h2>{taker(lasts[0]!.managerId).id === room.you ? 'You take' : `${taker(lasts[0]!.managerId).name} takes`} the last option for {money(lasts[0]!.price)}</h2>
            <Ticket p={playerById(g, lasts[0]!.playerId)} head="Not auctioned" />
          </div>
        )}
        {lasts.length > 1 && (
          <div class="lastbox">
            <h2>Last options, {money(lasts[0]!.price)} each</h2>
            <ul class="rows">{lasts.map(l => <li key={l.playerId}><PlayerRow p={playerById(g, l.playerId)} end={taker(l.managerId).id === room.you ? 'You' : taker(l.managerId).name} /></li>)}</ul>
          </div>
        )}
      </main>
      <footer class="dock">
        <div class="moneyline"><span class="grow">{buyer ? buyer.money === null ? 'Budgets are secret' : `${you ? 'You have' : `${buyer.name} has`} ${money(buyer.money)} left` : 'No money changes hands'}</span><span role="status">{next !== null && `Rosters in ${clock(next)}`}</span><Reactions /></div>
      </footer>
    </>
  )
}
