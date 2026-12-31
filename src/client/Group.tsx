// The friends' history: who won what, over all the games of one group.
import { useEffect, useState } from 'preact/hooks'
import { friendsOf, GROUP_CODE, recordsOf, winsText, type GroupView, type Moment, type PastGame, type PastPlayer } from '../shared/history'
import type { ClientMsg, RoomView } from '../shared/types'
import { Paddle } from './art'
import { Icon } from './icons'
import { forgetGroup, go, knowGroup, money, myGroups, plural } from './lib'
import { changeGroup, createGroup, loadGroup } from './net'

const day = (at: number, long = false) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: long ? 'long' : 'short', year: 'numeric' })
const signed = (x: number) => `${x < -.05 ? '−' : '+'}${Math.abs(x).toFixed(1)}`
const open = (e: Event, path: string) => { e.preventDefault(); go(path) }

/** On the first page: the groups this browser knows. */
export function MyGroups() {
  const list = myGroups()
  if (!list.length) return null
  return (
    <section class="block"><h2>Your history</h2>
      <ul class="rows">{list.map(g => <li key={g.code}><a class="grouplink" href={`/g/${g.code}`} onClick={e => open(e, `/g/${g.code}`)}><b class="grow">{g.name}</b><Icon name="next" /></a></li>)}</ul></section>
  )
}

/** In the lobby: which group keeps this game. */
export function GroupPanel({ room, send, isOwner }: { room: RoomView; send: (m: ClientMsg) => void; isOwner: boolean }) {
  const at = room.group
  return (
    <section class="block" aria-label="History">
      <h2>History</h2>
      {at ? <div class="rule"><div class="grow"><b>{at.name}</b><span class="muted">This game is kept with your other games.</span></div>
        {at.code && <a class="btn line small" href={`/g/${at.code}`} target="_blank" rel="noopener">See it</a>}
        {isOwner && <button type="button" class="ib" aria-label={`Do not keep it in ${at.name}`} onClick={() => send({ t: 'group', code: null })}><Icon name="close" /></button>}</div>
        : isOwner ? <PickGroup send={send} /> : <p class="muted">This game is not kept. The room owner can pick a group of friends for it.</p>}
      <Know at={at} />
    </section>
  )
}
/** Everybody with a seat remembers the group, so its page is on his first page too. */
function Know({ at }: { at: RoomView['group'] }) {
  useEffect(() => { if (at?.code) knowGroup({ code: at.code, name: at.name }) }, [at?.code])
  return null
}
function PickGroup({ send }: { send: (m: ClientMsg) => void }) {
  const [name, setName] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const list = myGroups(), typed = name.trim(), code = typed.toUpperCase().replace(/[\s-]/g, ''), isCode = GROUP_CODE.test(code) && typed === typed.toUpperCase()
  const add = async () => {
    if (!typed) return
    if (isCode) { setName(''); return send({ t: 'group', code }) }
    setBusy(true); setError('')
    const r = await createGroup(typed)
    setBusy(false)
    if ('error' in r) return setError(r.error)
    knowGroup({ ...r, mine: true }); send({ t: 'group', code: r.code })
  }
  return (
    <>
      <p class="muted">Keep the results of your group: titles, best buys and every game. Only the names you type and the results are saved.</p>
      {list.length > 0 && <div class="seg" role="group" aria-label="Your groups">{list.map(g => <button type="button" key={g.code} onClick={() => send({ t: 'group', code: g.code })}>{g.name}</button>)}</div>}
      <form class="row nowrap" onSubmit={e => { e.preventDefault(); void add() }}>
        <input class="grow" aria-label="New group, or the code of one" value={name} maxLength={24} autocomplete="off" placeholder="Name a new group, or type a code" onInput={e => setName(e.currentTarget.value)} />
        <button type="submit" class="btn line" disabled={!typed || busy}>{isCode ? 'Use' : 'Create'}</button>
      </form>
      {error && <p class="warn" role="alert">{error}</p>}
    </>
  )
}

/** On the result page. */
export function Kept({ room, send, isOwner }: { room: RoomView; send: (m: ClientMsg) => void; isOwner: boolean }) {
  const at = room.group, people = room.game!.managers.some(m => !m.bot)
  if (at) return <p class="kept" role="status"><Know at={at} />{room.kept ? <>Kept in the history of {at.code ? <a href={`/g/${at.code}`} target="_blank" rel="noopener">{at.name}</a> : <b>{at.name}</b>}.</> : `Saving it for ${at.name}…`}</p>
  if (!isOwner || !people) return null
  return <details class="rules keepit"><summary><span class="grow"><h2>Keep this result</h2><span class="muted">In the history of your group</span></span><Icon name="down" /></summary><PickGroup send={send} /></details>
}

// ---------- the page of a group ----------
export function Group({ code }: { code: string }) {
  const [view, setView] = useState<GroupView | null | { error: string } | undefined>(undefined), [copied, setCopied] = useState(false)
  const load = () => { setView(undefined); void loadGroup(code).then(v => { setView(v); if (v === null) forgetGroup(code); else if (!('error' in v)) knowGroup({ code, name: v.name }) }) }
  useEffect(load, [code])
  if (view === undefined) return <main class="center"><p role="status">Loading the history…</p></main>
  if (view === null || 'error' in view) return (
    <main class="center"><h1>{view ? 'No connection' : 'No such group'}</h1><p>{view ? view.error : 'The code is wrong, or the group was deleted.'}</p>
      {view && <button type="button" class="btn line" onClick={load}>Try again</button>}<button type="button" class="btn yellow big" onClick={() => go('/')}>Back to the start</button></main>
  )
  const link = `${location.origin}/g/${code}`
  const share = async () => {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: `${view.name}, On the Clock`, url: link })
      else { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    } catch { /* closed by the user */ }
  }
  const friends = friendsOf(view.games), r = recordsOf(view.games)
  return (
    <div class="screen grouppage">
      <header class="top">
        <button type="button" class="ib" aria-label="Back to the start" onClick={() => go('/')}><Icon name="back" /></button>
        <h1 class="grow">{view.name}</h1>
        <button type="button" class="btn line small" onClick={share}><Icon name={copied ? 'check' : 'share'} size={18} /> {copied ? 'Copied' : 'Share'}</button>
      </header>
      <div class="stage">
        <p class="muted">{plural(view.games.length, 'game')} since {day(view.since, true)}. Group code <b class="code">{code}</b>. Whoever has it can see this page.</p>
        {!view.games.length ? <p>No game yet. Open a room and pick {view.name} under History, then the result lands here.</p> : <div class="lobby-cols">
          <div class="col">
            <section class="block"><h2>Titles</h2>
              <table class="honours"><thead><tr><th scope="col">Manager</th><th scope="col">Titles</th><th scope="col">Finals</th><th scope="col">Games</th><th scope="col">Average</th></tr></thead>
                <tbody>{friends.map(f => <tr key={f.name}><th scope="row">{f.name}</th><td class="big">{f.titles}</td><td>{f.finals}</td><td>{f.games}</td><td>{winsText(f.wins)}</td></tr>)}</tbody></table></section>
            <section class="block"><h2>Records</h2><ul class="rows records">
              <Rec label="Best buy" x={r.bargain} end={m => money(m.sale.price)} note={m => `worth ${money(m.sale.worth)}`} />
              <Rec label="Worst buy" x={r.overpay} end={m => money(m.sale.price)} note={m => `worth ${money(m.sale.worth)}`} />
              <Rec label="Most expensive player" x={r.dearest} end={m => money(m.sale.price)} />
              <Rec label="Longest bidding war" x={r.war} end={m => plural(m.sale.bids, 'bid')} note={m => `sold for ${money(m.sale.price)}`} />
              {r.squad && <li><span class="muted">Best squad</span><div class="recline"><b class="grow">{r.squad.team.name}</b><b>{signed(r.squad.team.net)}</b></div><span class="muted">{r.squad.team.finish}, {day(r.squad.game.at)}</span></li>}
            </ul></section>
          </div>
          <div class="col">
            <section class="block"><h2>Games</h2><ul class="rows">{view.games.map(g => <Past key={g.id} g={g} />)}</ul></section>
          </div>
        </div>}
        {myGroups().some(g => g.code === code && g.mine) && <Manage view={view} code={code} onView={setView} />}
      </div>
    </div>
  )
}
function Rec({ label, x, end, note }: { label: string; x: Moment | undefined; end: (m: Moment) => string; note?: (m: Moment) => string }) {
  if (!x) return null
  return <li><span class="muted">{label}</span><div class="recline"><b class="grow">{x.sale.name}</b><b>{end(x)}</b></div><span class="muted">{[x.sale.by, note?.(x), day(x.game.at)].filter(Boolean).join(', ')}</span></li>
}
function Past({ g }: { g: PastGame }) {
  const [champion, second] = g.teams
  return (
    <li><details class="past"><summary><span class="grow"><b>{champion!.name}</b><span class="muted">{g.final ? `Beat ${second!.name} ${g.final}` : `Ahead of ${second!.name}`}</span><span class="muted">{g.story}, {day(g.at)}</span></span><Icon name="down" /></summary>
      {g.mvp && <p>{g.mvp} was the Finals MVP.</p>}
      {g.teams.map(t => (
        <section key={t.name + t.paddle} class="pastteam">
          <div class="row nowrap"><Paddle n={t.paddle} name={t.name} size={26} /><div class="grow"><h3>{t.name}</h3><span class="muted">{[t.bot && 'Computer', t.club, t.finish].filter(Boolean).join(', ')}</span></div><div class="score"><b>{winsText(t.w)}</b><small>{signed(t.net)} rating</small></div></div>
          <Squad list={t.team.filter(p => p.slot.length < 3)} /><Squad list={t.team.filter(p => p.slot.length > 2)} bench />
        </section>
      ))}
    </details></li>
  )
}
const Squad = ({ list, bench }: { list: PastPlayer[]; bench?: boolean }) => list.length ? <p class={bench ? 'muted' : ''}>{bench && 'Bench: '}{list.map(p => p.name).join(', ')}</p> : null

/** Only in the browser that made the group. */
function Manage({ view, code, onView }: { view: GroupView; code: string; onView: (v: GroupView) => void }) {
  const names = friendsOf(view.games).map(f => f.name), [from, setFrom] = useState(''), [to, setTo] = useState(''), [game, setGame] = useState(''), [error, setError] = useState(''), [sure, setSure] = useState('')
  const run = async (c: Parameters<typeof changeGroup>[1]) => {
    setError(''); setSure('')
    const r = await changeGroup(code, c)
    if ('error' in r) return setError(r.error)
    if ('gone' in r) { forgetGroup(code); return go('/') }
    setFrom(''); setTo(''); setGame(''); onView(r)
  }
  const pick = (label: string, v: string, set: (v: string) => void, list: [string, string][]) => <label class="field grow"><span>{label}</span><select value={v} onChange={e => { set(e.currentTarget.value); setSure('') }}><option value="">Choose</option>{list.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
  return (
    <details class="rules manage"><summary><span class="grow"><h2>Tidy up</h2><span class="muted">You made this group, so only you see this</span></span><Icon name="down" /></summary>
      {names.length > 1 && <><h3>One friend with two names</h3>
        <div class="row nowrap">{pick('This name', from, setFrom, names.map(n => [n, n]))}{pick('is really', to, setTo, names.filter(n => n !== from).map(n => [n, n]))}</div>
        <button type="button" class="btn line" disabled={!from || !to} onClick={() => sure === 'merge' ? void run({ do: 'merge', from, to }) : setSure('merge')}>{sure === 'merge' ? `Yes, ${from} is ${to}` : 'Put them together'}</button></>}
      {view.games.length > 0 && <><h3>A game that should not count</h3>
        {pick('Game', game, setGame, view.games.map(g => [g.id, `${day(g.at)}, ${g.teams[0]!.name}, ${g.story}`]))}
        <button type="button" class="btn line" disabled={!game} onClick={() => sure === 'game' ? void run({ do: 'forget', id: game }) : setSure('game')}>{sure === 'game' ? 'Yes, remove this game' : 'Remove the game'}</button></>}
      <h3>The whole group</h3>
      <button type="button" class="btn line" onClick={() => sure === 'all' ? void run({ do: 'delete' }) : setSure('all')}>{sure === 'all' ? `Yes, delete ${view.name} for everybody` : 'Delete the group'}</button>
      {error && <p class="warn" role="alert">{error}</p>}
    </details>
  )
}
