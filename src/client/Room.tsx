import { useEffect, useRef, useState } from 'preact/hooks'
import type { ClientMsg, OptionRow, RoomView, ServerMsg, Slot } from '../shared/types'
import { PROTOCOL } from '../shared/types'
import { go, setJoined } from './lib'
import { SocketRoom, type Status } from './net'
import { Game } from './Game'
import { Lobby } from './Lobby'

export interface Fly { id: number; from: string; emoji: string }
export interface Table {
  room: RoomView
  send: (m: ClientMsg) => void
  /** Server time now. */
  now: () => number
  isOwner: boolean
  /** Counts error messages, so that a button waiting for an answer can let go. */
  errors: number
  flies: Fly[]
  /** The answer to the owner's last question who else could be on offer. */
  options: { slot: Slot; players: OptionRow[] } | null
}

export function Room({ code }: { code: string }) {
  const [room, setRoom] = useState<RoomView | null>(null)
  const [status, setStatus] = useState<Status>('connecting')
  const [toast, setToast] = useState('')
  const [errors, setErrors] = useState(0)
  const [gone, setGone] = useState('')
  const [flies, setFlies] = useState<Fly[]>([])
  const [options, setOptions] = useState<Table['options']>(null)
  const conn = useRef<SocketRoom | null>(null)
  const offset = useRef<number | null>(null)

  useEffect(() => {
    let n = 0
    const on = (m: ServerMsg) => {
      if (m.t === 'room') {
        // The game was updated while this page was open: get the new page, once.
        if (m.room.protocol !== undefined && m.room.protocol !== PROTOCOL && sessionStorage.getItem('otc-reloaded') !== String(m.room.protocol)) { sessionStorage.setItem('otc-reloaded', String(m.room.protocol)); location.reload(); return }
        // The quickest message gives the truest offset; a big jump means the clock changed.
        const o = m.room.serverNow - Date.now()
        if (offset.current === null || o > offset.current || o < offset.current - 1500) offset.current = o
        setRoom(m.room)
      } else if (m.t === 'options') setOptions(m)
      else if (m.t === 'error') { setToast(m.message); setErrors(x => x + 1) }
      else if (m.t === 'gone') setGone(m.message)
      else if (m.t === 'react') {
        const id = ++n
        setFlies(f => [...f.slice(-7), { id, from: m.from, emoji: m.emoji }])
        setTimeout(() => setFlies(f => f.filter(x => x.id !== id)), 2500)
      }
    }
    conn.current = new SocketRoom(code, on, setStatus)
    return () => conn.current?.close()
  }, [code])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 3500)
    return () => clearTimeout(t)
  }, [toast, errors])

  if (gone) return (
    <main class="center">
      <h1>Room closed</h1>
      <p>{gone}</p>
      <button type="button" class="btn yellow big" onClick={() => { setJoined(code, false); go('/') }}>Back to the start</button>
    </main>
  )
  const table: Table | null = room && {
    room, errors, flies, options,
    send: m => conn.current?.send(m),
    now: () => Date.now() + (offset.current ?? 0),
    isOwner: !!room.you && room.owner === room.you,
  }
  return (
    <>
      {status !== 'open' && room && <div class="banner" role="status">Reconnecting…</div>}
      {toast && <div class="toast" role="alert">{toast}</div>}
      {!table ? <main class="center"><h1>Room {code}</h1><p role="status">{status === 'reconnecting' ? 'Cannot reach the room. Trying again…' : 'Connecting…'}</p><button type="button" class="btn line" onClick={() => go('/')}>Back</button></main>
        : table.room.status === 'playing' && table.room.game ? <Game {...table} g={table.room.game} /> : <Lobby {...table} />}
    </>
  )
}
