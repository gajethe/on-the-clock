// House rules: every value is shown and changed in place.
import { SCENARIO } from '../shared/clubs'
import type { Settings } from '../shared/types'
import { Icon } from './icons'
import { money, plural } from './lib'

type Set = (patch: Partial<Settings>) => void
const minutes = (s: number) => s ? `${s / 60} min` : 'Off'

function Rule({ name, help, wide, children }: { name: string; help?: string; wide?: boolean; children: preact.ComponentChildren }) {
  return <div class={wide ? 'rule stack' : 'rule'}><div class="grow"><b>{name}</b>{help && <span class="muted">{help}</span>}</div>{children}</div>
}
function Stepper({ name, v, min, max, step, show, off, on }: { name: string; v: number; min: number; max: number; step: number; show: (v: number) => string; off: boolean; on: (v: number) => void }) {
  return (
    <div class="step" role="group" aria-label={name}>
      <button type="button" aria-label={`${name}: less`} disabled={off || v <= min} onClick={() => on(Math.max(min, v - step))}><Icon name="minus" /></button>
      <output>{show(v)}</output>
      <button type="button" aria-label={`${name}: more`} disabled={off || v >= max} onClick={() => on(Math.min(max, v + step))}><Icon name="plus" /></button>
    </div>
  )
}
function Choice<T extends string | number>({ name, v, opts, off, on }: { name: string; v: T; opts: [T, string][]; off: boolean; on: (v: T) => void }) {
  return (
    <div class="seg" role="group" aria-label={name}>
      {opts.map(([id, label]) => <button type="button" key={id} aria-pressed={v === id} disabled={off} onClick={() => on(id)}>{label}</button>)}
    </div>
  )
}
function Switch({ name, v, off, on }: { name: string; v: boolean; off: boolean; on: (v: boolean) => void }) {
  return <button type="button" class="switch" role="switch" aria-checked={v} aria-label={name} disabled={off} onClick={() => on(!v)}><i aria-hidden="true" /><span>{v ? 'On' : 'Off'}</span></button>
}

export function Rules({ s, set, isOwner }: { s: Settings; set: Set; isOwner: boolean }) {
  const clubs = s.scenario !== 'blank', off = !isOwner, classic = s.mode === 'classic'
  const story = SCENARIO[s.scenario].set
  const changed = Object.entries(story).some(([k, v]) => k !== 'mode' && s[k as keyof Settings] !== v)
  return (
    <details class="rules">
      <summary><span class="grow"><h2>House rules</h2><span class="muted">{clubs ? s.budget ? `${money(s.budget)} extra` : 'Real cap room' : `${money(s.budget)} to start`}, last option {money(s.lastFee)}{changed ? ', changed' : ''}</span></span><Icon name="down" /></summary>
      {off && <p class="muted">Only the room owner can change these.</p>}
      {isOwner && changed && <button type="button" class="btn line small" onClick={() => set(story)}>Reset to the story</button>}

      <h3>Money</h3>
      <Rule name={clubs ? 'Extra money' : 'Start money'} help={clubs ? 'On top of the real room each payroll leaves under the second apron.' : undefined}>
        <Stepper name="Start money" v={s.budget} min={clubs ? -200 : 60} max={1000} step={clubs ? 10 : 4} show={money} off={off} on={budget => set({ budget })} /></Rule>
      <Rule name="Show all budgets" help="Off: everybody sees only their own money until the end.">
        <Switch name="Show all budgets" v={s.showMoney} off={off} on={showMoney => set({ showMoney })} /></Rule>
      {clubs && <Rule name="A trade frees" help="Of his real salary. An overpaid player frees less.">
        <Stepper name="A trade frees" v={s.resale} min={50} max={150} step={5} show={v => `${v}%`} off={off} on={resale => set({ resale })} /></Rule>}
      <Rule name="Last option price" help={clubs ? 'No player goes for less.' : 'What you pay if you miss out.'}>
        <Stepper name="Last option price" v={s.lastFee} min={2} max={20} step={2} show={money} off={off} on={lastFee => set({ lastFee })} /></Rule>
      {clubs && <Rule name="Help the weaker roster" help="It starts with a little more money and a head start in rating points.">
        <Switch name="Help the weaker roster" v={s.balance} off={off} on={balance => set({ balance })} /></Rule>}

      <Rule name="Big market tax" help="Lakers, Knicks, Celtics and Warriors players open 10% higher.">
        <Switch name="Big market tax" v={s.tax} off={off} on={tax => set({ tax })} /></Rule>

      {clubs && <>
        <h3>Trading</h3>
        <Rule name="At least" help="Of your starting five. Everybody needs the auction.">
          <Stepper name="Trade at least" v={s.minSales} min={0} max={5} step={1} show={v => plural(v, 'player')} off={off} on={minSales => set({ minSales })} /></Rule>
        <Rule name="At most">
          <Stepper name="Trade at most" v={s.maxSales} min={0} max={12} step={1} show={v => plural(v, 'player')} off={off} on={maxSales => set({ maxSales })} /></Rule>
        <Rule name="Time to decide" help="For each position. The bench gets half as much again." wide>
          <Choice name="Time to decide" v={s.sellSec} opts={[15, 20, 30, 45, 60].map(x => [x, `${x}s`])} off={off} on={sellSec => set({ sellSec })} /></Rule>
      </>}

      <h3>Cards</h3>
      <Rule name="When they are dealt" help={clubs ? 'A front office card at the start. Finance cards come between the rounds: one early, the second later. Nobody knows when.' : undefined} wide>
        <Choice name="Cards" v={s.cards} opts={clubs ? [['off', 'None'], ['start', 'One finance card'], ['both', 'Two finance cards']] : [['off', 'Never'], ['start', 'Before'], ['both', 'Before and halfway']]} off={off} on={cards => set({ cards })} /></Rule>
      {s.cards !== 'off' && <Rule name="Same cards for all" help="No luck of the draw between you.">
        <Switch name="Same cards for all" v={s.sameCards} off={off} on={sameCards => set({ sameCards })} /></Rule>}

      <h3>Auction</h3>
      {classic ? <>
        <Rule name="Bidding clock" wide><Choice name="Bidding clock" v={s.bidSec} opts={[15, 20, 30, 45, 60].map(x => [x, `${x}s`])} off={off} on={bidSec => set({ bidSec })} /></Rule>
        <Rule name="Sealed final" help="Two left: one secret bid each."><Switch name="Sealed final" v={s.sealedFinal} off={off} on={sealedFinal => set({ sealedFinal })} /></Rule>
      </> : <Rule name="Buy button" help="A short hold guards against slips." wide>
        <Choice name="Buy button" v={s.tap} opts={[['instant', 'Instant'], ['hold', 'Hold']]} off={off} on={tap => set({ tap })} /></Rule>}
      {clubs && <Rule name="Options per position" help="How many can come up for one place. Auto is one for every manager.">
        <Stepper name="Options per position" v={s.perPosition} min={0} max={4} step={1} show={v => v ? String(v) : 'Auto'} off={off} on={perPosition => set({ perPosition })} /></Rule>}
      {!clubs && <Rule name="Study time" wide><Choice name="Study time" v={s.studySec} opts={[0, 60, 180, 300, 600].map(x => [x, minutes(x)])} off={off} on={studySec => set({ studySec })} /></Rule>}
      {!clubs && s.studySec > 0 && <Rule name="Show the last options" help="While studying."><Switch name="Show the last options" v={s.showLast} off={off} on={showLast => set({ showLast })} /></Rule>}
      <Rule name="Between players" help="Time on the rosters." wide><Choice name="Between players" v={s.breakSec} opts={[5, 10, 20, 30].map(x => [x, `${x}s`])} off={off} on={breakSec => set({ breakSec })} /></Rule>

      <h3>The end</h3>
      <Rule name="Who wins" help={s.winner === 'playoffs' ? '82 games and best-of-seven series. The better squad is the favourite, not the sure winner. The vote gives a team the crowd.' : 'Three quarters squad rating, one quarter vote. No games.'} wide>
        <Choice name="Who wins" v={s.winner} opts={[['playoffs', 'Playoffs'], ['score', 'Rating and vote']]} off={off} on={winner => set({ winner })} /></Rule>
      {s.winner === 'playoffs' && <Rule name="Midseason trades" help="After 41 games, for each manager.">
        <Stepper name="Midseason trades" v={s.deals} min={0} max={4} step={1} show={v => v ? String(v) : 'None'} off={off} on={deals => set({ deals })} /></Rule>}
      {clubs && s.winner === 'score' && <>
        <Rule name="What the squad rating counts" help="It makes three quarters of the final score." wide><Choice name="Judge" v={s.judge} opts={[['best', 'Best team'], ['improved', 'Most improved']]} off={off} on={judge => set({ judge })} /></Rule>
      </>}
      <h3>Host</h3>
      <Rule name="Who runs it" help="A human host does not bid." wide><Choice name="Host" v={s.host} opts={[['computer', 'The computer'], ['owner', 'The room owner']]} off={off} on={host => set({ host })} /></Rule>
    </details>
  )
}
