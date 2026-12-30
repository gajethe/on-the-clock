// Who is in the pool of a blank auction: a theme, or teams picked by hand.
import { useState } from 'preact/hooks'
import { clubKey } from '../shared/clubs'
import { nick, teamsOf, THEME_GROUPS, THEMES } from '../shared/themes'
import type { RoomView, Settings, ThemeId } from '../shared/types'
import { Shirt } from './art'
import { Icon } from './icons'

export function ThemePicker({ room, set, isOwner }: { room: RoomView; set: (patch: Partial<Settings>) => void; isOwner: boolean }) {
  const [open, setOpen] = useState(false)
  const s = room.settings, now = THEMES[s.theme], own = s.theme === 'own', teams = teamsOf(s) ?? []
  const pick = (theme: ThemeId) => { set({ theme }); setOpen(false) }
  const flip = (name: string) => set({ teams: s.teams.includes(name) ? s.teams.filter(t => t !== name) : [...s.teams, name] })
  const here = teams.map(t => room.clubs.find(c => clubKey(c.name) === clubKey(t)) ?? { name: t, colors: undefined })
  const all = [...room.clubs].sort((a, b) => a.name.localeCompare(b.name))
  return (
    <section class="block" aria-label="Player pool">
      <div class="row between"><h2>Player pool</h2>{isOwner && <button type="button" class="btn line small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Keep it' : 'Change'}</button>}</div>
      {open ? THEME_GROUPS.map(([title, ids]) => (
        <div key={title}>
          <h3 class="group">{title}</h3>
          <ul class="rows stories">
            {ids.map(id => { const t = THEMES[id]; return <li key={id}><button type="button" aria-pressed={id === s.theme} onClick={() => pick(id)}>
              <span class="grow"><b>{t.title}</b>{t.line && <span class="muted">{t.line}</span>}{t.teams && <span class="muted">{t.teams.map(nick).join(', ')}</span>}</span>{id === s.theme && <Icon name="check" />}</button></li> })}
          </ul>
        </div>
      )) : <>
        <div class="story-now"><h3>{now.title}</h3>{now.line && <p>{now.line}</p>}</div>
        {own ? <div class="teamgrid" role="group" aria-label="Teams in the pool">
          {all.map(c => <button type="button" key={c.name} aria-pressed={s.teams.includes(c.name)} aria-label={c.name} disabled={!isOwner} onClick={() => flip(c.name)}><Shirt colors={c.colors} club={c.name} label="" size={28} /><span>{nick(c.name)}</span></button>)}
        </div> : here.length > 0 && <ul class="teamgrid" aria-label="Teams in the pool">
          {here.map(c => <li key={c.name}><Shirt colors={c.colors} club={c.name} label="" size={28} /><span>{nick(c.name)}</span></li>)}
        </ul>}
      </>}
    </section>
  )
}
