// How the five fit, in words. The rating itself stays hidden until the vote is over.
import { fitSoFar, HIGH, LOW, MARK, marksOf, type Fit } from '../shared/rating'
import { POSITIONS, type GameView, type ViewManager as Manager, type Position, type PublicPlayer } from '../shared/types'
import { playerById } from './lookup'

/** "Playmaker, shooter" */
export const marksLine = (p: PublicPlayer) => { const x = marksOf(p).map(m => MARK[m]).join(', '); return x && x[0] + x.slice(1).toLowerCase() }
export const WHY: Record<string, string> = { few: 'nobody to create shots', many: 'too many want the ball', stars: 'two star scorers share one ball', shot: 'no shooter', block: 'no shot blocker' }

const fiveOf = (g: GameView, m: Manager) => Object.fromEntries(Object.entries(m.team).map(([s, x]) => [s, playerById(g, x!.playerId)])) as Partial<Record<Position, PublicPlayer>>
function checks(f: Fit, open: number): { name: string; text: string; bad: boolean }[] {
  const bad = (k: string) => f.bad.some(x => x.check === k), wait = open > 0
  return [
    { name: 'Playmaking', text: f.ast < LOW ? 'Nobody creates shots' : f.ast > HIGH ? 'Too many want the ball' : 'In balance', bad: bad('few') || bad('many') },
    { name: 'Star scorers', text: f.stars ? `${f.stars}${bad('stars') ? ', they share one ball' : ''}` : 'None', bad: bad('stars') },
    { name: 'Shooters', text: f.shooters ? String(f.shooters) : wait ? 'None yet' : 'None', bad: !f.shooters },
    { name: 'Shot blockers', text: f.blockers ? String(f.blockers) : wait ? 'None yet' : 'None', bad: !f.blockers },
  ]
}
/** The four checks of your own squad. Open places count as ordinary players. */
export function FitChecks({ g, m }: { g: GameView; m: Manager }) {
  const five = fiveOf(g, m), have = Object.keys(five).length
  if (!have) return null
  const f = fitSoFar(five), real = { ...f, shooters: Object.values(five).filter(p => marksOf(p!).includes('shooter')).length }
  return (
    <dl class="fit" aria-label="How your five fit">
      {checks(have === 5 ? f : real, 5 - have).map(c => <div key={c.name} class={c.bad ? 'bad' : ''}><dt>{c.name}</dt><dd>{c.text}</dd></div>)}
    </dl>
  )
}
/** One line under the player on the clock: what he would do to your five. */
export function fitNote(g: GameView, m: Manager | undefined, p: PublicPlayer): string | undefined {
  if (!m || !(POSITIONS as readonly string[]).includes(p.slot) || m.team[p.slot as Position]?.how === 'won' || !Object.keys(m.team).length) return
  const five = fiveOf(g, m), { [p.slot as Position]: _, ...others } = five
  void _
  const a = fitSoFar(others), b = fitSoFar({ ...others, [p.slot]: p }), d = b.cost - a.cost
  const worst = [...b.bad].map(x => ({ ...x, more: x.cost - (a.bad.find(y => y.check === x.check)?.cost ?? 0) })).sort((x, y) => y.more - x.more)[0]
  if (d > .3 && worst) return `With him: ${WHY[worst.check]}`
  if (d < -.3) return 'He makes your five fit better'
  return Object.keys(others).length > 1 ? 'He fits your five' : undefined
}
