// Serves dist with a fake WebSocket that runs the real rules in the page, then photographs and checks every screen.
// Usage: node build.mjs && node test/ui.mjs [filter]      Screenshots go to $SHOTS or /tmp/on-the-clock-ui.
import { createServer } from 'node:http'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { existsSync, readdirSync } from 'node:fs'
import { join, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cpus } from 'node:os'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = process.env.SHOTS || '/tmp/on-the-clock-ui'
const only = process.argv[2]
await mkdir(out, { recursive: true })

const rules = (await build({
  stdin: { contents: `export * from './src/shared/game'; export * from './src/shared/types'; export * from './src/shared/history'; export { STARTER, STARTER_INFOS } from './src/shared/starter'; export { listProblems } from './src/shared/draw'; export { clubsOf, clubsFor, gameProblems, startMoney, SCENARIO } from './src/shared/clubs'; export { offerFor } from './src/shared/value'; export { change, optionsFor } from './src/shared/options'`, resolveDir: root, loader: 'ts' },
  bundle: true, write: false, format: 'iife', globalName: 'DD',
})).outputFiles[0].text

/** Runs inside the page. */
function fakeServer(scene) {
  if (!scene) return
  const D = window.DD
  let seed = scene.seed ?? 7
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const names = ['Alex', 'Raka', 'Sari', 'Bimo']
  const who = names.slice(0, scene.managers ?? 3).map((name, i) => ({ id: i ? 'm' + i : 'me', name, paddle: i + 1, bot: i > 0 }))
  const story = scene.story ?? 'blank'
  const settings = { ...D.DEFAULT_SETTINGS, ...(scene.story ? D.SCENARIO[story].set : {}), scenario: story, mode: scene.mode ?? 'classic', ...scene.settings }
  const photo = c => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="240"><rect width="200" height="240" fill="${c}"/><circle cx="100" cy="95" r="52" fill="#d9a77c"/><path d="M20 240q10-90 80-90t80 90z" fill="#333"/></svg>`)
  const list = D.STARTER.map((p, i) => ({
    ...p, number: p.number ?? (i % 4 ? 2 + i % 27 : undefined),
    ...(scene.photos && { photo: photo(['#8aa', '#a88', '#88a'][i % 3]) }),
  }))
  const facts = D.STARTER_INFOS
  const clubs = () => D.clubsOf(list, settings, facts)
  if (story !== 'blank') {
    const plan = D.clubsFor(story, clubs(), who.length)
    who.forEach((w, i) => { w.club = plan[i] })
  }
  let g = null

  function run() {
    let t = 1_000_000
    g = D.newGame(who.map(w => ({ ...w, bot: true })), list, settings, t, rng, facts)
    const stop = scene.until, sales = () => g.results.length
    for (let i = 0; i < 6000; i++) {
      const r = g.round, me = g.managers[0]
      const sealed = r?.sealed, bidding = g.phase === 'bidding', at = m => D.signingAt(m, r.slot), free = r && !['won', 'last', 'floor'].includes(at(me)?.how), inStage = !scene.bench || g.stage === 'bench'
      const empty = r && (!at(me) || (scene.replacing && at(me).how === 'squad'))
      const hit = inStage && (
        stop === 'cards' ? g.phase === 'cards' && (scene.halfway ? g.stage === 'auction' : scene.finance ? !!g.sale : true) :
        stop === 'market' ? g.phase === 'market' && !!g.sale.call === !!scene.call && g.sale.open === !(scene.reveal || scene.call) && (!scene.slot || g.sale.slot === scene.slot) && g.sale.past.length >= (scene.past ?? 0) :
        stop === 'study' ? g.phase === 'study' :
        stop === 'teams' ? g.phase === 'teams' && sales() >= (scene.sales ?? 0) :
        stop === 'back' ? g.phase === 'teams' && !g.round && g.returned.length > 0 :
        stop === 'wheel' ? g.phase === 'wheel' && sales() >= (scene.sales ?? 3) && empty :
        stop === 'open' ? g.phase === 'wheel' && sales() >= (scene.sales ?? 3) && empty && !sealed && (!scene.replacing || at(me)) :
        stop === 'lead' ? bidding && !sealed && r.bids.length >= 2 && r.leaderId && r.leaderId !== 'me' && empty && sales() >= (scene.sales ?? 3) :
        stop === 'has' ? bidding && me.team[r.slot] && me.team[r.slot].how !== 'squad' && sales() >= 3 :
        stop === 'sealed' ? g.phase === 'wheel' && sealed && !me.team[r.slot] :
        stop === 'sold' ? g.phase === 'sold' && r.result.how === 'won' && sales() >= (scene.sales ?? 3) && !r.result.lasts :
        stop === 'replaced' ? g.phase === 'sold' && r.result.replaced :
        stop === 'last' ? g.phase === 'sold' && r.result.lasts && sales() >= 2 :
        stop === 'show' ? g.phase === 'show' :
        stop === 'half' || stop === 'trade' || stop === 'season' ? g.phase === stop :
        stop === 'playoffs' ? g.phase === 'playoffs' && g.season.night >= (scene.nights ?? 0) && (!scene.final || g.season.night >= Math.max(0, ...g.season.series.filter(x => x.round === 'semi').map(x => x.games.length)) + scene.final) :
        stop === 'vote' ? g.phase === 'vote' :
        stop === 'done' ? g.phase === 'done' : stop === 'benchstart' ? g.phase === 'teams' && !g.round : false)
      if (hit) break
      if (g.phase === 'vote') for (const m of g.managers) g.votes[m.id] ??= m.id === 'me' ? 'm1' : 'me'
      const next = D.nextAt(g)
      if (next === null) throw new Error('Scene never reached: ' + stop)
      t = next
      D.tick(g, t, rng)
    }
    const me = g.managers[0]
    me.bot = false
    g.bot = null
    if (stop === 'market') {
      if (!scene.reveal) {
        me.plan = { sell: D.mustSell(g, me) ? D.onSale(g, me) : [], use: [] }
        if (scene.choose) D.act(g, 'me', { type: 'decide', sell: true, use: scene.choose === 'use' }, t, rng, true)
        for (const id of D.onSale(g, me).slice(0, scene.spares ?? 0)) D.act(g, 'me', { type: 'sell', playerId: id, on: true }, t, rng, true)
        // The choices are on the table, with the players who are offered.
        if (scene.offer) { t = g.until; D.tick(g, t, rng) }
      }
      if (g.sale.picking) delete g.sale.picks.me
      if (scene.pick !== undefined) D.act(g, 'me', { type: 'pick', playerId: scene.pick === null ? null : g.sale.lots[scene.pick] }, t, rng, true)
      // Everybody goes for the same player.
      if (scene.war) { for (const m of g.managers) g.sale.picks[m.id] = g.sale.lots[0]; t = g.until; D.tick(g, t, rng); while (g.phase !== 'bidding') { t = D.nextAt(g); D.tick(g, t, rng) } }
    }
    if (stop === 'trade') {
      const say = a => { const e = D.act(g, 'me', a, t, rng, true); if (e) throw new Error('Scene: ' + e) }, w = g.window
      const lot = scene.lot && [...w.lots].filter(id => g.players.find(p => p.id === id).position === 'PG').sort((a, b) => w.asks[b] - w.asks[a])[0]
      if (scene.lot === 'no') { me.money = 60; say({ type: 'haggle', playerId: lot, price: Math.max(2, w.floors[lot] - 6) }) }
      if (scene.lot === 'yes') { me.money = 60; say({ type: 'haggle', playerId: lot, price: w.floors[lot] }) }
      if (scene.lot === 'over') for (let i = 0; i < 3; i++) say({ type: 'haggle', playerId: lot, price: 2 })
      if (scene.lot === 'ask') me.money = 80
      if (scene.offered) {
        const a = g.managers[1]; me.money = 30; a.money = 30; w.bots = []
        out: for (const give of Object.values(a.team)) for (const get of Object.values(me.team)) if (!D.act(g, 'm1', { type: 'offer', to: 'me', give: give.playerId, get: get.playerId, cash: 4 }, t, rng, false)) break out
        w.news.push({ from: 'm1', with: null, in: w.lots[0], out: me.team.PG.playerId })
      }
      w.bots = []
    }
    // Move the clocks so that "now" is `elapsed` ms after the moment reached.
    let from = t
    if (stop === 'open' || stop === 'sealed' || scene.war) from = g.round.opensAt
    g.pausedAt = from + (scene.elapsed ?? 0)
    D.resume(g, Date.now())
    if (scene.left) g.round.endsAt = Date.now() + scene.left
    D.tick(g, Date.now(), rng)
    if (scene.paused) D.pause(g, Date.now())
    if (scene.replay) Object.assign(g.round.result, { runnerUpId: g.managers.find(m => m.id !== g.round.result.managerId).id, wonByMs: 42 })
    // Two cases that computers seldom produce.
    if (scene.nobody) { g.round.result = { managerId: null, price: 0, how: 'unsold' }; for (const m of g.managers) for (const [k, x] of Object.entries(m.team)) if (x.playerId === g.round.playerId) delete m.team[k] }
    if (scene.manyLasts) {
      const first = g.round.result.lasts[0]
      const other = g.players.find(p => p.name && p.id !== first.playerId && p.slot === g.players.find(x => x.id === first.playerId).slot)
      g.round.result.lasts.push({ managerId: g.managers.find(m => m.id !== first.managerId).id, playerId: other.id, price: first.price })
    }
  }

  let you = scene.you === undefined ? 'me' : scene.you
  if (scene.until) run()
  const seats = who.map((w, i) => ({ ...w, extra: 0, connected: true, bot: i > 0 })).slice(0, scene.until ? undefined : scene.seated ?? 2)
  const view = () => {
    const lobby = !g
    const money = D.startMoney(seats, list, settings, facts)
    return {
      code: 'K7QFB', you, watcherId: 'w1', owner: 'me', status: g ? 'playing' : 'lobby', seats, watchers: 1, settings, group: scene.group ? { name: 'Friday Night', code: you ? 'ABCDEFGH' : null } : null, kept: !!scene.kept,
      list: { name: 'Starter list', count: list.length, photos: scene.photos ? list.length : 0 },
      clubs: lobby ? clubs() : [], money: lobby ? money : [],
      listProblems: scene.problems ?? (lobby && seats.length > 1 ? D.gameProblems(list, seats, settings) : []), game: g && D.viewGame(g, you ?? 'w1'), serverNow: Date.now(),
    }
  }
  window.__sent = []
  window.__advance = () => { for (let i = 0; i < 4 && g.phase !== 'wheel'; i++) D.tick(g, D.nextAt(g), rng) }
  window.WebSocket = class {
    static OPEN = 1
    readyState = 1
    constructor() { window.__socket = this; setTimeout(() => this.onopen?.(), 10) }
    emit(m) { this.onmessage?.({ data: JSON.stringify(m) }) }
    close() {}
    send(data) {
      if (data === 'ping') return
      const m = JSON.parse(data)
      window.__sent.push(m)
      if (m.t === 'join') you = 'me'
      if (m.t === 'settings') { if (m.settings.scenario !== settings.scenario) for (const x of seats) delete x.club; Object.assign(settings, m.settings); if (settings.scenario !== 'blank') { const plan = D.clubsFor(settings.scenario, clubs(), seats.length); seats.forEach((x, i) => { x.club ??= plan[i] }) } }
      if (m.t === 'club') seats.find(x => x.id === m.seat).club = m.club
      if (m.t === 'group') scene.group = !!m.code
      if (m.t === 'extra') seats.find(x => x.id === m.seat).extra = m.money
      if (['options', 'swap', 'redraw', 'edit', 'add', 'drop'].includes(m.t)) {
        if (m.t === 'options') return this.emit({ t: 'options', slot: m.slot, players: D.optionsFor(g, list, m.slot) })
        const err = D.change(g, m.t === 'redraw' ? { slot: m.slot } : m.t === 'add' ? { add: m.slot, to: m.to, player: m.player } : m.t === 'drop' ? { drop: m.playerId } : m, list, Date.now(), rng)
        if (err) this.emit({ t: 'error', message: err })
      }
      if (m.t === 'react') return this.emit({ t: 'react', from: 'me', emoji: m.emoji })
      if (m.t === 'act' && g && !scene.mute) {
        const err = D.act(g, you ?? 'w1', m.action, Date.now(), rng, true)
        if (err) this.emit({ t: 'error', message: err })
      }
      if (!(scene.silent && m.t === 'act')) setTimeout(() => this.emit({ t: 'room', room: view() }), 10)
    }
  }
}

const starter = await (async () => { const m = { exports: {} }; new Function('module', rules + ';module.exports = DD')(m); return JSON.stringify({ name: 'Starter list', players: m.exports.STARTER, clubs: m.exports.STARTER_INFOS }) })()
// The history of a group: a few games of computers, two or three of them called people.
let past
const history = () => past ??= (() => {
  const m = { exports: {} }; new Function('module', rules + ';module.exports = DD')(m)
  const D = m.exports, games = []
  for (const [k, [names, set]] of [[['Alex', 'Raka', 'Sari'], {}], [['Alex', 'Raka', 'Sari', 'Bimo the Magnificent'], { scenario: 'race' }], [['Raka', 'Alex'], { mode: 'nailbiter', theme: 'west' }], [['Alex', 'Raka', 'Sari'], { winner: 'score', bench: 0 }], [['Sari', 'Alex B', 'Night Owls'], {}]].entries()) {
    let seed = 11 + k; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const settings = { ...D.DEFAULT_SETTINGS, ...(set.scenario ? D.SCENARIO[set.scenario].set : {}), ...set }, plan = set.scenario ? D.clubsFor(set.scenario, D.clubsOf(D.STARTER, settings, D.STARTER_INFOS), names.length) : []
    const g = D.newGame(names.map((name, i) => ({ id: 'm' + i, name, paddle: i + 1, bot: true, ...(plan[i] && { club: plan[i] }) })), D.STARTER, settings, 1e6, rng, D.STARTER_INFOS)
    while (g.phase !== 'done') D.tick(g, D.nextAt(g), rng)
    for (const x of g.managers) x.bot = x.name === 'Night Owls'
    games.unshift(D.pastGame(g, 'g' + k, Date.UTC(2027, 0, 2 + 7 * k)))
  }
  return { code: 'ABCDEFGH', name: 'Friday Night', since: Date.UTC(2026, 11, 31), games }
})()
const dist = join(root, 'dist')
const csp = /Content-Security-Policy: (.*)/.exec(await readFile(join(dist, '_headers'), 'utf8'))[1]
const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.html': 'text/html' }
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname
  if (req.method === 'GET' && path.startsWith('/api/groups/')) {
    const code = path.split('/')[3], view = code === 'ABCDEFGH' ? history() : code === 'EMPTYYYY' ? { ...history(), code, games: [] } : null
    res.writeHead(view ? 200 : 404, { 'content-type': 'application/json' }); return res.end(JSON.stringify(view ?? { error: 'No group has this code.' }))
  }
  if (req.method === 'POST') {
    let text = ''; for await (const part of req) text += part
    if (path.startsWith('/api/groups/')) {
      const c = JSON.parse(text), h = history(), bad = c.do === 'merge' && h.games.some(g => [c.from, c.to].every(n => g.teams.some(t => t.name === n)))
      res.writeHead(bad ? 400 : 200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(bad ? { error: 'They played in the same game, so they are two people.' } : c.do === 'delete' ? { gone: true } : { ...h, games: h.games.filter(g => g.id !== c.id).map(g => JSON.parse(JSON.stringify(g).replaceAll(`"${c.from}"`, `"${c.to}"`))) }))
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    if (path === '/api/groups') return res.end('{"code":"ABCDEFGH","name":"Friday Night"}')
    return res.end(path === '/api/rooms' ? '{"code":"K7QFB"}' : /"read":true/.test(text) ? starter : '{"count":1,"photos":0}')
  }
  let file = join(dist, path)
  if (!extname(path)) file = join(dist, 'index.html')
  try {
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'content-security-policy': csp })
    res.end(body)
  } catch { res.writeHead(404); res.end() }
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`

const chrome = process.env.CHROMIUM || ['/opt/pw-browsers/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync)
const browser = await chromium.launch({ executablePath: chrome, args: ['--autoplay-policy=no-user-gesture-required'] })
const problems = []
const SIZES = [[390, 844], [360, 640], [1440, 900]]

async function open(scene, [width, height], tag) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: Number(process.env.SCALE ?? 1), hasTouch: width < 700 })
  const page = await context.newPage()
  page.setDefaultTimeout(6000); page.on('console', m => { if ((/404/.test(m.text()) && scene?.path?.includes('NNNN')) || (/status of 400/.test(m.text()) && tag === 'act-group-tidy')) return; if (m.type() === 'error' || m.type() === 'warning') problems.push(`${tag}: console ${m.text()}`) })
  page.on('pageerror', e => problems.push(`${tag}: ${process.env.STACK ? e.stack : e.message}`))
  await page.addInitScript({ content: `${rules};window.DD = DD;(${fakeServer})(${JSON.stringify(scene?.home ? null : scene)});try{localStorage.setItem('otc.name','"Alex"');${scene?.you === null ? '' : `localStorage.setItem('otc.joined','["K7QFB"]')`}${scene?.groups ? `;localStorage.setItem('otc.groups','[{"code":"ABCDEFGH","name":"Friday Night","mine":true},{"code":"EMPTYYYY","name":"Office"}]')` : ''}}catch{}` })
  await page.goto(base + (scene?.path ?? (scene?.home ? '/' : '/r/K7QFB')))
  await page.waitForSelector(scene?.path ? '.grouppage, .center h1' : scene?.home ? '.home' : '.screen', { timeout: 15000 })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(scene?.wait ?? 700)
  return { page, context }
}

async function check(page, tag) {
  const found = await page.evaluate(() => {
    const bad = []
    if (document.documentElement.scrollWidth > innerWidth) bad.push('page scrolls sideways')
    for (const el of document.querySelectorAll('.stage, .sheet-body, .side, .home, .prow, .ticket-text, .figures, .gcard'))
      if (el.scrollWidth > el.clientWidth + 1) bad.push(`sideways scroll in .${el.className}: ${el.scrollWidth} > ${el.clientWidth} ${el.classList.contains("prow") ? el.textContent : ""}`)
    for (const b of document.querySelectorAll('button, input, select, textarea, summary')) {
      const name = b.getAttribute('aria-label') || b.textContent.trim() || b.closest('label')?.textContent.trim()
      if (!name) bad.push('unlabelled ' + b.outerHTML.slice(0, 80))
      const s = b.getBoundingClientRect()
      if (s.width && s.height && b.type !== 'file' && (s.width < 43.5 || s.height < 43.5)) bad.push(`small target ${Math.round(s.width)}x${Math.round(s.height)} "${name}"`)
    }
    // Text against whatever is behind it, 4.5 to 1.
    const rgb = c => (c.match(/[\d.]+/g) ?? [0, 0, 0, 0]).map(Number)
    const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }); return .2126 * r + .7152 * g + .0722 * b }
    const behind = el => {
      const layers = []
      for (let e = el; e; e = e.parentElement) {
        const c = rgb(getComputedStyle(e).backgroundColor)
        if (c.length === 3 || c[3] > 0) { layers.push(c); if (c.length === 3 || c[3] >= .95) break }
      }
      return layers.reverse().reduce((under, c) => { const a = c[3] ?? 1; return [0, 1, 2].map(i => c[i] * a + under[i] * (1 - a)) }, [22, 24, 28])
    }
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('svg, .flies, input, textarea, .stamp, .plus') || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue
      const box = el.getBoundingClientRect(), style = getComputedStyle(el)
      if (!box.width || !box.height || style.visibility === 'hidden' || box.bottom < 0 || box.top > innerHeight) continue
      const a = lum(rgb(style.color).slice(0, 3)), b = lum(behind(el)), ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05)
      if (ratio < 4.5) bad.push(`contrast ${ratio.toFixed(2)} "${el.textContent.trim().slice(0, 40)}" .${el.className}`)
    }
    for (const b of document.querySelectorAll('.dock button')) {
      const s = b.getBoundingClientRect()
      if (s.width && (s.bottom > innerHeight + 1 || s.right > innerWidth + 1)) bad.push('button off screen: ' + b.textContent)
      if (s.width && b.scrollWidth > b.clientWidth + 1) bad.push('text too wide: ' + b.textContent)
    }
    return bad
  })
  problems.push(...found.map(x => `${tag}: ${x}`))
  // A note, not a failure: the part above the buttons needs scrolling.
  const over = await page.evaluate(() => { const s = document.querySelector('.screen.bidding .stage, .screen.wheel .stage, .screen.sold .stage'); return s ? s.scrollHeight - s.clientHeight : 0 })
  if (over > 4) console.log(`note ${tag}: stage scrolls ${over}px`)
}

const click = sel => async page => { await page.click(sel); await page.waitForTimeout(400) }
const CSV = 'name,position,club,club_color,trim_color,country,value_m,age,award,photo\n' +
  Array.from({ length: 30 }, (_, i) => `Test Man ${String.fromCharCode(65 + i % 26)}${i},${['PG', 'SG', 'SF', 'PF', 'C'][i % 5]},Club ${i % 5},${['red', 'blue', 'white', 'yellow', 'green'][i % 5]},,USA,${i + 3},${18 + i % 15},,`).join('\n') +
  '\nBroken row,XX,Nowhere,,,,abc,,,\n'

const both = ['classic', 'nailbiter']
const rebuild = { story: 'rebuild' }, debt = { story: 'verdict' }
const openStory = async p => { await p.click('[aria-label=Story] >> text=Change') }
const openEditor = async p => { await p.click('text=Edit, add or remove players'); await p.waitForSelector('.sheet .prow') }
const SCENES = [
  { name: 'home', home: true },
  { name: 'legend-study', until: 'study', settings: { theme: 'legends' } },
  { name: 'legend-both', until: 'study', settings: { theme: 'both' } },
  { name: 'legend-lot', until: 'lead', managers: 4, settings: { theme: 'legends' } },
  { name: 'legend-sheet', until: 'study', managers: 4, settings: { theme: 'legends' }, after: async p => { await p.click('.catalogue button.prow >> nth=1'); await p.waitForSelector('.sheet'); await p.locator('text=/A bar is his place/').first().scrollIntoViewIfNeeded(); await p.waitForTimeout(300) } },
  { name: 'legend-themes', after: async p => { await p.locator('[aria-label="Player pool"]').getByText('Change').click(); await p.locator('text=All-time greats').scrollIntoViewIfNeeded(); await p.waitForTimeout(200) } },
  { name: 'home-groups', home: true, groups: true },
  { name: 'group', home: true, path: '/g/ABCDEFGH', groups: true },
  { name: 'group-more', home: true, path: '/g/ABCDEFGH', groups: true, after: async p => { await p.click('.past summary >> nth=1'); await p.click('.manage summary'); await p.locator('.past[open]').scrollIntoViewIfNeeded(); await p.waitForTimeout(200) } },
  { name: 'group-manage', home: true, path: '/g/ABCDEFGH', groups: true, after: async p => { await p.click('.manage summary'); await p.locator('text=The whole group').scrollIntoViewIfNeeded(); await p.waitForTimeout(200) } },
  { name: 'group-empty', home: true, path: '/g/EMPTYYYY' },
  { name: 'group-gone', home: true, path: '/g/NNNNNNNN' },
  { name: 'lobby-group', group: true, after: async p => { await p.locator('[aria-label=History]').scrollIntoViewIfNeeded(); await p.waitForTimeout(200) } },
  { name: 'lobby-history', groups: true, after: async p => { await p.locator('[aria-label=History]').scrollIntoViewIfNeeded(); await p.waitForTimeout(200) } },
  { name: 'done-kept', until: 'done', group: true, kept: true, settings: { winner: 'score' } },
  { name: 'home-how', home: true, after: click('.how summary') },
  { name: 'lobby', seated: 3 },
  { name: 'lobby-story', seated: 3, after: async p => { await openStory(p); await p.locator('.stories').scrollIntoViewIfNeeded() } },
  { name: 'lobby-theme', seated: 3, settings: { theme: 'pacific' }, after: async p => { await p.locator('[aria-label="Player pool"]').scrollIntoViewIfNeeded(); await p.evaluate(() => document.querySelector('[aria-label="Player pool"]').scrollIntoView()) } },
  { name: 'lobby-themes', seated: 3, after: async p => { await p.click('[aria-label="Player pool"] >> text=Change'); await p.evaluate(() => document.querySelectorAll('.group')[2].scrollIntoView()) } },
  { name: 'lobby-own', seated: 3, settings: { theme: 'own', teams: ['Los Angeles Lakers', 'Boston Celtics'] }, after: async p => { await p.evaluate(() => document.querySelector('[aria-label="Player pool"]').scrollIntoView()) } },
  { name: 'study-theme', until: 'study', settings: { theme: 'pacific' } },
  { name: 'lobby-clubs', seated: 3, story: 'race', after: async p => { await p.locator('[aria-label=Teams]').scrollIntoViewIfNeeded() } },
  { name: 'lobby-picker', seated: 3, story: 'rebuild', after: click('.pickclub >> nth=0') },
  { name: 'lobby-needs', seated: 3, story: 'dance', after: async p => { await p.locator('[aria-label=Story]').scrollIntoViewIfNeeded() } },
  { name: 'lobby-rules', seated: 4, story: 'verdict', after: async p => { await p.click('.rules summary'); await p.locator('.rules summary').scrollIntoViewIfNeeded(); await p.evaluate(() => document.querySelector('.rules').scrollIntoView()) } },
  { name: 'lobby-missing', seated: 4, mode: 'nailbiter', problems: ['PG: 6 of 8 players', 'C: 5 of 8 players'] },
  { name: 'lobby-join', seated: 2, you: null },
  { name: 'lobby-list', seated: 3, after: async p => { await p.click('[aria-label="Player list"] >> text=Change'); await p.locator('.list .templates').scrollIntoViewIfNeeded() } },
  { name: 'lobby-preview', seated: 3, after: async p => { await p.click('[aria-label="Player list"] >> text=Change'); await p.setInputFiles('.file input', { name: 'mine.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) }); await p.waitForSelector('.list .preview'); await p.evaluate(() => document.querySelector('.preview').scrollIntoView()) } },
  ...['cards', 'market'].map(x => ({ name: x, story: 'rebuild', until: x, wait: x === 'cards' ? 3400 : 700 })),
  { name: 'cards-halfway', settings: { cards: 'both' }, until: 'cards', halfway: true, wait: 3400 },
  { name: 'cards-four', story: 'race', managers: 4, until: 'cards', wait: 3400 },
  { name: 'market-sell', ...rebuild, until: 'market', slot: 'SF', choose: 'sell' },
  { name: 'market-use', ...rebuild, until: 'market', slot: 'C', choose: 'use' },
  { name: 'market-must', ...rebuild, until: 'market', past: 4, settings: { minSales: 5, maxSales: 10, cards: 'off' } },
  { name: 'market-reveal', ...rebuild, until: 'market', slot: 'PF', reveal: true },
  { name: 'market-offer', ...rebuild, until: 'market', past: 1, choose: 'sell', offer: true },
  { name: 'market-offer-nail', ...rebuild, mode: 'nailbiter', until: 'market', past: 3, choose: 'sell', offer: true },
  { name: 'market-pick', ...rebuild, until: 'market', past: 1, choose: 'sell', offer: true, pick: 1 },
  { name: 'market-war', ...rebuild, until: 'market', past: 2, choose: 'sell', offer: true, war: true, elapsed: 1500 },
  { name: 'market-call', ...rebuild, seed: 1, until: 'market', call: true, settings: { budget: -100, minSales: 4, cards: 'off' } },
  { name: 'cards-finance', ...rebuild, until: 'cards', finance: true, wait: 2600 },
  { name: 'market-watch', ...rebuild, until: 'market', you: null },
  { name: 'market-spares', ...rebuild, until: 'market', slot: 'BWI', spares: 1 },
  { name: 'market-spares-reveal', ...rebuild, until: 'market', slot: 'BWI', reveal: true },
  { name: 'market-debt', ...debt, until: 'market', settings: { cards: 'off' } },
  { name: 'teams-story', ...debt, until: 'teams', sales: 2 },
  { name: 'sold-nobody', until: 'sold', nobody: true },
  { name: 'sold-lasts', managers: 4, until: 'last', manyLasts: true },
  { name: 'back', until: 'sold', sales: 3 },
  { name: 'done-improved', story: 'underdog', until: 'done', managers: 3, settings: { winner: 'score', judge: 'improved' } },
  { name: 'done-score', until: 'done', managers: 4, settings: { winner: 'score' } },
  { name: 'half', until: 'half', managers: 4, wait: 3400 },
  { name: 'trade', until: 'trade', managers: 3 },
  { name: 'trade-offer', until: 'trade', managers: 3, offered: true },
  { name: 'trade-mine', until: 'trade', managers: 3, after: async p => { const b = p.locator('.seg >> text=Your team'); if (await b.count()) await b.click() } },
  { name: 'trade-teams', until: 'trade', managers: 3, after: async p => { const b = p.locator('.seg >> text=Other teams'); if (await b.count()) await b.click() } },
  { name: 'trade-draft', until: 'trade', managers: 3, after: async p => { const b = p.locator('.seg >> text=Other teams'); if (await b.count()) await b.click(); await p.click('[aria-label="Other teams"] .lotbtn >> nth=1'); await p.click('.sheet .lotbtn >> nth=0') } },
  ...['ask', 'no', 'yes', 'over'].map(lot => ({ name: `trade-lot-${lot}`, until: 'trade', managers: 3, lot, after: async p => { await p.click('[aria-label="On the market"] li:nth-child(1) .lotbtn') } })),
  { name: 'trade-watch', until: 'trade', managers: 3, you: null },
  { name: 'season', story: 'race', until: 'season', managers: 4, wait: 3400 },
  { name: 'season-three', until: 'season', managers: 3, wait: 3400 },
  { name: 'playoffs-start', until: 'playoffs', managers: 4 },
  { name: 'playoffs-semis', until: 'playoffs', managers: 4, nights: 3, wait: 3000 },
  { name: 'playoffs-running', until: 'playoffs', managers: 4, nights: 3 },
  { name: 'playoffs-final', until: 'playoffs', managers: 4, final: 3, wait: 3000 },
  { name: 'playoffs-end', until: 'playoffs', managers: 2, final: 4, wait: 3000 },
  { name: 'done-two', until: 'done', managers: 2 },
  { name: 'done-debt', ...debt, until: 'done' },
  ...both.flatMap(mode => [
    { name: 'study', mode, until: 'study' },
    { name: 'teams-start', mode, until: 'teams' },
    { name: 'teams', mode, until: 'teams', sales: 9 },
    { name: 'wheel', mode, until: 'wheel', elapsed: 1200, wait: 300 },
    { name: 'countdown', mode, until: 'open', elapsed: -2600, wait: 500 },
    { name: 'sold', mode, until: 'sold', replay: mode === 'nailbiter', wait: 2500 }, { name: 'sold-before', mode, until: 'sold' },
    { name: 'last', mode, until: 'last' },
    { name: 'sheet', mode, until: 'open', elapsed: 2000, after: click('.ib.text') },
    { name: 'done', mode, until: 'done', managers: 4 },
  ]),
  { name: 'wheel-landed', until: 'wheel', elapsed: 2900, wait: 400 },
  { name: 'open', until: 'open', elapsed: 1000 },
  { name: 'open-photo', until: 'open', elapsed: 1000, photos: true },
  { name: 'details', until: 'open', elapsed: 1000, after: click('.ticket') },
  { name: 'details-pitch', ...rebuild, until: 'teams', sales: 3, after: click('.spot:not(.empty) >> nth=0') },
  { name: 'menu', until: 'open', elapsed: 1000, after: async p => { await p.click('[aria-label=Menu]'); await p.click('text=Leave'); await p.waitForTimeout(200) } },
  { name: 'lead', until: 'lead', elapsed: 200 },
  { name: 'extended', until: 'open', elapsed: 27000, after: click('.quick button >> nth=0') },
  { name: 'going', until: 'lead', elapsed: 100, left: 4600, wait: 300 },
  { name: 'has', until: 'has', elapsed: 100 },
  { name: 'sealed', until: 'sealed', elapsed: 2000, settings: { sealedFinal: true } },
  { name: 'sealed-in', until: 'sealed', elapsed: 2000, settings: { sealedFinal: true }, after: click('.stepper .yellow') },
  { name: 'watch', until: 'open', elapsed: 1000, you: null },
  { name: 'paused', until: 'open', elapsed: 1000, paused: true },
  { name: 'fall', mode: 'nailbiter', until: 'open', elapsed: 1500, photos: true },
  { name: 'fall-low', mode: 'nailbiter', until: 'open', elapsed: 6000 },
  { name: 'fall-floor', mode: 'nailbiter', until: 'open', elapsed: 30000, wait: 300 },
  { name: 'fall-pressed', mode: 'nailbiter', until: 'open', elapsed: 9000, mute: true, silent: true, after: async p => { await p.dispatchEvent('.buy', 'pointerdown', { button: 0 }); await p.waitForTimeout(200) } },
  { name: 'show', until: 'show', managers: 4 },
  { name: 'vote', until: 'vote', managers: 4 },
  { name: 'editor', seated: 3, after: async p => { await openEditor(p) } },
  { name: 'editor-search', seated: 3, after: async p => { await openEditor(p); await p.fill('.sheet input', 'spurs'); await p.waitForTimeout(200) } },
  { name: 'editor-player', seated: 3, after: async p => { await openEditor(p); await p.fill('.sheet input', 'curry'); await p.click('.sheet .prow >> nth=0') } },
  { name: 'editor-new', seated: 3, after: async p => { await openEditor(p); await p.click('.sheet >> text=Add a player') } },
  { name: 'options', until: 'study', settings: { bench: 3, studySec: 60 }, after: click('text=Change the options') },
  { name: 'options-pick', until: 'study', settings: { studySec: 60 }, after: async p => { await p.click('text=Change the options'); await p.click('section[aria-label=Center] li button:has-text("Change") >> nth=0'); await p.waitForSelector('.sheet li .prow') } },
  { name: 'options-edit', until: 'study', settings: { studySec: 60 }, after: async p => { await p.click('text=Change the options'); await p.click('section[aria-label=Center] li button:has-text("Change") >> nth=0'); await p.click('text=Edit his details') } },
  ...[3, 5].flatMap(bench => [
    { name: `bench${bench}-start`, until: 'benchstart', bench: true, settings: { bench } },
    { name: `bench${bench}-wheel`, until: 'wheel', bench: true, sales: 0, elapsed: 2900, wait: 400, settings: { bench } },
    { name: `bench${bench}-open`, until: 'open', bench: true, sales: 0, elapsed: 1000, settings: { bench } },
    { name: `bench${bench}-sold`, until: 'sold', bench: true, sales: 0, settings: { bench } },
    { name: `bench${bench}-show`, until: 'show', managers: 4, settings: { bench } },
    { name: `bench${bench}-vote`, until: 'vote', managers: 4, settings: { bench } },
    { name: `bench${bench}-done`, until: 'done', managers: 4, settings: { bench } },
  ]),
  { name: 'bench-fall', mode: 'nailbiter', until: 'open', bench: true, sales: 0, elapsed: 1500, settings: { bench: 5 } },
  { name: 'bench-market', ...rebuild, until: 'market', slot: 'BWI', spares: 1, settings: { bench: 5 }, after: click('.bench .prow >> nth=0') },
  { name: 'bench-replace', ...rebuild, until: 'open', replacing: true, sales: 1, elapsed: 1000, settings: { bench: 5, minSales: 0 } },
  { name: 'bench-story-replace', ...rebuild, until: 'open', replacing: true, bench: true, sales: 1, elapsed: 1000, settings: { bench: 5, minSales: 0 } },
  { name: 'bench-teams', ...rebuild, until: 'teams', sales: 6, settings: { bench: 5 } },
  { name: 'bench-swap', until: 'show', settings: { bench: 5 }, after: click('.subs .spot:not(.empty) >> nth=2') },
  { name: 'budgets-shown', until: 'open', elapsed: 1000, settings: { showMoney: true } },
  { name: 'budgets-shown-teams', until: 'teams', sales: 9, settings: { showMoney: true } },
  { name: 'done-teams', until: 'done', managers: 4, after: click('text=See the teams') },
]

/** Runs the jobs a few at a time. */
async function pool(jobs, n = Math.max(4, cpus().length)) {
  let next = 0
  await Promise.all(Array.from({ length: n }, async () => { while (next < jobs.length) await jobs[next++]() }))
}
let shots = 0
const jobs = []
for (const scene of SCENES) {
  const id = scene.mode && !scene.name.startsWith('fall') && !scene.name.startsWith('lobby') ? `${scene.name}-${scene.mode}` : scene.name
  if (only && !new RegExp(only).test(id)) continue
  for (const size of SIZES) jobs.push(async () => {
    const tag = `${id}-${size[0]}x${size[1]}`
    let context
    try {
      const opened = await open(scene, size, tag)
      const page = opened.page
      context = opened.context
      await scene.after?.(page)
      await page.waitForTimeout(450)
      await page.screenshot({ path: join(out, tag + '.png') })
      shots++
      await check(page, tag)
    } catch (e) { problems.push(`${tag}: ${e.message.split('\n')[0]}`) }
    await context?.close()
  })
}
try {
  await pool(jobs)

  // What the buttons really do.
  const acts = []
  const expect = (tag, scene, fn) => {
    if (only && !new RegExp(only).test(tag)) return
    acts.push(async () => {
      let context
      try { const o = await open(scene, [390, 844], tag); context = o.context; await fn(o.page) } catch (e) { problems.push(`${tag}: ${e.message.split('\n')[0]}`) }
      await context?.close()
    })
  }
  const sent = page => page.evaluate(() => window.__sent.filter(m => m.t === 'act').map(m => m.action))
  const must = (ok, why) => { if (!ok) throw new Error(why) }
  // The two pictures of the result: the right size, and not empty. They are saved beside the screenshots.
  for (const [name, scene] of [['season', { managers: 4 }], ['two', { managers: 2, settings: { bench: 3 } }], ['score', { managers: 3, settings: { winner: 'score', bench: 0 } }]]) expect('act-picture-' + name, { until: 'done', ...scene }, async p => {
    for (const label of ['Share my team', 'Share the result']) {
      const b = p.locator(`button:has-text("${label}")`); await b.waitFor(); await p.waitForFunction(x => ![...document.querySelectorAll('button')].find(y => y.textContent.includes(x)).disabled, label)
      const [file] = await Promise.all([p.waitForEvent('download'), b.click()]), path = join(out, `picture-${name}-${file.suggestedFilename()}`)
      await file.saveAs(path); const data = await readFile(path)
      must(data.readUInt32BE(16) === 1080 && data.readUInt32BE(20) === 1350, 'the picture has the wrong size'); must(data.length > 60_000, 'the picture is empty')
    }
  })
  expect('act-trade', { until: 'trade', managers: 3, lot: 'ask' }, async p => {
    // From the first offer to the new man in the five, with nothing but taps.
    const name = (await p.locator('[aria-label="On the market"] li:last-child b').first().textContent()).trim()
    await p.click('[aria-label="On the market"] li:last-child .lotbtn')
    for (let i = 0; i < 3 && await p.locator('.sheet >> text=/^Offer \\$/').count(); i++) { for (let k = 0; k < 3; k++) if (await p.locator('[aria-label="Your offer: 10 more"]').isEnabled()) await p.click('[aria-label="Your offer: 10 more"]'); await p.click('.sheet .btn.big'); await p.waitForTimeout(150) }
    must((await sent(p)).some(a => a.type === 'haggle'), 'no offer sent')
    await p.waitForSelector('text=Who makes room')
    await p.click('.sheet .lotbtn:not(:disabled) >> nth=0'); await p.waitForSelector('text=plays for you now'); must(await p.locator(`text=${name} plays for you now`).count(), 'the wrong player came')
    await p.click('.sheet .close'); await p.waitForSelector('text=You may make 1 more trade')
  })
  expect('act-trade-offer', { until: 'trade', managers: 3, offered: true }, async p => {
    await p.click('text=Other price'); await p.waitForSelector('text=Offer to Raka'); await p.click('[aria-label="Money you add: 2 less"]'); await p.click('text=Send the offer')
    await p.waitForSelector('text=Your offer to Raka'); must((await sent(p)).at(-1).type === 'offer', 'no counter offer'); await p.click('text=Take it back'); must(!(await p.locator('.offer').count()) || await p.waitForSelector('.offer', { state: 'detached' }) === null, 'the offer stays')
  })
  expect('act-trade-accept', { until: 'trade', managers: 3, offered: true }, async p => { await p.click('text=Accept'); await p.waitForSelector('text=You may make 1 more trade') })
  expect('act-group-make', {}, async p => {
    await p.fill('[aria-label="New group, or the code of one"]', 'Friday Night'); await p.click('[aria-label=History] >> text=Create'); await p.waitForSelector('text=This game is kept with your other games')
    must(await p.evaluate(() => window.__sent.some(m => m.t === 'group' && m.code === 'ABCDEFGH')), 'the group was not chosen')
    must((await p.evaluate(() => localStorage.getItem('otc.groups'))).includes('"mine":true'), 'the browser forgot that it made the group')
    await p.click('[aria-label="Do not keep it in Friday Night"]'); await p.fill('[aria-label="New group, or the code of one"]', 'ABCD-EFGH'); await p.click('[aria-label=History] >> text=Use'); await p.waitForSelector('text=This game is kept with your other games')
  })
  expect('act-group-late', { until: 'done', groups: true, settings: { winner: 'score' } }, async p => { await p.click('text=Keep this result'); await p.click('[aria-label="Your groups"] >> text=Friday Night'); await p.waitForSelector('text=Saving it for Friday Night') })
  expect('act-group-tidy', { home: true, path: '/g/ABCDEFGH', groups: true }, async p => {
    await p.click('.manage summary')
    await p.locator('.manage select').nth(0).selectOption('Alex'); await p.locator('.manage select').nth(1).selectOption('Raka'); await p.click('text=Put them together'); await p.click('text=Yes, Alex is Raka'); await p.waitForSelector('text=so they are two people')
    await p.locator('.manage select').nth(0).selectOption('Alex B'); await p.locator('.manage select').nth(1).selectOption('Alex'); await p.click('text=Put them together'); await p.click('text=Yes, Alex B is Alex')
    await p.waitForFunction(() => !document.querySelector('.honours').textContent.includes('Alex B'))
    await p.locator('.manage select').nth(2).selectOption({ index: 1 }); await p.click('text=Remove the game'); await p.click('text=Yes, remove this game'); await p.waitForFunction(() => document.querySelectorAll('.past').length === 4)
    await p.click('text=Delete the group'); await p.click('text=Yes, delete Friday Night'); await p.waitForSelector('.home'); must(!(await p.locator('text=Friday Night').count()), 'the deleted group is still listed')
  })
  expect('act-skip', { until: 'playoffs', managers: 4, nights: 2 }, async p => { await p.click('text=Skip to the champion'); await p.waitForSelector('.screen.ph-done') })
  expect('act-bid', { until: 'open', elapsed: 1000 }, async p => {
    await p.click('.quick button >> nth=1'); await p.waitForSelector('text=You lead at')
    must((await sent(p))[0].type === 'bid', 'no bid sent')
    must(await p.locator('.quick button').first().isDisabled(), 'the leader can still bid')
  })
  expect('act-keys', { until: 'open', elapsed: 1000 }, async p => {
    await p.keyboard.press('p'); await p.waitForSelector('text=Passed')
    await p.keyboard.press('1'); await p.waitForTimeout(200)
    must((await sent(p)).map(a => a.type).join() === 'pass,bid', 'keys P and 1 did not work')
  })
  expect('act-buy', { mode: 'nailbiter', until: 'open', elapsed: 9000 }, async p => {
    await p.dispatchEvent('.buy', 'pointerdown', { button: 0 }); await p.waitForSelector('.screen.ph-sold')
  })
  expect('act-space', { mode: 'nailbiter', until: 'open', elapsed: 9000 }, async p => {
    await p.keyboard.press('Space'); await p.waitForSelector('.screen.ph-sold')
  })
  expect('act-hold', { mode: 'nailbiter', until: 'open', elapsed: 9000, settings: { tap: 'hold' } }, async p => {
    await p.dispatchEvent('.buy', 'pointerdown', { button: 0 }); await p.dispatchEvent('.buy', 'pointerup'); await p.waitForTimeout(300)
    must(!(await sent(p)).length, 'a short tap bought the player')
    await p.dispatchEvent('.buy', 'pointerdown', { button: 0 }); await p.waitForSelector('.screen.ph-sold')
  })
  expect('act-sheet-closes', { until: 'open', elapsed: 1000 }, async p => {
    await p.click('.ib.text'); await p.waitForSelector('.sheet')
    await p.click('.quick button >> nth=1', { timeout: 3000 })
    await p.waitForSelector('text=You lead at')
    must(await p.locator('.sheet').count(), 'bidding closed the sheet')
    await p.click('.sheet-head button'); must(!(await p.locator('.sheet').count()), 'the sheet stays open')
  })
  expect('act-sheet-new-round', { until: 'sold' }, async p => {
    await p.click('.ib.text'); await p.waitForSelector('.sheet')
    await p.evaluate(() => {
      const s = window.__socket
      window.__advance()
      s.send(JSON.stringify({ t: 'noop' }))
    })
    await p.waitForSelector('.sheet', { state: 'detached', timeout: 3000 })
  })
  expect('act-reaction', { until: 'open', elapsed: 1000 }, async p => {
    await p.click('.react-open'); await p.click('.react-row button >> nth=0'); await p.waitForSelector('.flies > div')
  })
  expect('act-join', { seated: 2, you: null }, async p => {
    await p.click('text=Take a seat'); await p.waitForSelector('text=(you)')
  })
  expect('act-room-from-home', { home: true }, async p => {
    await p.click('text=Open a room'); await p.waitForURL('**/r/K7QFB')
  })
  const msgs = (page, t) => page.evaluate(t => window.__sent.filter(m => m.t === t), t)
  expect('act-story', { seated: 3 }, async p => {
    await openStory(p); await p.click('.stories >> text=The verdict'); await p.waitForSelector('[aria-label=Teams]')
    const [m] = await msgs(p, 'settings')
    must(m.settings.scenario === 'verdict' && m.settings.budget === -30, 'the story did not set its numbers')
  })
  expect('act-club-extra', { seated: 3, story: 'race' }, async p => {
    await p.click('.pickclub >> nth=1'); await p.click('.club >> text=Denver Nuggets'); await p.click('[aria-label="Alex: 4 more"]')
    must((await msgs(p, 'club'))[0].seat === 'm1', 'no club sent'); must((await msgs(p, 'extra'))[0].money === 4, 'no extra sent')
  })
  expect('act-theme', { seated: 3 }, async p => {
    await p.click('[aria-label="Player pool"] >> text=Change'); await p.click('text=Pick the teams'); await p.waitForSelector('text=Pick the teams of the player pool first')
    await p.click('[aria-label="Los Angeles Lakers"]'); await p.click('[aria-label="Boston Celtics"]')
    must((await msgs(p, 'settings')).at(-1).settings.teams.length === 2, 'the teams are not sent')
  })
  expect('act-rules', { seated: 3, story: 'rebuild' }, async p => {
    await p.click('.rules summary'); await p.click('[aria-label="Start money: more"]')
    await p.click('text=Reset to the story')
    const all = await msgs(p, 'settings')
    must(all[0].settings.budget === 30 && all.at(-1).settings.budget === 20, 'stepper or reset wrong')
  })
  expect('act-import-add', { seated: 3 }, async p => {
    const posts = []
    p.on('request', r => { if (r.method() === 'POST') posts.push(r.postDataJSON()) })
    await p.click('[aria-label="Player list"] >> text=Change')
    await p.setInputFiles('.file input', [{ name: 'mine.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) }, { name: 'more.csv', mimeType: 'text/csv', buffer: Buffer.from('name,position,club,value_m,age\nExtra Man,C,Club 1,9,22\n') }])
    await p.click('text=Add to this list'); await p.waitForSelector('.list .preview', { state: 'detached' })
    const all = await p.evaluate(() => window.DD.STARTER.length) + 31
    must(posts.length === 1 && posts[0].players.length === all && Array.isArray(posts[0].clubs), `sent ${posts[0]?.players.length} players`)
    await p.click('text=Use my last list'); await p.waitForTimeout(400)
    must(posts.length === 2 && posts[1].players.length === all, 'the last list was not offered again')
  })
  expect('act-editor', { seated: 3 }, async p => {
    const posts = []
    p.on('request', r => { if (r.method() === 'POST' && r.postDataJSON()?.players) posts.push(r.postDataJSON()) })
    await openEditor(p); await p.fill('.sheet input', 'curry'); await p.click('.sheet .prow >> nth=0')
    await p.getByLabel('Worth, $m').fill('99'); await p.click('text=Save him'); await p.waitForSelector('text=is changed')
    must(posts.length === 1 && posts[0].players.find(x => /Stephen Curry/.test(x.name)).value === 99, 'the edit was not saved')
  })
  expect('act-options-edit', { until: 'study', settings: { studySec: 60 } }, async p => {
    const st = 'section[aria-label=Center] li'
    await p.click('text=Change the options'); const n = await p.locator(st).count()
    await p.click('section[aria-label=Center] >> text=Add a center'); await p.click('text=Anybody, at random'); await p.waitForFunction(([s, n]) => document.querySelectorAll(s).length === n + 1, [st, n])
    await p.click(st + ' button:has-text("Change") >> nth=0'); await p.click('text=Take him out'); await p.waitForFunction(([s, n]) => document.querySelectorAll(s).length === n, [st, n])
    await p.click(st + ' button:has-text("Change") >> nth=0'); await p.click('text=Edit his details'); await p.getByLabel('Name', { exact: true }).fill('Renamed Man'); await p.click('text=Save him')
    await p.waitForSelector(st + ' >> text=Renamed Man')
  })
  expect('act-bench-on', { until: 'show', settings: { bench: 5 } }, async p => {
    for (let i = 0; i < 5; i++) {
      await p.click(`.subs >> nth=0 >> .spot >> nth=${i}`)
      if (await p.locator('.deal .yellow').count()) { await p.click('.deal .yellow'); await p.waitForSelector('.sheet', { state: 'detached' }); must((await sent(p)).some(a => a.type === 'sub'), 'no change sent'); return }
      await p.keyboard.press('Escape')
    }
    must(false, 'nobody can come on')
  })
  expect('act-market', { story: 'rebuild', until: 'market' }, async p => {
    await p.click('.pick >> text=Trade him >> nth=0'); await p.waitForSelector('.spot.sell')
    must((await sent(p)).some(a => a.type === 'decide' && a.sell && a.use === false), 'no sale sent')
    await p.click('.pick >> text=Keep him'); await p.waitForSelector('.spot.sell', { state: 'detached' })
    await p.click('.dock .btn.yellow'); must((await sent(p)).some(a => a.type === 'ready'), 'not ready')
    must(!(await p.locator('text=On the market').count()), 'the market is shown too early')
  })
  expect('act-pick', { story: 'rebuild', until: 'market', past: 1, choose: 'sell', offer: true }, async p => {
    await p.click('.offers .pick >> nth=0'); await p.waitForSelector('.offers .pick[aria-checked=true]')
    must((await sent(p)).some(a => a.type === 'pick' && typeof a.playerId === 'string'), 'no pick sent')
    must(/^Go for /.test(await p.textContent('.dock .btn.yellow')), 'the button does not name him')
    await p.click('.offers .pick >> text=None of them'); must((await sent(p)).some(a => a.type === 'pick' && a.playerId === null), 'no pass sent')
    await p.click('.dock .btn.yellow'); must((await sent(p)).some(a => a.type === 'ready'), 'not ready')
  })
  expect('act-spares', { story: 'rebuild', until: 'market', slot: 'BWI', settings: { maxSales: 10 } }, async p => {
    await p.click('.bench .btn >> nth=0'); await p.waitForSelector('.bench .btn[aria-pressed=true]')
    await p.click('.bench .prow >> nth=0'); await p.waitForSelector('text=Keep him after all')
    must((await sent(p)).filter(a => a.type === 'sell' && a.on).length === 1, 'one sale expected')
  })
  expect('act-leave', { until: 'open', elapsed: 1000 }, async p => {
    await p.click('[aria-label=Menu]'); await p.click('text=Leave')
    must(!(await msgs(p, 'leave')).length, 'one tap left the game')
    await p.click('text=Tap again to leave'); await p.waitForSelector('.home')
    must((await msgs(p, 'leave')).length === 1 && await p.evaluate(() => localStorage.getItem('otc.joined').includes('K7QFB')), 'the seat is not kept')
  })
  await pool(acts)
} finally {
  await browser.close()
  server.close()
}
await writeFile(join(out, 'problems.txt'), problems.join('\n'))
console.log(`${shots} screenshots in ${out}`)
if (problems.length) { console.log([...new Set(problems)].join('\n')); console.log(`${problems.length} problems`); process.exit(1) }
console.log('UI checks passed')
