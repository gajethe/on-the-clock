// The result as a picture, drawn on this device. Nothing is uploaded.
import { render } from 'preact'
import { scoreOf, winnerOf } from '../shared/season'
import { placesFor, POSITIONS, type GameView, type Position, type ViewManager as Manager } from '../shared/types'
import { record } from '../shared/rating'
import { labelOf, Shirt } from './art'
import { download, money } from './lib'
import { playerById, shortName } from './pitch'
import { wl } from './Season'

export const WIDTH = 1080, HEIGHT = 1350
const C = { wall: '#16181C', raised: '#24272D', chalk: '#EDEAE2', ash: '#A3A7AE', strip: '#E4E2DB', ink: '#17181A', lead: '#4C4F54', lamp: '#FF5B35', maple: '#C8995E', seam: '#B28549', paint: '#7D3B26' }
const MAGNET = ['#4A82BD', '#D3A23C', '#4F936C', '#DCD8CE']
const cond = (size: number, weight = 600) => `${weight} ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`, text = (size: number, weight = 400) => `${weight} ${size}px Barlow, sans-serif`
type Ctx = CanvasRenderingContext2D

/** The jersey of the game itself, as a picture. Its letters are drawn afterwards, because a picture cannot use the fonts of the page. */
async function jersey(colors: [string, string] | undefined, club: string | undefined): Promise<HTMLImageElement> {
  const box = document.createElement('div')
  render(<Shirt colors={colors} club={club} label="" />, box)
  const svg = box.querySelector('svg')!
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); svg.setAttribute('width', '300'); svg.setAttribute('height', '300')
  const img = new Image()
  img.src = 'data:image/svg+xml,' + encodeURIComponent(svg.outerHTML)
  await img.decode()
  return img
}
/** Text that never runs out of its space. */
function fit(c: Ctx, s: string, x: number, y: number, max: number, font: (n: number) => string, size: number) {
  let n = size
  for (c.font = font(n); c.measureText(s).width > max && n > 14; c.font = font(n)) n -= 2
  c.fillText(s, x, y)
}
function magnet(c: Ctx, n: number, x: number, y: number, r: number) {
  c.fillStyle = MAGNET[Math.min(4, Math.max(1, n)) - 1]!; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill()
  c.fillStyle = C.ink; c.textAlign = 'center'; c.font = cond(r * 1.25, 700); c.fillText(String(n), x, y + r * .44); c.textAlign = 'left'
}
function plate(c: Ctx, s: string, x: number, y: number, size: number, max: number) {
  c.font = cond(size); let n = size
  while (c.measureText(s).width > max - 20 && n > 16) { n -= 2; c.font = cond(n) }
  const w = c.measureText(s).width + 20
  c.fillStyle = C.strip; c.fillRect(x - w / 2, y, w, size + 10); c.fillStyle = C.ink; c.textAlign = 'center'; c.fillText(s, x, y + size * .5 + 5 + n * .34); c.textAlign = 'left'
}
const SPOTS: Record<Position, [number, number]> = { C: [.3, .2], PF: [.7, .25], SF: [.15, .5], SG: [.85, .53], PG: [.5, .74] }
function court(c: Ctx, x: number, y: number, w: number, h: number) {
  c.save(); c.beginPath(); c.roundRect(x, y, w, h, 20); c.clip()
  c.fillStyle = C.maple; c.fillRect(x, y, w, h); c.strokeStyle = C.seam; c.lineWidth = 2
  for (let i = 0; i <= 25; i++) { const at = x + i * w / 25; c.beginPath(); c.moveTo(at, y); c.lineTo(at, y + h); c.moveTo(at, y + ((i * 173) % 230 + 20) / 470 * h); c.lineTo(at + w / 25, y + ((i * 173) % 230 + 20) / 470 * h); c.stroke() }
  c.fillStyle = C.paint; c.fillRect(x + w * .34, y, w * .32, h * .4)
  c.strokeStyle = 'rgb(255 250 240 / .85)'; c.lineWidth = 4; c.strokeRect(x + w * .34, y - 4, w * .32, h * .4 + 4)
  c.beginPath(); c.ellipse(x + w / 2, y + h * .4, w * .12, h * .127, 0, 0, Math.PI); c.stroke()
  c.beginPath(); c.moveTo(x + w * .06, y); c.lineTo(x + w * .06, y + h * .3); c.bezierCurveTo(x + w * .2, y + h * .78, x + w * .8, y + h * .78, x + w * .94, y + h * .3); c.lineTo(x + w * .94, y); c.stroke()
  c.beginPath(); c.ellipse(x + w / 2, y + h, w * .12, h * .127, 0, Math.PI, 2 * Math.PI); c.stroke()
  c.strokeStyle = C.lamp; c.lineWidth = 5; c.beginPath(); c.arc(x + w / 2, y + h * .1, 16, 0, 7); c.stroke()
  c.restore()
}
async function sheet(draw: (c: Ctx) => Promise<void>): Promise<Blob> {
  const canvas = document.createElement('canvas'); canvas.width = WIDTH; canvas.height = HEIGHT
  const c = canvas.getContext('2d')!
  await Promise.all([document.fonts.load(cond(40)), document.fonts.load(text(30)), document.fonts.load(text(30, 600))])
  c.fillStyle = C.wall; c.fillRect(0, 0, WIDTH, HEIGHT)
  await draw(c)
  c.fillStyle = C.ash; c.font = text(26); c.fillText(location.host, 60, HEIGHT - 44); c.textAlign = 'right'; c.fillText('On the Clock', WIDTH - 60, HEIGHT - 44); c.textAlign = 'left'
  return new Promise((done, no) => canvas.toBlob(b => b ? done(b) : no(new Error('no picture')), 'image/png'))
}

/** What a team did in the end, in a few words. */
export function finishOf(g: GameView, m: Manager): string {
  const s = g.season, o = g.outcome!
  if (!s) return m.id === o.winnerId ? 'Winner' : `Place ${o.order.indexOf(m.id) + 1} of ${g.managers.length}`
  if (m.id === o.winnerId) return 'Champion'
  const lost = s.series.find(x => (x.a === m.id || x.b === m.id) && winnerOf(x) !== m.id)
  if (!lost) return `Place ${o.order.indexOf(m.id) + 1}`
  const [a, b] = scoreOf(lost)
  return `Lost the ${lost.round === 'final' ? 'Finals' : 'semifinal'} ${Math.max(a, b)}–${Math.min(a, b)}`
}
const bought = (g: GameView, m: Manager) => g.results.filter(x => x.result.managerId === m.id && x.result.how === 'won').map(x => ({ p: playerById(g, x.playerId), price: x.result.price }))

export const teamPicture = (g: GameView, m: Manager) => sheet(async c => {
  const champion = m.id === g.outcome!.winnerId, games = g.season?.table?.[m.id], buys = bought(g, m), best = buys.filter(x => x.p.fair !== undefined).sort((a, b) => b.p.fair! - b.price - (a.p.fair! - a.price))[0]
  magnet(c, m.paddle, 100, 112, 44)
  c.fillStyle = C.chalk; fit(c, m.name, 168, 136, 480, n => cond(n), 84)
  c.textAlign = 'right'; c.fillStyle = champion ? C.lamp : C.chalk; fit(c, finishOf(g, m), WIDTH - 60, 106, 400, n => cond(n), champion ? 68 : 46)
  c.fillStyle = C.ash; c.font = text(30); c.fillText(games ? `${wl(games)} in the season` : `${record(g.outcome!.rating[m.id]!.net)} on paper`, WIDTH - 60, 148); c.textAlign = 'left'
  const x = 60, y = 196, w = 960, h = g.settings.bench ? 706 : 880
  court(c, x, y, w, h)
  for (const slot of POSITIONS) {
    const p = m.team[slot] && playerById(g, m.team[slot]!.playerId)
    if (!p) continue
    const [fx, fy] = SPOTS[slot], cx = x + fx * w, top = y + fy * h - 84
    c.drawImage(await jersey(p.colors, p.club), cx - 84, top, 168, 168)
    plate(c, slot, cx, top + 72, 36, 90)
    plate(c, shortName(p.name!), cx, top + 164, 34, 290)
  }
  const bench = placesFor(g.settings.bench).flatMap(s => m.subs[s] ? [playerById(g, m.subs[s]!.playerId)] : [])
  for (const [i, p] of bench.entries()) {
    const cw = 960 / bench.length, cx = 60 + cw * (i + .5)
    c.drawImage(await jersey(p.colors, p.club), cx - 44, 922, 88, 88)
    c.fillStyle = C.chalk; c.textAlign = 'center'; fit(c, shortName(p.name!), cx, 1042, cw - 16, n => cond(n), 28); c.fillStyle = C.ash; c.font = text(22); c.fillText(labelOf(p), cx, 1070); c.textAlign = 'left'
  }
  const spent = buys.reduce((n, b) => n + b.price, 0) + m.deals.reduce((n, d) => n + d.paid, 0), facts: [string, string][] = [['Spent', money(spent)], ['Squad rating', `${g.outcome!.rating[m.id]!.net < 0 ? '−' : '+'}${Math.abs(g.outcome!.rating[m.id]!.net).toFixed(1)}`]]
  if (best) facts.push(['Best buy', `${shortName(best.p.name!)}, ${money(best.price)}, worth ${money(best.p.fair!)}`])
  c.fillStyle = C.raised; c.beginPath(); c.roundRect(60, 1108, 960, 134, 16); c.fill()
  let at = 92
  for (const [k, v] of facts) { c.fillStyle = C.ash; c.font = text(26); c.fillText(k, at, 1156); c.fillStyle = C.chalk; const room = k === 'Best buy' ? WIDTH - 92 - at : 220; fit(c, v, at, 1212, room, n => cond(n), 48); at += k === 'Spent' ? 190 : 230 }
})

export const resultPicture = (g: GameView) => sheet(async c => {
  const o = g.outcome!, s = g.season, champion = g.managers.find(m => m.id === o.winnerId)!, n = o.order.length, final = s?.series.at(-1)
  c.fillStyle = C.ash; c.font = text(32); c.fillText(s ? 'Champion' : 'Winner', 60, 92)
  c.fillStyle = C.lamp; fit(c, champion.name, 60, 196, 960, k => cond(k), 116)
  if (final) {
    const [a, b] = scoreOf(final), lost = g.managers.find(m => m.id === (winnerOf(final) === final.a ? final.b : final.a))!, mvp = s?.mvp
    c.fillStyle = C.chalk; fit(c, `Beat ${lost.name} ${Math.max(a, b)}–${Math.min(a, b)} in the Finals${mvp ? `. Finals MVP ${playerById(g, mvp.id).name}, ${mvp.pts.toFixed(1)} points a game` : ''}`, 60, 252, 960, k => text(k), 32)
  }
  const top = 296, each = Math.min(420, (1270 - top) / n)
  for (const [i, id] of o.order.entries()) {
    const m = g.managers.find(x => x.id === id)!, y = top + i * each, first = !i, t = s?.table?.[id]
    c.fillStyle = first ? C.strip : C.raised; c.beginPath(); c.roundRect(60, y, 960, each - 16, 16); c.fill()
    magnet(c, m.paddle, 116, y + 52, 30)
    c.fillStyle = first ? C.ink : C.chalk; fit(c, m.name, 164, y + 66, 420, k => cond(k), 48)
    c.textAlign = 'right'; fit(c, `${t ? `${wl(t)}, ` : ''}${finishOf(g, m)}`, 992, y + 64, 400, k => cond(k), 38); c.textAlign = 'left'
    const size = Math.min(220, each - 136)
    for (const [k, slot] of POSITIONS.entries()) {
      const p = m.team[slot] && playerById(g, m.team[slot]!.playerId), cx = 60 + 960 / 5 * (k + .5)
      if (!p) continue
      c.drawImage(await jersey(p.colors, p.club), cx - size / 2, y + 88, size, size)
      c.fillStyle = first ? C.ink : C.chalk; c.textAlign = 'center'; fit(c, shortName(p.name!), cx, y + 88 + size + 24, 180, q => cond(q), 26); c.textAlign = 'left'
    }
  }
})

/** The share sheet on a phone, a file on a computer. */
export async function sendPicture(blob: Blob, name: string): Promise<void> {
  const file = new File([blob], name, { type: 'image/png' })
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return } catch (e) { if ((e as Error).name === 'AbortError') return }
  }
  download(name, blob)
}
