// The player pool: dense rows with aligned columns.
import { useContext } from 'preact/hooks'
import { signingAt } from '../shared/game'
import { placesFor, POSITIONS, SLOT_NAME, type GameView, type PublicPlayer, type Slot } from '../shared/types'
import { awardLine, Face, FormMark, OpenPlayer, season } from './art'
import { aSlot, money, plural, slotWord } from './lib'
import { playerById } from './pitch'

export const seasonLine = (p: PublicPlayer) => season(p).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ')

/** One player as a row that opens his details. */
export function PlayerRow({ p, end, sub, cols, mark }: { p: PublicPlayer; mark?: boolean; end?: preact.ComponentChildren; sub?: string; cols?: preact.ComponentChildren }) {
  const open = useContext(OpenPlayer)
  return (
    <button type="button" class="prow" onClick={() => open(p.id)}>
      <Face p={p} />
      <span class="grow"><b>{p.name}</b>{mark && p.form && p.form !== 'steady' && <FormMark f={p.form} />}<span class="muted">{sub ?? p.club}</span></span>
      {cols}
      {end !== undefined && <span class="end">{end}</span>}
    </button>
  )
}

/** Everybody who is to be auctioned, by position. */
export function Catalogue({ g, me, prices: asked, edit }: { g: GameView; me: string | null; prices: boolean; edit?: { slot: (s: Slot) => void; add: (s: Slot) => void; player: (p: PublicPlayer) => void } }) {
  const mine = g.managers.find(m => m.id === me)
  // An opening price gives away what a player is worth, so only the host who changes the options sees it here.
  const prices = asked && !!edit
  const starts = g.settings.mode === 'classic' ? 'Opens' : 'Drops from'
  return (
    <div class={'catalogue' + (prices ? ' priced' : '') + (edit ? ' changing' : '')}>
      {[...POSITIONS, ...placesFor(g.settings.bench)].map(slot => {
        const all = g.players.filter(p => p.slot === slot && (p.last || !p.owner) && !(p.owner && !p.last))
        const shown = all.filter(p => p.name && !p.owner).sort((a, b) => Number(a.last) - Number(b.last) || (b.seasons?.[0]?.pts ?? 0) - (a.seasons?.[0]?.pts ?? 0))
        const hidden = all.filter(p => !p.name).length
        const have = mine && signingAt(mine, slot)
        return (
          <section key={slot} aria-label={SLOT_NAME[slot]}>
            <div class="cat-head">
              <h2>{SLOT_NAME[slot]}{have && <span class="muted"> you have {playerById(g, have.playerId).name}</span>}</h2>
              <span>Age</span>{prices && <span>{starts}</span>}
            </div>
            <ul class="rows">
              {shown.map(p => (
                <li key={p.id} class={edit ? 'editing' : ''}>
                  <PlayerRow p={p} mark sub={[p.last ? 'Last option' : p.club, p.award && awardLine(p.award), seasonLine(p)].filter(Boolean).join(' · ')}
                    cols={<><span class="num">{p.age}</span>{prices && <span class="num strong">{p.start ? money(p.start) : p.start === 0 ? 'later' : ''}</span>}</>} />
                  {edit && <button type="button" class="btn line small" aria-label={`Change ${p.name}`} onClick={() => edit.player(p)}>Change</button>}
                </li>
              ))}
              {hidden > 0 && <li class="hidden muted">{plural(hidden, 'last option')}, hidden</li>}
            </ul>
            {edit && <div class="row redraw"><button type="button" class="btn line small" onClick={() => edit.add(slot)}>Add {aSlot(slot)}</button><button type="button" class="btn line small" onClick={() => edit.slot(slot)}>New options for {slotWord(slot)}</button></div>}
          </section>
        )
      })}
    </div>
  )
}
