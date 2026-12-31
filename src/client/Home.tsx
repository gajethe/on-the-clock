import { useState } from 'preact/hooks'
import { Led, Shirt } from './art'
import { MyGroups } from './Group'
import { Icon } from './icons'
import { go, loadName, saveName, setJoined } from './lib'
import { createRoom } from './net'

const HOW = [
  ['Open a room', 'Pick a game type and send the link to your friends. No account.'],
  ['Pick your story', 'Start with an empty roster, or take over a team and decide who you trade.'],
  ['Read the pool', 'Plan your five. The last option at each position stays hidden.'],
  ['Win the auction', 'A light picks the position. Classic: bids go up, the highest wins. Nail-Biter: the price drops, hold your nerve, or press first and own it.'],
  ['Missed out', 'The last manager with an open position takes the hidden player at a fixed price.'],
  ['Make your case', 'Show your roster, argue about it, and vote. The votes bring the crowd behind a team.'],
  ['Play the season', 'After 41 games the trade window opens: sign, sell and trade. Then the playoffs, best of seven.'],
]

export function Home() {
  const [name, setName] = useState(loadName)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const who = name.trim()
  const enter = (c: string) => { saveName(who); setJoined(c, true); go('/r/' + c) }
  const open = async () => {
    setBusy(true); setError('')
    const r = await createRoom()
    setBusy(false)
    if ('error' in r) setError(r.error); else enter(r.code)
  }
  return (
    <main class="home">
      <div class="hero">
        <Scene />
        <h1>On the Clock</h1>
        <p>Two to four friends, one pool of NBA players and not enough cap space.</p>
      </div>
      <div class="home-forms">
        <form class="block" onSubmit={e => { e.preventDefault(); if (who) void open() }}>
          <label class="field"><span>Your name</span>
            <input value={name} maxLength={16} autocomplete="nickname" placeholder="Name" onInput={e => setName(e.currentTarget.value)} /></label>
          <button type="submit" class="btn yellow big" disabled={!who || busy}>{busy ? 'Opening' : 'Open a room'}</button>
          {!who && <p class="muted">Type your name first.</p>}
          {error && <p class="warn" role="alert">{error}</p>}
        </form>
        <form class="block" onSubmit={e => { e.preventDefault(); if (who && code.length === 5) enter(code) }}>
          <label class="field"><span>Join with a code</span>
            <div class="row nowrap">
              <input class="codeinput grow" value={code} maxLength={5} autocapitalize="characters" autocomplete="off" spellcheck={false} placeholder="CODE"
                onInput={e => setCode(e.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
              <button type="submit" class="btn line" disabled={!who || code.length !== 5}>Join</button>
            </div></label>
          {code.length > 0 && code.length < 5 && <p class="muted">The code has 5 letters or numbers.</p>}
        </form>
        <MyGroups />
        <details class="how">
          <summary><h2 class="grow">How to play</h2><Icon name="down" /></summary>
          <ol class="rows">{HOW.map(([t, d], i) => <li key={t}><span>{i + 1}</span><div><b>{t}</b><p class="muted">{d}</p></div></li>)}</ol>
        </details>
      </div>
    </main>
  )
}

/** The wall of the draft room: the clock over the board, strips still to be handed out. */
function Scene() {
  const strips: [string, [string, string], string][] = [['PG', ['#1D428A', '#FFC72C'], 'Golden State Warriors'], ['SF', ['#007A33', '#FFFFFF'], 'Boston Celtics'], ['C', ['#17181A', '#C4CED4'], 'San Antonio Spurs']]
  return (
    <div class="scene" aria-hidden="true">
      <div class="scene-clock"><Led text="0:24" /></div>
      <div class="scene-board">{strips.map(([pos, colors, club], i) => <div key={pos} style={{ transform: `rotate(${[-.6, .4, -.3][i]}deg)` }}><i style={{ background: colors[0] }} /><b>{pos}</b><span /><Shirt colors={colors} club={club} label={String([30, 7, 1][i])} /></div>)}</div>
    </div>
  )
}
