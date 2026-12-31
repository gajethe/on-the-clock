// Which story, and who takes which club.
import { useState } from 'preact/hooks'
import { clubKey, SCENARIO } from '../shared/clubs'
import { SCENARIOS, type ClientMsg, type ClubView, type RoomView, type ScenarioId, type Seat } from '../shared/types'
import { Paddle, Shirt } from './art'
import { Icon } from './icons'
import { money, plural } from './lib'
import { Sheet } from './sheet'

export function StoryPicker({ room, send, isOwner }: { room: RoomView; send: (m: ClientMsg) => void; isOwner: boolean }) {
  const [open, setOpen] = useState(false)
  const s = room.settings, now = SCENARIO[s.scenario]
  const pick = (id: ScenarioId) => { send({ t: 'settings', settings: { ...s, ...SCENARIO[id].set, scenario: id } }); setOpen(false) }
  const missing = s.scenario !== 'blank' && now.clubs.length && !now.clubs.some(c => room.clubs.some(x => clubKey(x.name) === clubKey(c) || clubKey(x.name).split(' ').includes(clubKey(c))))
  return (
    <section class="block" aria-label="Story">
      <div class="row between"><h2>Story</h2>{isOwner && <button type="button" class="btn line small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Keep it' : 'Change'}</button>}</div>
      {open ? (
        <ul class="rows stories">
          {SCENARIOS.map(id => <li key={id}><button type="button" aria-pressed={id === s.scenario} onClick={() => pick(id)}>
            <span class="grow"><b>{SCENARIO[id].title}</b><span class="muted">{SCENARIO[id].story}</span></span><Kits room={room} names={SCENARIO[id].clubs} />{id === s.scenario && <Icon name="check" />}</button></li>)}
        </ul>
      ) : <div class="story-now"><h3>{now.title}</h3><p>{now.story}</p></div>}
      {!!missing && <p class="warn" role="alert">This story needs {now.clubs.join(' or ')} in the player list.</p>}
    </section>
  )
}

/** The shirts of the clubs a story is about. */
function Kits({ room, names }: { room: RoomView; names: string[] }) {
  const clubs = names.map(n => room.clubs.find(c => clubKey(c.name) === clubKey(n) || clubKey(c.name).split(' ').includes(clubKey(n)))).filter(c => !!c).slice(0, 3)
  return clubs.length ? <span class="kits" aria-hidden="true">{clubs.map(c => <Shirt key={c.name} colors={c.colors} club={c.name} label="" />)}</span> : null
}

export function ClubsBlock({ room, send, isOwner, managers }: { room: RoomView; send: (m: ClientMsg) => void; isOwner: boolean; managers: Seat[] }) {
  const [seat, setSeat] = useState<string | null>(null)
  const byPaddle = [...managers].sort((a, b) => a.paddle - b.paddle)
  const picking = managers.find(m => m.id === seat)
  const choose = (club: string) => { send({ t: 'club', seat: seat!, club }); setSeat(null) }
  return (
    <section class="block" aria-label="Teams">
      <h2>Teams and money</h2>
      {room.heads?.some(x => x > 0) && <p class="muted">A weaker team starts with rating points on top of its squad, so that every team can win.</p>}
      {!room.clubs.length && <p class="warn">No team in this list has the 5 players it takes to start.</p>}
      <ul class="rows">
        {byPaddle.map((m, i) => {
          const club = room.clubs.find(c => c.name === m.club), may = isOwner || m.id === room.you, cash = room.money[i] ?? room.settings.budget
          return (
            <li key={m.id} class="clubrow">
              <button type="button" class="pickclub" disabled={!may || !room.clubs.length} onClick={() => setSeat(m.id)} aria-label={`${m.name}: ${m.club ?? 'choose a team'}`}>
                <Shirt colors={club?.colors} club={club?.name} label="" size={44} />
                <span class="grow"><b>{m.club ?? 'Choose a team'}</b><span class="muted">{m.name}{m.id === room.you ? ' (you)' : ''}{club ? `, roster worth ${money(club.worth)}` : ''}</span></span>
                {may && <Icon name="next" />}
              </button>
              <div class="cash">
                <span class="muted">Starts with{(room.heads?.[i] ?? 0) > 0 && <> a <b class="head">+{room.heads[i]!.toFixed(1)}</b> head start and</>}</span>
                {isOwner ? <div class="step" role="group" aria-label={`Start money of ${m.name}`}>
                  <button type="button" aria-label={`${m.name}: 4 less`} disabled={m.extra <= -200} onClick={() => send({ t: 'extra', seat: m.id, money: m.extra - 4 })}><Icon name="minus" /></button>
                  <output class={cash < 0 ? 'debt' : ''}>{money(cash)}</output>
                  <button type="button" aria-label={`${m.name}: 4 more`} disabled={m.extra >= 200} onClick={() => send({ t: 'extra', seat: m.id, money: m.extra + 4 })}><Icon name="plus" /></button>
                </div> : <b class={cash < 0 ? 'debt' : ''}>{money(cash)}</b>}
              </div>
            </li>
          )
        })}
      </ul>
      {picking && (
        <Sheet title={picking.id === room.you ? 'Your team' : `${picking.name}'s team`} onClose={() => setSeat(null)} kind="clubs">
          <ul class="rows">
            {room.clubs.map(c => <li key={c.name}><Club c={c} on={picking.club === c.name} taken={managers.filter(m => m.id !== picking.id && m.club === c.name).map(m => m.name)} pick={() => choose(c.name)} /></li>)}
          </ul>
        </Sheet>
      )}
    </section>
  )
}

function Club({ c, on, taken, pick }: { c: ClubView; on: boolean; taken: string[]; pick: () => void }) {
  return (
    <button type="button" class="club" aria-pressed={on} onClick={pick}>
      <Shirt colors={c.colors} club={c.name} label="" size={52} />
      <span class="grow">
        <span class="row between"><b>{c.name}</b><b class="num">{money(c.worth)}</b></span>
        <span>{c.stars.join(', ')}</span>
        <span class="muted">{money(c.money)} under the second apron</span>
        {(c.missing > 0 || taken.length > 0) && <span class="muted">{[c.missing > 0 && `${plural(c.missing, 'place')} filled from the G League`, taken.length > 0 && `also ${taken.join(', ')}`].filter(Boolean).join(' · ')}</span>}
      </span>
    </button>
  )
}
