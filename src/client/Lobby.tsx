import { useState } from 'preact/hooks'
import { MAX_MANAGERS, type Seat, type Settings } from '../shared/types'
import { Paddle } from './art'
import { Icon } from './icons'
import { go, loadName, saveName, setJoined, token } from './lib'
import { GroupPanel } from './Group'
import { ListPanel } from './ListPanel'
import { Rules } from './Rules'
import { ThemePicker } from './Theme'
import { ClubsBlock, StoryPicker } from './Story'
import type { Table } from './Room'

const TYPES = [
  ['classic', 'Classic', 'Bids go up. The highest bid at the buzzer wins.'],
  ['nailbiter', 'Nail-Biter', 'The price drops. Hold your nerve, or press first and own it.'],
] as const

export function Lobby({ room, send, isOwner }: Table) {
  const [name, setName] = useState(loadName)
  const [copied, setCopied] = useState(false)
  const s = room.settings
  const set = (patch: Partial<Settings>) => send({ t: 'settings', settings: { ...s, ...patch } })
  const hostSeat = s.host === 'owner' ? room.seats.find(x => x.id === room.owner) : undefined
  const managers = room.seats.filter(x => x !== hostSeat)
  const seated = !!room.you
  const full = managers.length >= MAX_MANAGERS
  const link = `${location.origin}/r/${room.code}`
  const share = async () => {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'On the Clock', url: link })
      else { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    } catch { /* closed by the user */ }
  }
  const join = () => {
    const n = name.trim()
    if (!n) return
    saveName(n); setJoined(room.code, true)
    send({ t: 'join', name: n, token: token() })
  }
  const leave = () => { send({ t: 'leave' }); setJoined(room.code, false); go('/') }
  const why = managers.length < 2 ? 'You need at least 2 managers. Invite a friend or add a computer.' : room.listProblems.length ? s.scenario === 'blank' ? s.theme === 'own' && !s.teams.length ? 'Pick the teams of the player pool first.' : `Too few players for this many managers. ${room.listProblems.join('. ')}.` : room.listProblems.join('. ') : ''
  const owner = room.seats.find(x => x.id === room.owner)

  return (
    <div class="screen lobby">
      <header class="top">
        <button type="button" class="ib" aria-label="Leave the room" onClick={leave}><Icon name="back" /></button>
        <h1 class="grow">Room <span class="code">{room.code}</span></h1>
        <button type="button" class="btn line small" onClick={share}><Icon name={copied ? 'check' : 'share'} size={18} /> {copied ? 'Copied' : 'Invite'}</button>
      </header>
      <div class="stage">
        {!seated && (
          <form class="block join" onSubmit={e => { e.preventDefault(); join() }}>
            {full ? <p>All seats are taken. You are watching, and you can vote at the end.</p> : <>
              <label class="field"><span>Your name</span><input value={name} maxLength={16} autocomplete="nickname" onInput={e => setName(e.currentTarget.value)} /></label>
              <button type="submit" class="btn yellow big" disabled={!name.trim()}>Take a seat</button>
              {!name.trim() && <p class="muted">Type your name first.</p>}
            </>}
          </form>
        )}
        <div class="lobby-cols">
          <div class="col">
            <section class="block" aria-label="Managers">
              <div class="row between"><h2>Managers</h2>{room.watchers > 0 && <span class="muted">{room.watchers} watching</span>}</div>
              <ul class="rows">
                {hostSeat && <SeatRow s={hostSeat} you={room.you} extra="Host" />}
                {Array.from({ length: MAX_MANAGERS }, (_, i) => {
                  const seat = managers[i]
                  return seat ? (
                    <SeatRow key={seat.id} s={seat} you={room.you} extra={seat.id === room.owner ? 'Room owner' : ''}
                      onRemove={isOwner && seat.id !== room.you ? () => send({ t: 'kick', seat: seat.id }) : undefined} />
                  ) : (
                    <li key={i} class="seat open">
                      <span class="ghost" aria-hidden="true">{i + 1}</span>
                      <span class="grow muted">Free</span>
                      {isOwner && i === managers.length && <button type="button" class="btn line small" onClick={() => send({ t: 'addBot' })}>Add a computer</button>}
                    </li>
                  )
                })}
              </ul>
            </section>
            <section class="block" aria-label="Game type">
              <h2>Game</h2>
              <div class="types" role="group" aria-label="Game type">
                {TYPES.map(([id, title, line]) => (
                  <button type="button" key={id} class="type" aria-pressed={s.mode === id} disabled={!isOwner} onClick={() => set({ mode: id })}>
                    <b>{title}</b><span>{line}</span>
                  </button>
                ))}
              </div>
              <div class="rule bench-rule"><div class="grow"><b>Bench</b><span class="muted">{s.bench ? s.bench === 5 ? 'A guard, a wing, a big and two free seats, sold quickly after the starting five.' : 'A guard, a wing and a big, sold quickly after the starting five.' : 'Only the starting five is auctioned.'}</span></div>
                <div class="seg" role="group" aria-label="Bench">{([[0, 'None'], [3, '3'], [5, '5']] as const).map(([v, label]) => <button type="button" key={v} aria-pressed={s.bench === v} disabled={!isOwner} onClick={() => set({ bench: v })}>{label}</button>)}</div></div>
              {!isOwner && <p class="muted">Only the room owner can change the game.</p>}
            </section>
            <StoryPicker room={room} send={send} isOwner={isOwner} />
          </div>
          <div class="col">
            {s.scenario === 'blank' && <ThemePicker room={room} set={set} isOwner={isOwner} />}
            {s.scenario !== 'blank' && managers.length > 0 && <ClubsBlock room={room} send={send} isOwner={isOwner} managers={managers} />}
            <Rules s={s} set={set} isOwner={isOwner} />
            <GroupPanel room={room} send={send} isOwner={isOwner} />
            <ListPanel room={room} isOwner={isOwner} />
          </div>
        </div>
      </div>
      <footer class="dock">
        {isOwner ? <>
          {why && <p class="why">{why}</p>}
          <button type="button" class="btn yellow big" disabled={!!why} onClick={() => send({ t: 'start' })}>Start the auction</button>
        </> : <p class="why" role="status">{owner ? `Waiting for ${owner.name} to start.` : 'Waiting for the room owner to start.'}</p>}
      </footer>
    </div>
  )
}

function SeatRow({ s, you, extra, onRemove }: { s: Seat; you: string | null; extra: string; onRemove?: () => void }) {
  const notes = [s.bot ? 'Computer' : s.connected ? '' : 'Offline', extra].filter(Boolean).join(', ')
  return (
    <li class="seat">
      {s.paddle ? <Paddle n={s.paddle} name={s.name} size={26} /> : <span class="ghost" aria-hidden="true">H</span>}
      <span class="grow"><b>{s.name}</b>{s.id === you && ' (you)'}{notes && <span class="muted">{notes}</span>}</span>
      {onRemove && <button type="button" class="ib" aria-label={`Remove ${s.name}`} onClick={onRemove}><Icon name="close" /></button>}
    </li>
  )
}
