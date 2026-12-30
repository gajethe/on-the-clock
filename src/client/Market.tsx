// The two screens of a team story before the auction: the cards, then the trading rounds.
import { useEffect, useRef, useState } from 'preact/hooks'
import { mustSell, onSale, preview } from '../shared/game'
import { isPlace, POSITIONS, type Card, type Position, type PublicPlayer, type Slot, type ViewManager as Manager } from '../shared/types'
import { offerFor } from '../shared/value'
import { Face, formWord, Paddle, slotName, Ticket } from './art'
import { PlayerRow, seasonLine } from './catalogue'
import { Reactions, type Play } from './Game'
import { Skip, Left } from './End'
import { Icon } from './icons'
import { money, reducedMotion, slotWord, useCount } from './lib'
import { Board, withClubs, myTeamFirst, nameOf, playerById, shortName } from './pitch'
import { play } from './sound'

// ---------- cards ----------
/** The cards dealt just now. */
function dealt(g: Play['g'], m: Manager): Card[] {
  return m.cards.filter(c => g.fresh.includes(c.id))
}
function CardView({ c, shown }: { c: Card; shown: boolean }) {
  const tone = c.money > 0 || c.bonus ? 'good' : c.money < 0 ? 'bad' : ''
  const kind = c.kind === 'money' ? 'Finance card' : 'Front office card'
  return (
    <article class={'gcard' + (shown ? ' up' : ' down') + ' ' + tone + (c.kind === 'money' ? '' : ' board')}>
      {shown ? <>
        <small>{kind}</small>
        <h3>{c.title}</h3>
        <p>{c.text}</p>
        <b class="effect">{c.effect}</b>
      </> : <small>{kind}, face down</small>}
    </article>
  )
}

function Account({ g, m, me, shown, cards }: { g: Play['g']; m: Manager; me: string | null; shown: number; cards: Card[] }) {
  const to = (m.money ?? 0) - cards.slice(shown).reduce((sum, c) => sum + c.money, 0)
  const v = useCount(to)
  return (
    <div class="account">
      <Paddle n={m.paddle} name={m.name} size={24} />
      <h2 class="grow">{nameOf(g, m.id, me)}{m.club && <span class="muted"> {m.club}</span>}</h2>
      {m.money === null ? <span class="muted">Budget hidden</span> : <b class={v < 0 ? 'debt' : ''} aria-label={`Account ${money(m.money)}`}>{money(v)}</b>}
    </div>
  )
}

export function Cards(t: Play) {
  const { g, room } = t
  const [shown, setShown] = useState(() => reducedMotion() ? 2 : 0)
  useEffect(() => {
    if (shown >= 2) return
    const i = setTimeout(() => { setShown(shown + 1); play('bid') }, shown ? 1700 : 600)
    return () => clearTimeout(i)
  }, [shown])
  const list = myTeamFirst(g, room.you)
  return (
    <>
      <main class="stage cards">
        <div class="row between"><p>{g.sale || g.stage !== 'setup' ? 'The accountant has an envelope.' : withClubs(g) ? 'Word from the front office, before anybody is traded.' : 'Before anybody buys anything.'}</p><Left {...t} /></div>
        <div class="table">
          {list.map((m, i) => {
            const cards = dealt(g, m)
            return (
              <section key={m.id} class={i === 0 ? 'hand mine' : 'hand'} aria-label={`Cards of ${m.name}`}>
                <Account g={g} m={m} me={room.you} shown={shown} cards={cards} />
                <div class="pair">{cards.map((c, n) => <CardView key={c.id} c={c} shown={shown > n} />)}
                  {!cards.length && <p class="muted">No envelope this time.</p>}</div>
              </section>
            )
          })}
        </div>
      </main>
      <footer class="dock"><Skip {...t} label={g.sale || g.stage !== 'setup' ? 'Carry on' : 'Seen it'} /></footer>
    </>
  )
}

// ---------- the selling rounds ----------
const LINES: Record<string, string> = { BGU: 'guards', BWI: 'wings', BBI: 'bigs' }
const BLIND = 'One of your own bench who plays here. You are not told who.'
const spare = (s: Slot) => `Your spare ${LINES[s]}`

/** What everybody chose, shown to all at the same moment. */
function Choices({ g, me }: { g: Play['g']; me: string | null }) {
  const done = g.sale!.done, order = myTeamFirst(g, me)
  return (
    <ul class="outcomes">
      {order.map(m => {
        const x = done.find(d => d.managerId === m.id)
        if (!x) return null
        const rows = [
          ...x.sold.map(s => ({ id: s.playerId, word: 'Traded', end: money(s.price), out: true })),
          ...(x.use ? [{ id: x.use, word: 'Steps in from the bench', end: '', out: false }] : []),
          ...x.kept.map(id => ({ id, word: m.locked.includes(id) ? 'Stays, he cannot be traded' : 'Stays', end: '', out: false })),
        ]
        const open = !isPlace(g.sale!.slot) && !m.team[g.sale!.slot]
        return (
          <li key={m.id}>
            <div class="who-chose"><Paddle n={m.paddle} name={m.name} size={24} /><h3 class="grow">{nameOf(g, m.id, me)}{m.club && <span class="muted"> {m.club}</span>}</h3></div>
            <ul class="rows">
              {rows.map(r => <li key={r.id} class={r.out ? 'out' : ''}><PlayerRow p={playerById(g, r.id)} sub={r.word} end={r.end || undefined} /></li>)}
              {(open || !rows.length) && <li class="hidden muted">{open ? 'The place is open.' : 'Nobody on the bench here.'}</li>}
            </ul>
          </li>
        )
      })}
    </ul>
  )
}

/** Who is on offer for this place, shown with the choices before the bidding starts. */
function Offers({ g, me, send }: { g: Play['g']; me: string | null; send: Play['send'] }) {
  const { slot, lots } = g.sale!
  if (isPlace(slot)) return null
  const buyers = g.managers.filter(m => !m.team[slot]), nail = g.settings.mode === 'nailbiter'
  if (!buyers.length) return <p class="muted">Nobody has this place open, so nobody buys.</p>
  if (!lots.length) return <p>Nobody can pay for a new {slotWord(slot)} now. {g.sale!.call ? 'Somebody from the G League plays there.' : 'The place stays open until the last call.'}</p>
  const who = buyers.map(m => m.id === me ? 'you' : m.name), names = who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who.at(-1)}` : who[0]!
  const mine = !!me && g.sale!.picking && buyers.some(m => m.id === me) && !g.sale!.out.includes(me), pick = me ? g.sale!.picks[me] : undefined, limit = me ? g.limits[me] ?? 0 : 0
  const facts = (p: ReturnType<typeof playerById>) => [p.club, p.age && `${p.age}`, p.value !== undefined && `worth ${money(p.value)}`, p.form && p.form !== 'steady' && formWord(p.form).toLowerCase(), seasonLine(p), p.dear && 'his team does not want to let him go'].filter(Boolean).join(' · ')
  const go = (playerId: string | null) => send({ t: 'act', action: { type: 'pick', playerId } })
  void nail
  if (mine) return (
    <section class="offers">
      <h3>Pick one</h3>
      <p class="muted">In secret, like the others. If you are the only one who picks him, he is yours for this price. If somebody else picks him too, you bid against each other.</p>
      <div class="picks" role="radiogroup" aria-label="Who do you go for">
        {lots.map(id => { const p = playerById(g, id), low = p.low ?? p.start ?? 0; return <Pick key={id} on={pick === id} off={low > limit} title={p.name ?? ''} sub={low > limit ? `${facts(p)} · above your limit` : facts(p)} end={money(low)} onClick={() => go(id)} /> })}
        <Pick on={pick === null} title="None of them" sub={g.sale!.call ? 'Somebody from the G League plays there.' : 'The place stays open until the last call.'} onClick={() => go(null)} />
      </div>
    </section>
  )
  return (
    <section class="offers">
      <h3>On offer</h3>
      <p class="muted">{g.sale!.picking ? `For ${names}. Each picks one in secret. The same pick means a bidding war.` : 'Picked.'}</p>
      <ul class="rows">{lots.map(id => { const p = playerById(g, id); return <li key={id}><PlayerRow p={p} sub={facts(p)} end={money(p.low ?? p.start ?? 0)} /></li> })}</ul>
    </section>
  )
}

/** The big button while the options are on the table. */
function pickLabel(g: Play['g'], me: string): string {
  const sale = g.sale!, id = sale.picks[me]
  if (!sale.picking || isPlace(sale.slot) || g.managers.find(m => m.id === me)?.team[sale.slot] || sale.out.includes(me)) return 'Next'
  return id ? `Go for ${shortName(playerById(g, id).name ?? '')}` : 'None of them'
}
function Pick({ on, off, title, sub, end, onClick }: { on: boolean; off?: boolean; title: string; sub: string; end?: string; onClick: () => void }) {
  return (
    <button type="button" class="pick" role="radio" aria-checked={on} disabled={off} onClick={onClick}>
      <span class="dot" aria-hidden="true" />
      <span class="grow"><b>{title}</b><span class="muted">{sub}</span></span>
      {end && <span class="end">{end}</span>}
    </button>
  )
}

export function Market(t: Play & { wide: boolean }) {
  const { g, room, send, wide } = t
  const sale = g.sale!, { slot } = sale, bench = isPlace(slot)
  const m = g.managers.find(x => x.id === room.you)
  const picker = !!m && sale.picking && !bench && !m.team[slot as Position] && !sale.out.includes(m.id)
  const top = useRef<HTMLElement>(null)
  useEffect(() => { play(sale.open ? 'bid' : 'sold'); top.current?.scrollTo(0, 0) }, [slot, sale.open])

  const nth = sale.call ? 'Last call' : bench ? 'Bench' : `Position ${sale.past.length + 1} of ${POSITIONS.length}`
  const what = bench ? `Spare ${LINES[slot]}` : slotName(slot)
  const head = <div class="round-head"><div class="grow"><p class="muted">{sale.open ? nth : sale.call ? 'Last call for an open place' : `${nth}, everybody has chosen`}</p><h2>{what}</h2></div><Left {...t} /></div>

  if (!m || (!sale.open && !wide)) return (
    <>
      <main class="stage paper market" ref={top}>
        {head}
        {sale.open ? <p>The managers decide in secret who stays. You see it here when all have chosen.</p> : (picker ? <><Offers g={g} me={room.you} send={send} />{!sale.call && <Choices g={g} me={room.you} />}</> : <>{!sale.call && <Choices g={g} me={room.you} />}<Offers g={g} me={room.you} send={send} /></>)}
      </main>
      <footer class="dock">{m ? <Skip {...t} label={pickLabel(g, m.id)} own /> : <div class="dockline"><p class="why grow">You are watching.</p><Reactions /></div>}</footer>
    </>
  )

  const after = preview(g, m), mine = onSale(g, m), his = bench ? undefined : mine[0], cover = !bench && !!m.cover[slot]
  const selling = m.plan.sell, using = m.plan.use.length > 0
  const short = Math.max(0, after.need - after.money), left = Math.max(0, m.maxSales - selling.length)
  const price = (id: string) => offerFor(playerById(g, id), g.settings)
  const forced = mustSell(g, m), locked = !!his && m.locked.includes(his), full = m.maxSales < 1
  const facts = (id: string) => { const p = playerById(g, id); return [p.age && `${p.age}`, p.position ?? p.slot, p.value !== undefined && `worth ${money(p.value)}`].filter(Boolean).join(' · ') }
  const decide = (sell: boolean, use: boolean) => send({ t: 'act', action: { type: 'decide', sell, use } })
  const mark = (s: Position) => {
    const id = m.team[s]?.playerId
    if (s === slot && using) return { line: 'Bench steps in', tone: 'in' as const }
    if (!id) return s === slot && sale.open ? { line: 'This one' } : {}
    if (s === slot && sale.open) return selling.includes(id) ? { id, line: `Trade ${money(price(id))}`, tone: 'sell' as const } : { id, line: 'This one', tone: 'new' as const }
    return m.locked.includes(id) ? { id, line: 'Locked', tone: 'locked' as const } : { id }
  }

  const ledger = (
    <div class="ledger" role="status">
      <div class="sum"><span>{selling.length ? 'After this trade' : 'Your money'}</span><b class={after.money < 0 ? 'debt' : ''}>{money(after.money)}</b></div>
      <dl>
        <div><dd>{after.open.length}</dd><dt>places open</dt></div>
        <div class={after.toGo ? 'must' : ''}><dd>{after.toGo}</dd><dt>must still go</dt></div>
        <div><dd>{left}</dd><dt>more you may trade</dt></div>
      </dl>
      {short > 0 && <p class="alarm">You are {money(short)} short. What is missing at the end, the league trades for you.</p>}
    </div>
  )
  const choice = (
    <div class="picks" role="radiogroup" aria-label={his ? `Keep or trade ${playerById(g, his).name}` : 'Who plays here'}>
      {his ? <>
        <Pick on={!selling.length} off={forced} title="Keep him" sub={forced ? 'He has to go, or you trade too few.' : locked ? 'He cannot be traded.' : full ? 'You have traded as many as you may.' : 'He stays in your team.'} onClick={() => decide(false, false)} />
        {!locked && !full && <Pick on={selling.length > 0 && !using} title="Trade him and sign a new one" sub="His place is open. Right after, you see who is on offer." end={money(price(his))} onClick={() => decide(true, false)} />}
        {!locked && !full && cover && <Pick on={using} title="Trade him, the bench steps in" sub={BLIND} end={money(price(his))} onClick={() => decide(true, true)} />}
      </> : cover ? <>
        <Pick on={!using} title="Leave the place open" sub="Right after, you see who is on offer." onClick={() => decide(false, false)} />
        <Pick on={using} title="The bench steps in" sub={BLIND} onClick={() => decide(false, true)} />
      </> : <p>You have nobody for this place. Right after, you see who is on offer.</p>}
    </div>
  )
  const spares = (
    <ul class="rows bench">
      {mine.map(id => {
        const out = selling.includes(id), shut = m.locked.includes(id), p = playerById(g, id)
        return <li key={id} class={out ? 'out' : ''}>
          <PlayerRow p={p} sub={[facts(id), seasonLine(p)].filter(Boolean).join(' · ')} />
          {shut ? <span class="end muted"><Icon name="lock" size={14} /> Locked</span>
            : <button type="button" class={'btn small ' + (out ? 'solid' : 'line')} aria-pressed={out} disabled={!out && !left} aria-label={`Trade ${p.name} for ${money(price(id))}`} onClick={() => send({ t: 'act', action: { type: 'sell', playerId: id, on: !out } })}>{out ? 'Going' : 'Trade'} {money(price(id))}</button>}
        </li>
      })}
      {!mine.length && <li class="hidden muted">You have none.</li>}
    </ul>
  )
  const team = (
    <div class="window-pitch">
      <h2>{m.club}</h2>
      <Board g={g} label="Your team" mark={mark} />
    </div>
  )
  return (
    <>
      <main class="stage paper market" ref={top}>
        {!wide && head}
        <div class="window">
          {wide && team}
          <div class="window-side">
            {wide && head}
            {!sale.open ? (picker ? <><Offers g={g} me={room.you} send={send} />{!sale.call && <Choices g={g} me={room.you} />}</> : <>{!sale.call && <Choices g={g} me={room.you} />}<Offers g={g} me={room.you} send={send} /></>) : <>{bench ? <>
              <h3>{spare(slot)}</h3>
              {spares}
              <p class="muted">{g.settings.bench ? `The best who stay take your ${g.settings.bench} places on the bench.${after.bench ? ` ${after.bench} would be empty.` : ''}` : 'There is no bench in this game, so nobody here will play.'}</p>
            </> : <>{his && <Ticket p={playerById(g, his)} head="Your player" />}{choice}</>}
            {ledger}
            <p class="muted">Nobody sees your choice until all have chosen. Who can be signed for this place is shown after that.</p></>}
          </div>
          {!wide && team}
        </div>
      </main>
      <footer class="dock"><Skip {...t} label={!sale.open ? pickLabel(g, m.id) : bench ? 'That is my bench' : using ? 'Bench steps in' : selling.length ? 'Trade him' : his ? 'Keep him' : 'Leave it open'} own /></footer>
    </>
  )
}
