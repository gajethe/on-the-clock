import { useEffect, useState } from 'preact/hooks'
import { isPlace, POSITIONS, type ViewManager as Manager } from '../shared/types'
import { feeAt } from '../shared/value'
import { Paddle, Shirt } from './art'
import { Offer } from './Options'
import { THEMES } from '../shared/themes'
import { PlayerRow } from './catalogue'
import { cash, clock, money, plural, useTicker } from './lib'
import { Bench, myTeamFirst, nameOf, playerById, signings, Tabs, TeamHead, Pitch, TeamsView, withClubs } from './pitch'
import { verdict } from './Auction'
import { record } from '../shared/rating'
import { WHY } from './fit'
import { gemText } from './sheet'
import { play, say } from './sound'
import { Reactions, type Play } from './Game'
import { finishOf, resultPicture, sendPicture, teamPicture } from './picture'
import { mvpLine, seriesLine, wl } from './Season'
import { Kept } from './Group'
import { Icon } from './icons'

type W = Play & { wide: boolean }

export function Left({ g, now }: Play) {
  useTicker(g.until !== null && g.pausedAt === null ? 250 : 0)
  if (g.until === null) return null
  return <b class="secs" role="timer" aria-label="Time left">{clock(g.until - (g.pausedAt ?? now()))}</b>
}

/** Ready for the managers, Next for a host who is a person. */
export function Skip(t: Play & { label: string; own?: boolean }) {
  return <div class="dockline"><div class="grow"><SkipMain {...t} /></div><Reactions /></div>
}
function SkipMain(t: Play & { label: string; own?: boolean }) {
  const { g, room, send, isOwner, label, own } = t
  const me = g.managers.find(m => m.id === room.you)
  const ready = !!me && g.ready.includes(me.id)
  const people = g.managers.filter(m => !m.bot)
  if (g.settings.host === 'owner' && !own) return isOwner
    ? <button type="button" class="btn yellow big" onClick={() => send({ t: 'act', action: { type: 'next' } })}>Next</button>
    : <p class="why">The host moves on.</p>
  if (!me) return <p class="why">You are watching.</p>
  return (
    <div class="skip">
      <button type="button" class="btn yellow big" disabled={ready} onClick={() => send({ t: 'act', action: { type: 'ready' } })}>{ready ? 'Waiting for the others' : label}</button>
      {people.length > 1 && <small>{g.ready.length} of {people.length} ready</small>}
    </div>
  )
}

export function Study(t: Play) {
  const { g, room } = t
  const bench = g.players.filter(p => isPlace(p.slot) && !p.last && !p.owner).length
  return (
    <>
      <main class="stage paper study">
        <div class="row between study-top"><p>{g.settings.scenario === 'blank' && g.settings.theme !== 'mix' && <><b>{THEMES[g.settings.theme].title}.</b> </>}{plural(g.total - bench, 'player')} for the starting five{bench > 0 && `, then ${bench} quicker ones for the bench`}. The last options wait until somebody is stuck.</p><Left {...t} /></div>
        <Offer {...t} me={room.you} prices />
      </main>
      <footer class="dock"><Skip {...t} label="I have done my homework" /></footer>
    </>
  )
}

export function Break(t: W) {
  const { g, room, wide } = t
  const back = !g.round && g.returned.length && !g.results.some(x => x.playerId === g.returned.at(-1)) ? playerById(g, g.returned.at(-1)!) : null
  const r = g.round?.result
  const line = back ? `No bids for ${back.name}. He comes back later at ${money(feeAt(back.slot, g.settings))}.`
    : r ? r.managerId === null ? `Nobody signed ${playerById(g, g.round!.playerId).name}.` : `${nameOf(g, r.managerId, room.you)} signed ${playerById(g, g.round!.playerId).name} for ${money(r.price)}.`
    : g.stage === 'bench' ? `The starting fives are complete. Now ${g.settings.bench} places on the bench: a shorter clock, lower prices, last options for ${money(feeAt('BF1', g.settings))}.`
    : withClubs(g) ? 'The trades are done. This is what everybody walks in with.' : `Everybody starts with ${money(g.settings.budget)} and ${5 + g.settings.bench} empty places.`
  return (
    <>
      <main class="stage">
        <div class="row between"><p role="status">{line}</p><Left {...t} /></div>
        <TeamsView g={g} me={room.you} wide={wide} />
      </main>
      <footer class="dock"><Skip {...t} label={g.upcoming ? 'Next player' : 'Ready'} /></footer>
    </>
  )
}

export function Finish(t: W) {
  const { g, room, send, isOwner, wide } = t
  const [teams, setTeams] = useState(false), me = g.managers.some(m => m.id === room.you)
  if (g.phase === 'show') return (
    <>
      <main class="stage">
        <div class="row between"><p>The clock is at zero. {g.settings.bench && me ? 'Tap a bench player to bring him on, then say' : 'Say'} why yours is the best.{g.settings.winner === 'playoffs' && ' Then the season starts.'}</p><Left {...t} /></div>
        <TeamsView g={g} me={room.you} wide={wide} />
      </main>
      <footer class="dock"><Skip {...t} label={g.settings.winner === 'playoffs' ? 'Start the season' : 'Ready to vote'} /></footer>
    </>
  )
  if (g.phase === 'vote') return <Vote {...t} />

  const o = g.outcome!
  const winner = g.managers.find(m => m.id === o.winnerId)!
  return <Done {...t} winner={winner} teams={teams} onTeams={() => setTeams(!teams)} send={send} isOwner={isOwner} />
}

function Vote(t: W) {
  const { g, room, send, wide } = t
  const list = myTeamFirst(g, room.you)
  const [pick, setPick] = useState('')
  const m = list.find(x => x.id === pick) ?? list.find(x => x.id !== room.you) ?? list[0]!
  const voter = room.you && g.managers.some(x => x.id === room.you)
  const button = (x: Manager) => x.id === room.you
    ? <button type="button" class="btn line big" disabled>You cannot vote for your own team</button>
    : <button type="button" class={'btn big ' + (g.myVote === x.id ? 'solid' : 'yellow')} aria-pressed={g.myVote === x.id} onClick={() => send({ t: 'act', action: { type: 'vote', managerId: x.id } })}>
      {g.myVote === x.id ? `Your vote: ${x.name}` : `Vote for ${x.name}`}</button>
  const waiting = g.managers.filter(x => !x.bot && !g.voted.includes(x.id)).map(x => nameOf(g, x.id, room.you))
  return (
    <>
      <main class="stage">
        <div class="row between"><p>{voter ? 'Which team is the best? Not your own. ' + (g.season ? 'The votes bring the crowd: up to 2.5 rating points for the second half and the playoffs.' : 'The votes are a quarter of the score, the squad rating is the rest.') : 'You are watching. Your vote counts too.'}{waiting.length ? ` Waiting for ${waiting.join(', ')}.` : ''}</p><Left {...t} /></div>
        {wide ? <TeamsView g={g} me={room.you} wide foot={button} /> : (
          <div class="teams">
            <div class="teams-bar"><Tabs g={g} me={room.you} at={m.id} onPick={setPick} /></div>
            <div class="teams-list"><section class="team"><TeamHead g={g} m={m} me={room.you} /><Bench g={g} m={m} /><Pitch g={g} m={m} /></section></div>
          </div>
        )}
      </main>
      <footer class="dock"><div class="dockline"><div class="grow">{wide ? <p class="why">{g.myVote ? 'Your vote is in. You can still change it.' : 'Pick a team.'}</p> : button(m)}</div><Reactions /></div></footer>
    </>
  )
}

/** Drawn as soon as the button is there: a phone only shares what is ready at the tap. */
function Share({ label, name, make }: { label: string; name: string; make: () => Promise<Blob> }) {
  const [blob, setBlob] = useState<Blob | null>(null), [bad, setBad] = useState(false)
  useEffect(() => { let on = true; make().then(b => on && setBlob(b), () => on && setBad(true)); return () => { on = false } }, [])
  if (bad) return null
  return <button type="button" class="btn line" disabled={!blob} onClick={() => void sendPicture(blob!, name)}><span class="row"><Icon name="share" />{label}</span></button>
}
function Done({ g, room, send, isOwner, wide, winner, teams, onTeams }: W & { winner: Manager; teams: boolean; onTeams: () => void }) {
  const o = g.outcome!
  const me = room.you
  const title = g.season ? winner.id === me ? 'You are the champion' : `${winner.name} wins the title` : winner.id === me ? 'You win' : `${winner.name} wins`
  useEffect(() => { play('win'); say(`${winner.name} wins.`) }, [])
  const clubs = withClubs(g), improved = clubs && g.settings.judge === 'improved'
  const order = o.order.map(id => g.managers.find(m => m.id === id)!), s = g.season
  const paid = g.results.filter(x => x.result.how === 'won').map(x => ({ ...x, fair: playerById(g, x.playerId).fair! }))
  const cheap = [...paid].sort((a, b) => (b.fair - b.result.price) - (a.fair - a.result.price))[0]
  const dear = [...paid].sort((a, b) => (b.result.price - b.fair) - (a.result.price - a.fair))[0]
  const close = g.results.filter(x => x.result.wonByMs !== undefined).sort((a, b) => a.result.wonByMs! - b.result.wonByMs!)[0]
  // The gem with the highest ceiling.
  const gem = g.results.filter(x => x.result.how === 'won' && playerById(g, x.playerId).gem)
    .sort((a, b) => (playerById(g, b.playerId).gem!.potential ?? 0) - (playerById(g, a.playerId).gem!.potential ?? 0) || a.result.price - b.result.price)[0]
  const sale = g.managers.flatMap(m => m.sold.map(x => ({ ...x, m }))).filter(x => x.why === 'market' || x.why === 'board').sort((a, b) => b.price - a.price)[0]
  const deal = g.managers.flatMap(m => m.deals.map(d => ({ d, m }))).sort((a, b) => ((playerById(g, b.d.in).value ?? 0) - b.d.paid) - ((playerById(g, a.d.in).value ?? 0) - a.d.paid))[0]
  const painful = g.managers.flatMap(m => m.cards.map(c => ({ c, m }))).filter(x => x.c.money < 0 || x.c.effect.startsWith('Traded for'))
    .sort((a, b) => Number(a.c.money > 0) - Number(b.c.money > 0) || (a.c.money < 0 ? a.c.money - b.c.money : b.c.money - a.c.money))[0]
  const award = (label: string, what: string, who: string, id?: string) => {
    const p = id ? playerById(g, id) : undefined
    return <li key={label}><span class="muted">{label}</span>{p ? <PlayerRow p={p} sub={who} end={what} /> : <div class="prow flat"><span class="grow"><b>{what}</b><span class="muted">{who}</span></span></div>}</li>
  }
  const lot = (label: string, x: typeof cheap) => x && award(label, money(x.result.price), `${nameOf(g, x.result.managerId, me)}. ${verdict(x.result.price, x.fair).text}`, x.playerId)
  const champion = g.managers.find(m => m.id === o.winnerId)
  const two = g.managers.length === 2, most = Math.max(...Object.values(o.votes)), alone = o.votes[o.winnerId] === most
  const what = improved ? 'progress' : 'squad'
  const why = s ? `${seriesLine(g, s.series.at(-1)!, me)} in the Finals.`
    : o.by === 'money' ? 'Level on everything else, so the money left decides.'
    : two ? `The better ${what} wins. With two managers there is no vote.`
    : o.by === 'votes' ? `Not the best ${what} on paper. The votes made the difference.`
    : alone ? `The best ${what}, and nobody had more votes.` : `Fewer votes, but the best ${what} by enough.`
  const mine = g.managers.find(m => m.id === me)
  const signed = (x: number) => `${x < -.05 ? '−' : '+'}${Math.abs(x).toFixed(1)}`
  return (
    <>
      <main class="stage done">
        <div class="crown"><h2 class="winner">{title}</h2><p>{why}</p>
          {!teams && champion && <div class="eleven" role="img" aria-label={`The winning five of ${champion.name}`}>{POSITIONS.map(s => { const p = champion.team[s] && playerById(g, champion.team[s]!.playerId); return p && <Shirt key={s} colors={p.colors} club={p.club} label={s} /> })}</div>}</div>
        <div class="shares">{mine && <Share label="Share my team" name="my-team.png" make={() => teamPicture(g, mine)} />}<Share label="Share the result" name="result.png" make={() => resultPicture(g)} /></div>
        <Kept room={room} send={send} isOwner={isOwner} />
        {teams ? <TeamsView g={g} me={me} wide={wide} /> : <div class="final">
          <ol class="ranking rows">
            {order.map((m, i) => (
              <li key={m.id} class={m.id === o.winnerId ? 'first' : ''}>
                <span class="place">{i + 1}</span>
                <Paddle n={m.paddle} name={m.name} size={30} />
                <div class="grow"><h3>{nameOf(g, m.id, me)}</h3>
                  {s ? <span class="record"><b>{wl(s.table![m.id]!)}</b> <span class="muted">{finishOf(g, m)}</span></span>
                    : <span class="record"><b>{record(o.rating[m.id]!.net)}</b> <span class="muted">{clubs ? `${m.club}, ${record(m.startStrength)} before` : 'over a season'}</span></span>}
                  <span class="muted">Talent {signed(o.rating[m.id]!.talent)}, fit {o.rating[m.id]!.fit > -.05 ? 'perfect' : `${signed(o.rating[m.id]!.fit)}: ${o.rating[m.id]!.bad.map(x => WHY[x.check]).join(', ')}`}</span>
                  <span class="muted">{!two && `${plural(o.votes[m.id] ?? 0, 'vote')}, `}{m.head > 0 && `head start +${m.head.toFixed(1)}, `}{cash(m.money)} left</span></div>
                {s ? <div class="score"><b>{signed(o.rating[m.id]!.net)}</b><small>squad rating</small></div> : !two && <div class="score"><b>{o.points[m.id]!.total.toFixed(1)}</b><small>{o.points[m.id]!.rating.toFixed(1)} squad</small><small>{o.points[m.id]!.votes.toFixed(1)} vote</small></div>}
              </li>
            ))}
          </ol>
          <ul class="awards rows">
            {s?.mvp && award('Finals MVP', `${s.mvp.pts.toFixed(1)} pts`, mvpLine(s.mvp), s.mvp.id)}
            {lot('Best bargain', cheap)}
            {lot('Biggest overpay', dear)}
            {gem && award('Best eye for a gem', money(gem.result.price), `${nameOf(g, gem.result.managerId!, me)}. ${gemText(playerById(g, gem.playerId).gem!)}`, gem.playerId)}
            {sale && award('Best trade', money(sale.price), `${nameOf(g, sale.m.id, me)} cashed in`, sale.playerId)}
            {deal && award('Best midseason move', deal.d.with ? 'Trade' : money(deal.d.paid), `${nameOf(g, deal.m.id, me)}, for ${playerById(g, deal.d.out).name}`, deal.d.in)}
            {close && award('Closest press', `${close.result.wonByMs} ms`, `${nameOf(g, close.result.managerId, me)} for ${playerById(g, close.playerId).name}`)}
            {painful && award('Most painful card', painful.c.title, `${nameOf(g, painful.m.id, me)}. ${painful.c.effect}`)}
          </ul>
        </div>}
      </main>
      <footer class="dock">
        <div class="row">
          <button type="button" class="btn line big grow" onClick={onTeams}>{teams ? 'Results' : 'See the teams'}</button>
          {isOwner && <button type="button" class="btn yellow big grow" onClick={() => send({ t: 'again' })}>Play again</button>}
        </div>
        {!isOwner && <p class="why">The room owner can start a rematch.</p>}
      </footer>
    </>
  )
}
