import { createContext } from 'preact'
import { useContext, useEffect, useRef, useState } from 'preact/hooks'
import { REACTIONS, type GameView } from '../shared/types'
import { OpenPlayer } from './art'
import { canSpeak, isMuted, setMuted, setVoice, voiceOn } from './sound'
import { go, money, useWide } from './lib'
import { Auction, headline } from './Auction'
import { Cards, Market } from './Market'
import { Icon } from './icons'
import { lotOf, nameOf, Strips, TeamsView } from './pitch'
import { Break, Finish, Study } from './End'
import { Halfway, Playoffs, Table } from './Season'
import { Trade } from './Trade'
import { Details, Sheet } from './sheet'
import type { Table as Seat } from './Room'

const Send = createContext<Seat['send']>(() => {})
/** The reaction button, at the end of a row in the dock. */
export function Reactions() {
  const send = useContext(Send)
  const [open, setOpen] = useState(false)
  return (
    <div class="react">
      {open && <div class="react-row">{REACTIONS.map(e => <button type="button" key={e} aria-label={`React ${e}`} onClick={() => { send({ t: 'react', emoji: e }); setOpen(false) }}>{e}</button>)}</div>}
      <button type="button" class="ib react-open" aria-label="Reactions" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="smile" /></button>
    </div>
  )
}

export type Play = Seat & { g: GameView }

/** Sound, spoken host and the way out. */
function Menu({ onLeave, onClose }: { onLeave: () => void; onClose: () => void }) {
  const [, redraw] = useState(0)
  const [sure, setSure] = useState(false)
  const flip = (f: () => void) => { f(); redraw(x => x + 1) }
  return (
    <>
      <button type="button" class="menu-scrim" aria-label="Close the menu" onClick={onClose} />
      <div class="menu" role="group" aria-label="Menu">
        <button type="button" role="switch" aria-checked={!isMuted()} onClick={() => flip(() => setMuted(!isMuted()))}><Icon name={isMuted() ? 'soundOff' : 'sound'} /><span>Sound</span><b>{isMuted() ? 'Off' : 'On'}</b></button>
        {canSpeak && <button type="button" role="switch" aria-checked={voiceOn()} onClick={() => flip(() => setVoice(!voiceOn()))}><Icon name="voice" /><span>Spoken host</span><b>{voiceOn() ? 'On' : 'Off'}</b></button>}
        <button type="button" onClick={() => sure ? onLeave() : setSure(true)}><Icon name="leave" /><span>{sure ? 'Tap again to leave' : 'Leave'}</span></button>
        {sure && <p>Your seat stays. The same link brings you back.</p>}
      </div>
    </>
  )
}

export function Game(t: Play) {
  const { g, room, send, isOwner } = t
  const wide = useWide()
  const [sheet, setSheet] = useState(false)
  const [player, setPlayer] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  const lot = `${g.round?.playerId}:${g.phase === 'wheel'}`
  // The sheets close by themselves when a new round opens.
  useEffect(() => { if (g.phase === 'wheel') { setSheet(false); setPlayer(null) } }, [lot])
  useEffect(() => { setSheet(false); setPlayer(null); setMenu(false) }, [g.phase === 'show' || g.phase === 'done', g.phase === 'trade', g.phase === 'market', g.phase === 'cards', g.sale?.slot, g.sale?.open])
  const body = useRef<HTMLDivElement>(null)
  // A sheet stops above the buttons on a phone, so that bidding goes on while it is open.
  const [dock, setDock] = useState(0)
  useEffect(() => { if (sheet || player) setDock(body.current?.querySelector<HTMLElement>('.dock')?.offsetHeight ?? 0) }, [sheet, player, g.phase])

  const auction = g.phase === 'wheel' || g.phase === 'bidding' || g.phase === 'sold'
  const paused = g.pausedAt !== null
  const bottom = !wide && auction ? dock : 0
  const playing = room.you && g.managers.some(m => m.id === room.you)

  return (
    <Send.Provider value={send}>
    <OpenPlayer.Provider value={setPlayer}>
    <div class={'screen game ph-' + g.phase + (wide ? ' is-wide' : '')}>
      <header class="top">
        <h1 class="grow">{auction ? <>{lotOf(g).word} {lotOf(g).n || ''} <span class="muted">{lotOf(g).n ? `of ${lotOf(g).of}` : ''}<span class="mode">{lotOf(g).n ? ', ' : ''}{headline(g)}</span></span></> : headline(g)}</h1>
        {(auction || g.phase === 'half' || g.phase === 'season' || g.phase === 'playoffs' || g.phase === 'study' || g.phase === 'market' || g.phase === 'cards') &&
          <button type="button" class="ib text" aria-expanded={sheet} onClick={() => setSheet(!sheet)}><Icon name="team" />Teams</button>}
        {isOwner && g.phase !== 'done' && <button type="button" class="ib" aria-label={paused ? 'Continue the game' : 'Pause the game'} onClick={() => send({ t: 'act', action: { type: paused ? 'resume' : 'pause' } })}><Icon name={paused ? 'play' : 'pause'} /></button>}
        <button type="button" class="ib" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="menu" /></button>
        {menu && <Menu onClose={() => setMenu(false)} onLeave={() => { send({ t: 'leave' }); go('/') }} />}
      </header>
      <div class="body" ref={body}>
        {auction ? <Auction {...t} wide={wide} />
          : g.phase === 'cards' ? <Cards {...t} />
          : g.phase === 'market' ? <Market {...t} wide={wide} />
          : g.phase === 'study' ? <Study {...t} />
          : g.phase === 'teams' ? <Break {...t} wide={wide} />
          : g.phase === 'half' ? <Halfway {...t} wide={wide} />
          : g.phase === 'trade' ? <Trade {...t} wide={wide} />
          : g.phase === 'season' ? <Table {...t} wide={wide} />
          : g.phase === 'playoffs' ? <Playoffs {...t} wide={wide} />
          : <Finish {...t} wide={wide} />}
        {wide && auction && <aside class="side"><Strips room={room} g={g} />{playing && <Kept {...t} />}</aside>}
        {sheet && <Sheet title="Teams" onClose={() => setSheet(false)} bottom={bottom} kind="teamsheet"><TeamsView g={g} me={room.you} wide={wide} /></Sheet>}
        {player && <Details key={player} id={player} g={g} me={room.you} send={send} bottom={bottom} onClose={() => setPlayer(null)} />}
      </div>
      <div class="flies" aria-live="polite">{t.flies.map(f => <div key={f.id} style={{ left: `${15 + (f.id * 29) % 65}%` }}><span>{f.emoji}</span><small>{room.seats.find(s => s.id === f.from)?.name ?? nameOf(g, f.from, room.you)}</small></div>)}</div>
      {paused && (
        <div class="paused" role="status">
          <h2>Paused</h2>
          {isOwner ? <button type="button" class="btn yellow big" onClick={() => send({ t: 'act', action: { type: 'resume' } })}>Continue</button>
            : <p>The game goes on when the room owner is back.</p>}
        </div>
      )}
    </div>
    </OpenPlayer.Provider>
    </Send.Provider>
  )
}

function Kept({ g, room }: Play) {
  const m = g.managers.find(x => x.id === room.you)!
  return <p class="kept muted">{money(g.reserved[m.id] ?? 0)} of your money is kept back for the places still empty{g.settings.bench ? ', bench included' : ''}. Keys: 1, 2, 3 bid, P passes, space buys.</p>
}
