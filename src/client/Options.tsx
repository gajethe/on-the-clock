// Who is on offer. Before the first lot the room owner can change it: all, one position or one player.
import { useState } from 'preact/hooks'
import { plain } from '../shared/clubs'
import { canChange } from '../shared/options'
import type { PublicPlayer, Slot } from '../shared/types'
import { Shirt } from './art'
import { Catalogue } from './catalogue'
import { clubColors, PlayerForm } from './Editor'
import type { Play } from './Game'
import { aSlot, money, plural, slotWord } from './lib'
import { Sheet } from './sheet'

/** `player` is changed, or one is added for `slot`. */
interface Job { slot: Slot; player?: PublicPlayer; form?: boolean }

export function Offer(t: Play & { me: string | null; prices: boolean }) {
  const { g, send, isOwner, options } = t
  const [edit, setEdit] = useState(false)
  const [sure, setSure] = useState(false)
  const [job, setJob] = useState<Job | null>(null)
  const [find, setFind] = useState('')
  const may = isOwner && canChange(g), on = may && edit
  const begin = (j: Job) => { setJob(j); setFind(''); if (!j.player?.last) send({ t: 'options', slot: j.slot }) }
  const done = () => setJob(null)
  const p = job?.player
  const choose = (to: number | null) => { send(p ? { t: 'swap', playerId: p.id, to } : { t: 'add', slot: job!.slot, to }); done() }
  const word = plain(find)
  const rows = job && options?.slot === job.slot ? options.players.filter(x => !word || plain(x.name).includes(word) || plain(x.club).includes(word)) : null
  const clubs = clubColors([...g.players, ...(options?.players ?? [])])
  const extra = p && !p.last && g.players.filter(x => x.slot === p.slot && !x.last && !x.owner).length > Math.max(1, (g.settings.scenario !== 'blank' && g.settings.perPosition) || g.managers.length - 1)
  return (
    <>
      {may && <div class="offerbar">
        {on ? <>
          <button type="button" class="btn line small" onClick={() => { if (sure) send({ t: 'redraw', slot: null }); setSure(!sure) }}>{sure ? 'Tap again: all new' : 'Draw everybody again'}</button>
          <button type="button" class="btn solid small" onClick={() => { setEdit(false); setSure(false) }}>Done</button>
        </> : <button type="button" class="btn line small" onClick={() => setEdit(true)}>Change the options</button>}
      </div>}
      {g.changes > 0 && canChange(g) && <p class="muted">The room owner has changed the options {g.changes === 1 ? 'once' : plural(g.changes, 'time')}.</p>}
      <Catalogue g={g} me={t.me} prices={t.prices} {...(on && { edit: { slot: (slot: Slot) => send({ t: 'redraw', slot }), add: (slot: Slot) => begin({ slot }), player: (player: PublicPlayer) => begin({ slot: player.slot, player }) } })} />
      {job && on && (job.form
        ? <Sheet key="form" title={p?.name ?? 'New player'} onClose={done} kind="clubs">
          <p class="muted">For this game only. The list in the lobby stays as it is.</p>
          <PlayerForm {...(p && { from: p })} clubs={clubs} slot={job.slot} back={() => setJob({ ...job, form: false })}
            save={player => { const { photo, ...rest } = player, x = photo?.startsWith('/') ? rest : player; send(p ? { t: 'edit', playerId: p.id, player: x } : { t: 'add', slot: job.slot, to: null, player: x }); done() }} />
        </Sheet>
        : <Sheet key="pick" title={p ? p.name! : `Add ${aSlot(job.slot)}`} onClose={done} kind="clubs">
          {!p?.last && <button type="button" class="btn solid" onClick={() => setJob({ ...job, form: true })}>{p ? 'Edit his details' : 'Make a new player'}</button>}
          {p && !p.last && <button type="button" class="btn line" onClick={() => { send({ t: 'drop', playerId: p.id }); done() }}>{extra ? 'Take him out' : 'Take him out, draw somebody else'}</button>}
          {(!p || p.last) && <button type="button" class="btn line" onClick={() => choose(null)}>Anybody, at random</button>}
          {!p?.last && <><label class="field"><span>{p ? 'Or put in another' : 'Or pick a'} {slotWord(job.slot)}</span><input value={find} placeholder="Name or team" onInput={e => setFind(e.currentTarget.value)} /></label>
          {!rows ? <p class="muted">Looking…</p> : !rows.length ? <p class="muted">{word ? 'Nobody by that name plays here.' : 'Nobody else in the list plays here.'}</p> : <ul class="rows">{rows.slice(0, 80).map(x => (
            <li key={x.at}><button type="button" class="prow" onClick={() => choose(x.at)}>
              <Shirt colors={x.colors} club={x.club} label="" size={32} />
              <span class="grow"><b>{x.name}</b><span class="muted">{x.club}, {x.age}</span></span><span class="end">{money(x.value)}</span></button></li>))}</ul>}</>}
        </Sheet>)}
    </>
  )
}
