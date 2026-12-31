// The season on the screen: the table after 41 and 82 games, and the playoffs night by night.
import { useEffect, useState } from 'preact/hooks'
import { isOver, placeOf, scoreOf, story, winnerOf } from '../shared/season'
import type { GameView, Half, PlayGame, Series } from '../shared/types'
import { FormMark, Led, Paddle } from './art'
import { PlayerRow } from './catalogue'
import { Left, Skip } from './End'
import { Reactions, type Play } from './Game'
import { reducedMotion, useCount } from './lib'
import { nameOf, playerById } from './pitch'
import { play, say } from './sound'

type W = Play & { wide: boolean }
export const wl = (h: Half) => `${h.w}–${h.l}`
const nth = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`
const rank = (wins: number) => { const n = placeOf(wins); return n === 1 ? 'would lead the NBA' : `would be ${nth(n)} in the NBA` }
const has = (n: string) => n === 'You' ? 'You have' : `${n} has`

/** Everybody in the order of the table. */
export const standing = (g: GameView, t: Record<string, Half>) => [...g.managers].sort((a, b) => t[b.id]!.w - t[a.id]!.w || g.managers.indexOf(a) - g.managers.indexOf(b))

function Row({ g, id, place, from, to, note, me }: { g: GameView; id: string; place: number; from: Half; to: Half; note: string; me: string | null }) {
  const [on, set] = useState(reducedMotion() ? to : from)
  useEffect(() => { const t = setTimeout(() => set(to), 250); return () => clearTimeout(t) }, [])
  const w = useCount(on.w, 2600), l = useCount(on.l, 2600), m = g.managers.find(x => x.id === id)!
  return <li><span class="place">{place}</span><Paddle n={m.paddle} name={m.name} size={30} /><div class="grow"><h3>{nameOf(g, id, me)}</h3><span class="muted">{note}</span></div><b class="wl" aria-label={wl(to)}>{w}–{l}</b></li>
}
const best = (g: GameView, id: string) => {
  const m = g.managers.find(x => x.id === id)!, ids = [...Object.values(m.team), ...Object.values(m.subs)].map(x => x!.playerId).filter(x => g.season!.lines[x])
  return ids.sort((a, b) => g.season!.lines[b]!.rating - g.season!.lines[a]!.rating)[0]
}

/** After 41 games: records and the player of the half for every team. */
export function Halfway(t: W) {
  const { g, room } = t, half = g.season!.half!, order = standing(g, half), zero = { w: 0, l: 0 }
  useEffect(() => { play('crowd') }, [])
  return (
    <>
      <main class="stage season">
        <div class="row between"><p>41 games are played. {g.settings.deals ? 'Next, the trade window opens.' : 'Next, everybody votes.'}</p><Left {...t} /></div>
        <div class="final">
          <ol class="ranking rows">{order.map((m, i) => <Row key={m.id} g={g} id={m.id} me={room.you} place={i + 1} from={zero} to={half[m.id]!} note={`On the way to ${half[m.id]!.w * 2} wins, ${rank(half[m.id]!.w * 2)}`} />)}</ol>
          <section class="block"><h2>Best so far</h2><ul class="rows">{order.map(m => { const id = best(g, m.id); return id && <li key={m.id}><Player g={g} id={id} sub={nameOf(g, m.id, room.you)} /></li> })}</ul></section>
        </div>
      </main>
      <footer class="dock"><Skip {...t} label={g.settings.deals ? 'Open the trade window' : 'Go on'} /></footer>
    </>
  )
}
/** A player with his numbers of this season. */
export function Player({ g, id, sub, end }: { g: GameView; id: string; sub?: string; end?: preact.ComponentChildren }) {
  const p = playerById(g, id), l = g.season!.lines[id]
  return <PlayerRow p={p} sub={[sub ?? p.club, l && `${l.pts.toFixed(1)} pts, ${l.reb.toFixed(1)} reb, ${l.ast.toFixed(1)} ast`].filter(Boolean).join(' · ')} cols={l && <span class="rated"><b>{l.rating}</b><FormMark f={l.form} /></span>} {...(end !== undefined && { end })} />
}

/** After 82 games: who meets whom. */
export function Table(t: W) {
  const { g, room } = t, s = g.season!, order = standing(g, s.table!), n = order.length
  useEffect(() => { play('crowd') }, [])
  const extra = (id: string) => { const m = g.managers.find(x => x.id === id)!, c = s.crowd[id] ?? 0; return [m.head > 0 && `head start +${m.head.toFixed(1)}`, c > 0 && `the crowd +${c.toFixed(1)}`].filter(Boolean).join(', ') }
  const names = order.map(m => nameOf(g, m.id, room.you))
  return (
    <>
      <main class="stage season">
        <div class="row between"><p>{n === 2 ? 'Both are in the Finals. The better record has home court.' : n === 3 ? `${has(names[0]!)} the best record and waits in the Finals.`.replace('You have the best record and waits', 'You have the best record and wait') : 'The first meets the fourth, the second meets the third.'} Every series is best of seven.</p><Left {...t} /></div>
        <ol class="ranking rows">{order.map((m, i) => <Row key={m.id} g={g} id={m.id} me={room.you} place={i + 1} from={s.half![m.id]!} to={s.table![m.id]!} note={[rank(s.table![m.id]!.w), extra(m.id)].filter(Boolean).join(', ')} />)}</ol>
      </main>
      <footer class="dock"><Skip {...t} label="Start the playoffs" /></footer>
    </>
  )
}

const REVEAL = 2200
export function Playoffs(t: W) {
  const { g, room, send, isOwner } = t, series = g.season!.series, final = series.find(s => s.round === 'final'), semis = series.filter(s => s.round === 'semi')
  return (
    <>
      <main class="stage season playoffs">
        {final && <Match key="final" g={g} s={final} me={room.you} big />}
        {final && semis.length > 0 && <h2 class="rest">Semifinals</h2>}
        <div class={'semis n' + semis.length}>{semis.map(s => <Match key={s.a} g={g} s={s} me={room.you} still={!!final} />)}</div>
      </main>
      <footer class="dock"><div class="dockline"><div class="grow">{isOwner ? <button type="button" class="btn felt big" onClick={() => send({ t: 'act', action: { type: 'skip' } })}>Skip to the champion</button> : <p class="why">{final ? 'The Finals' : 'The semifinals'}, best of seven.</p>}</div><Reactions /></div></footer>
    </>
  )
}
/** One series: wins, the game of tonight and the games before. */
export function Match({ g, s, me, big, still }: { g: GameView; s: Series; me: string | null; big?: boolean; still?: boolean }) {
  const n = s.games.length, x = s.games[n - 1], [seen, setSeen] = useState(still || reducedMotion() ? n : Math.max(0, n - 1)), told = seen >= n
  useEffect(() => {
    if (seen >= n) return
    if (big) play('crowd')
    const id = setTimeout(() => setSeen(n), REVEAL)
    return () => clearTimeout(id)
  }, [n])
  useEffect(() => { if (n && told && !still) { play('horn'); if (over) { play('win'); say(`${nameOf(g, winnerOf(s), null)} wins the series.`) } } }, [told, n])
  const games = s.games.slice(0, told ? n : n - 1), [a, b] = scoreOf({ games }), over = told && isOver({ games }), team = (id: string) => nameOf(g, id, me), who = (id: string) => g.managers.find(m => m.id === id)!
  const lead = a === b ? (a ? `Level at ${a}` : 'Best of seven') : over ? `${team(winnerOf(s))} ${team(winnerOf(s)) === 'You' ? 'win' : 'wins'} ${Math.max(a, b)}–${Math.min(a, b)}` : `${team(a > b ? s.a : s.b)} ${team(a > b ? s.a : s.b) === 'You' ? 'lead' : 'leads'} ${Math.max(a, b)}–${Math.min(a, b)}`
  const side = (id: string, won: number, pts: number | undefined, lost: boolean) => (
    <div class={'side-row' + (over && lost ? ' out' : '')}>
      <Paddle n={who(id).paddle} name={who(id).name} size={big ? 34 : 26} />
      <div class="grow"><h3>{team(id)}</h3>{x && x.home === id && <small>at home</small>}</div>
      <span class="pips" role="img" aria-label={`${won} wins`}>{[0, 1, 2, 3].map(i => <i key={i} class={i < won ? 'on' : ''} />)}</span>
      <Points key={n} to={pts} still={!!still} />
    </div>
  )
  return (
    <section class={'match' + (big ? ' big' : '')} aria-label={big ? 'The Finals' : 'Semifinal'}>
      <div class="row between"><h2>{big ? 'The Finals' : 'Semifinal'}</h2><span class="muted" role="status">{n && !told ? `Game ${n}` : lead}</span></div>
      <div class="scoreboard">{side(s.a, a, x?.a, winnerSide(s, over) === 'b')}{side(s.b, b, x?.b, winnerSide(s, over) === 'a')}</div>
      {!still && <p class="headline">{x && told ? story(s, x, [a, b], team, id => playerById(g, id).name!) : n ? 'The clock is running.' : 'The players are on the floor.'}</p>}
      {big && x && told && <ul class="rows stars">{x.stars.map((y, i) => <li key={y.id}><PlayerRow p={playerById(g, y.id)} sub={`${team(i ? s.b : s.a)}: ${y.reb} rebounds, ${y.ast} assists`} end={`${y.pts} pts`} /></li>)}</ul>}
      {games.length > 0 && <ol class="nights" aria-label="Games so far">{games.map((y, i) => <li key={i} class={y.a > y.b ? 'a' : 'b'}><small>{i + 1}</small><b>{y.a > y.b ? y.a : y.b}</b><span>{y.a > y.b ? y.b : y.a}</span></li>)}</ol>}
    </section>
  )
}
const winnerSide = (s: Series, over: boolean) => over ? winnerOf(s) === s.a ? 'a' : 'b' : null
/** The points run up like on the arena clock. */
function Points({ to, still }: { to: number | undefined; still: boolean }) {
  const [v, set] = useState(still || reducedMotion() ? to ?? 0 : 0)
  useEffect(() => { if (to !== undefined) set(to) }, [to])
  const n = useCount(v, REVEAL - 200)
  return <span class="points">{to === undefined ? <Led text="0" /> : <Led text={String(n)} label={`${to} points`} />}</span>
}
export const seriesLine = (g: GameView, s: Series, me: string | null) => { const [a, b] = scoreOf(s), w = winnerOf(s), l = w === s.a ? s.b : s.a, name = nameOf(g, w, me); return `${name} beat ${nameOf(g, l, me) === 'You' ? 'you' : nameOf(g, l, me)} ${Math.max(a, b)}–${Math.min(a, b)}` }
export const mvpLine = (x: PlayGame['stars'][0]) => `${x.pts.toFixed(1)} points, ${x.reb.toFixed(1)} rebounds, ${x.ast.toFixed(1)} assists`
