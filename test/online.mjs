// Plays the real thing over WebSockets: BASE=http://localhost:8790 node test/online.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import WebSocket from 'ws'

const base = (process.env.BASE ?? process.argv[2] ?? 'http://localhost:8787').replace(/\/$/, '')
const origin = new URL(base).origin
const sleep = ms => new Promise(r => setTimeout(r, ms))
const ok = text => console.log(`ok  ${text}`)

const out = mkdtempSync(join(tmpdir(), 'otc-'))
await build({
  stdin: { contents: "export { STARTER } from './starter'; export { fallingPrice, leastBid } from './game'; export { DEFAULT_SETTINGS } from './types'; export { SCENARIO } from './clubs'", resolveDir: fileURLToPath(new URL('../src/shared', import.meta.url)), loader: 'ts' },
  bundle: true, format: 'esm', outfile: join(out, 'engine.mjs'), logLevel: 'warning',
})
const { STARTER, fallingPrice, leastBid, DEFAULT_SETTINGS, SCENARIO } = await import(pathToFileURL(join(out, 'engine.mjs')).href)
rmSync(out, { recursive: true })

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const secrets = []
let frames = 0, failed = null

const LINES = ['BGU', 'BWI', 'BBI', 'BF1', 'BF2']
const withTeams = g => g.managers.some(m => m.club)
const all = m => [...Object.values(m.team), ...Object.values(m.subs)], at = (m, slot) => m.team[slot] ?? m.subs[slot]
function checkView(room, raw) {
  for (const s of secrets) assert(!raw.includes(s), 'a token or hash is in a view')
  const g = room.game
  if (!g) return
  for (const k of ['queue', 'bot', 'taste', 'crowd', 'votes']) assert(!(k in g), `the view holds ${k}`)
  const signed = new Set(g.managers.flatMap(all).map(s => s.playerId))
  const sold = new Set(g.results.map(r => r.playerId))
  for (const m of g.managers) if (m.id !== room.you) assert(!m.plan.sell.length && !m.plan.use.length, 'a rival\'s plan is in the view')
  for (const m of g.managers) if (m.id !== room.you && g.phase !== 'done' && !g.settings.showMoney) assert(m.money === null && !(m.id in g.limits) && !(m.id in g.reserved), 'a rival\'s budget is in the view')
  for (const p of g.players) {
    assert(!('asking' in p), 'a hidden number is in the view')
    if (g.phase !== 'done' && p.gem) assert(signed.has(p.id), 'a gem is given away')
    if (p.last && !signed.has(p.id) && !g.settings.showLast) assert.deepEqual(Object.keys(p).sort(), ['id', 'last', 'slot'], 'a hidden last option has details')
    if (g.phase !== 'done') assert(!('strength' in p) && !g.outcome, 'strength or the rating shown early')
    if (g.phase !== 'done' && !sold.has(p.id)) assert(!('fair' in p), 'fair price shown early')
  }
  if (g.managers.some(m => m.club) && g.phase !== 'done') {
    // A club story: only the players of the position that is up may be seen, and no bench while the team places are decided.
    const known = new Set([...g.managers.flatMap(m => [...m.bench, ...all(m).map(s => s.playerId), ...m.sold.map(s => s.playerId)]), ...g.results.map(r => r.playerId), ...(g.sale?.lots ?? [])])
    if (g.stage !== 'bench') for (const p of g.players) assert(known.has(p.id) || (p.midseason && g.window) || g.managers.some(m => m.deals.some(d => d.out === p.id)), 'somebody who is not on offer yet is shown')
    if (g.stage === 'setup' && g.sale && !LINES.includes(g.sale.slot)) for (const m of g.managers) { assert.equal(m.bench.length, 0, 'a bench is shown while the team places are decided'); assert(Object.values(m.cover ?? {}).every(v => v === '?'), 'the bench option is named') }
    assert(!('cardsAt' in g), 'the view says when the finance cards come')
  }
  if (g.window) {
    assert(!Object.keys(g.window.floors).length && !g.window.bots.length, 'the lowest prices or the computers\' plans are in the view')
    assert(Object.keys(g.window.talks).every(k => k === room.you), 'somebody else\'s talks')
    assert(g.window.offers.every(o => o.from === room.you || o.to === room.you), 'somebody else\'s offer')
    if (g.phase === 'trade') for (const p of g.players) if (g.window.lots.includes(p.id)) assert(!('value' in p) && !('salary' in p), 'the worth of a player on the market')
  }
  if (g.season) {
    assert(!raw.includes('"z":'), 'the exact form')
    if (g.phase !== 'done') assert(!g.season.mvp && !g.season.order.length && g.season.series.every(s => s.games.length <= g.season.night), 'the end of the season is given away')
    if (g.phase === 'half' || g.phase === 'trade') assert(!g.season.table && !g.season.series.length, 'the second half is given away')
  }
  const r = g.round
  if (!r) return
  assert(!('sealedBids' in r), 'sealed bids in the view')
  if (r.mySealed !== undefined) assert(r.sealedIn.includes(room.you), 'somebody else\'s sealed bid')
  if (r.sealed && !r.result) assert(r.bids.length === 0 && r.leaderId === null && r.price === r.startPrice, 'a sealed bid leaks')
}

class Client {
  rounds = new Set()
  constructor(code, name) {
    Object.assign(this, { code, name, token: `${name}-${crypto.randomUUID()}`, room: null, errors: [], gone: false, auto: false, timer: null, sent: 0 })
    secrets.push(this.token)
  }
  async open(headers = { origin }) {
    secrets.push(Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(this.token))).toString('hex'))
    this.ws = new WebSocket(`${base.replace(/^http/, 'ws')}/api/rooms/${this.code}/ws`, { headers })
    this.ws.on('message', data => { try { this.receive(String(data)) } catch (e) { failed ??= e } })
    await new Promise((done, no) => this.ws.once('open', done).once('error', no))
    return this
  }
  receive(raw) {
    if (raw === 'pong') { this.pong = true; return }
    const msg = JSON.parse(raw)
    if (msg.t === 'gone') this.gone = true
    if (msg.t === 'error') this.errors.push(msg.message)
    if (msg.t === 'react') this.reaction = msg
    if (msg.t === 'options') this.options = msg.players
    if (msg.t !== 'room') return
    frames++
    this.room = msg.room
    this.offset = msg.room.serverNow - Date.now()
    if (this.game?.phase === 'half') this.before ??= structuredClone(this.game.managers.find(m => m.id === msg.room.you) ?? null)
    if (this.game) (this.phases ??= new Set()).add(this.game.phase)
    checkView(msg.room, raw)
    this.plan()
  }
  get now() { return Date.now() + this.offset }
  get game() { return this.room?.game }
  send(msg) { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)) }
  act(action) { this.send({ t: 'act', action }) }
  // One move at a time, far under the 10 messages a second limit.
  plan(wait = 150) {
    if (this.timer || !this.auto) return
    const r = this.game?.round
    if (this.game?.phase === 'bidding' && this.now < r.opensAt) wait = r.opensAt - this.now + 100
    this.timer = setTimeout(() => { this.timer = null; try { this.think() } catch (e) { failed ??= e } }, wait)
  }
  think() {
    const g = this.game, me = this.room?.you
    if (!this.auto || !g || g.pausedAt !== null || this.ws.readyState !== WebSocket.OPEN) return
    const m = g.managers.find(x => x.id === me)
    if (g.phase === 'market') {
      if (!g.sale.open && !g.sale.call) { this.rounds.add(g.sale.slot); if (this.mine && this.mineAt === g.sale.slot) assert(g.sale.done.find(d => d.managerId === me).sold.some(x => x.playerId === this.mine), 'the sale is not in the outcome') }
      else assert.equal(g.sale.done.length, 0)
      const starter = m?.team[g.sale.slot]
      if (g.sale.open && m && !this.mine && starter && !m.locked.includes(starter.playerId) && m.maxSales) {
        this.mineAt = g.sale.slot; this.mine = starter.playerId   // sells one player himself, the last rounds do the rest
        return this.act({ type: 'decide', sell: true, use: false })
      }
      if (g.sale.picking && m && !(g.sale.slot in m.team) && !g.sale.out.includes(me) && !(me in g.sale.picks)) {
        // Goes for the first player he can pay. Others may pick the same one: then they bid.
        const id = g.sale.lots.find(id => g.players.find(p => p.id === id).low <= g.limits[me]) ?? null
        this.picked = (this.picked ?? 0) + (id ? 1 : 0)
        return this.act({ type: 'pick', playerId: id })
      }
      for (const [k, v] of Object.entries(g.sale.picks)) assert(k === me, `a rival's pick is in the view: ${v}`)
      if (m && !g.ready.includes(me) && (!g.sale.open || this.mine)) this.act({ type: 'ready' })
      return
    }
    if (g.phase === 'trade' && m && !g.ready.includes(me) && this.trade(g, m)) return
    if (g.phase === 'playoffs' && this.skips) return this.act({ type: 'skip' })
    if (['cards', 'study', 'teams', 'show', 'half', 'trade', 'season'].includes(g.phase)) {
      if (this.room.settings.host === 'owner') { if (me === this.room.owner && g.until === null) this.act({ type: 'next' }) }
      else if (m && !g.ready.includes(me)) this.act({ type: 'ready' })
      return
    }
    if (g.phase === 'vote') { if (m && !g.voted.includes(me)) this.act({ type: 'vote', managerId: g.managers.find(x => x.id !== me).id }); return }
    const r = g.round
    if (g.phase !== 'bidding' || !m || r.result || (r.only && !r.only.includes(me)) || (at(m, r.slot) && (at(m, r.slot).how !== 'squad' || r.slot in m.team))) return
    if (this.now < r.opensAt) return this.plan()
    const limit = g.limits[me]
    if (g.settings.mode === 'nailbiter') {
      if (fallingPrice(r, this.now) <= limit) this.act({ type: 'claim' })
      else this.plan(500)
    } else if (r.sealed) {
      if (r.mySealed === undefined && !r.passed.includes(me)) this.act(r.startPrice <= limit ? { type: 'bid', amount: r.startPrice } : { type: 'pass' })
    } else if (r.leaderId !== me && !r.passed.includes(me)) {
      this.act(r.bids.length < 2 && leastBid(r) <= limit ? { type: 'bid', amount: leastBid(r) } : { type: 'pass' })
    }
  }
  /** Says yes to one offer, makes one himself and buys one player from the market. True while he is still at it. */
  trade(g, m) {
    const w = g.window, p = id => g.players.find(x => x.id === id), left = g.settings.deals - m.deals.length
    if (left < 1) return false
    const mine = w.offers.find(o => o.to === m.id)
    if (mine) { this.act({ type: 'answer', id: mine.id, yes: !this.said }); this.said = true; return true }
    const talk = Object.entries(w.talks[m.id] ?? {}).find(([id, t]) => t.agreed !== undefined && w.lots.includes(id))
    if (talk && !this.landed) {
      const place = p(talk[0]).position
      const out = all(m).map(s => s.playerId).filter(id => p(id).position === place && !m.locked.includes(id)).sort((a, b) => (p(b).value ?? 0) - (p(a).value ?? 0))[0]
      this.landed = true
      if (out) { this.act({ type: 'land', playerId: talk[0], out }); return true }
    }
    if (!this.asked) {
      const id = w.lots.filter(id => w.asks[id] <= m.money).sort((a, b) => w.asks[b] - w.asks[a])[0] ?? w.lots.toSorted((a, b) => w.asks[a] - w.asks[b])[0]
      this.asked = true; this.act({ type: 'haggle', playerId: id, price: w.asks[id] }); return true
    }
    const to = g.managers.find(x => x.id !== m.id && !x.bot && x.deals.length < g.settings.deals)
    if (!this.offered && to) {
      this.offered = true
      const give = all(m).map(s => s.playerId).find(id => p(id).value >= 6 && all(to).some(s => p(s.playerId).position === p(id).position))
      const get = give && all(to).map(s => s.playerId).filter(id => p(id).position === p(give).position).sort((a, b) => Math.abs(p(a).value - p(give).value) - Math.abs(p(b).value - p(give).value))[0]
      if (get) { this.act({ type: 'offer', to: to.id, give, get, cash: 0 }); return true }
    }
    return false
  }
  play() { this.auto = true; this.plan() }
  stop() { this.auto = false; clearTimeout(this.timer); this.timer = null }
  async until(what, test, ms = 20_000) {
    const end = Date.now() + ms
    while (!test(this)) {
      if (failed) throw failed
      assert(this.ws.readyState === WebSocket.OPEN, `socket closed while waiting for ${what}`)
      assert(Date.now() < end, `timed out waiting for ${what}; errors: ${this.errors.slice(-3)}; phase: ${this.game?.phase}`)
      await sleep(20)
    }
  }
  async refused(msg, pattern) {
    const n = this.errors.length
    this.send(msg)
    await this.until(`a refusal of ${JSON.stringify(msg).slice(0, 80)}`, c => c.errors.length > n)
    if (pattern) assert.match(this.errors.at(-1), pattern)
    await sleep(120)
  }
  async join() {
    await this.open()
    this.send({ t: 'join', token: this.token, name: this.name })
    await this.until('a seat', c => c.room?.you)
    return this
  }
}

const post = (path, body, headers = { origin }) => fetch(base + path, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
const info = async code => (await fetch(`${base}/api/rooms/${code}`)).json()
const QUICK = { ...DEFAULT_SETTINGS, mode: 'classic', budget: 1000, lastFee: 10, studySec: 0, showLast: false, bidSec: 15, breakSec: 5, tap: 'instant', sealedFinal: false, host: 'computer' }

/** A room with these humans and computers, settings applied, not started. */
async function room(names, bots, over) {
  const res = await post('/api/rooms', {})
  assert.equal(res.status, 200)
  const { code } = await res.json()
  const people = []
  for (const n of names) people.push(await new Client(code, n).join())
  const [owner] = people
  owner.send({ t: 'settings', settings: { ...QUICK, ...over } })
  for (let i = 0; i < bots; i++) owner.send({ t: 'addBot' })
  const seats = names.length + bots
  await owner.until('the lobby to be ready', c => c.room.seats.length === seats && c.room.settings.bidSec === 15)
  return { code, people, owner }
}
async function start({ people, owner }) {
  owner.send({ t: 'start' })
  for (const c of people) await c.until('kick-off', c => c.room.status === 'playing')
}
async function finish(label, { people, owner }) {
  for (const c of people) c.play()
  await owner.until(`the end of ${label}`, c => c.game.phase === 'done', 1_500_000)
  await sleep(300)
  for (const c of people) {
    c.stop()
    await c.until('the outcome', c => c.game.phase === 'done')
    assert.deepEqual(c.game.outcome, owner.game.outcome)
  }
  const g = owner.game
  const court = g.settings.winner === 'playoffs'
  for (const end of g.managers) {
    assert.equal(Object.keys(end.team).length, 5, 'a team is not full'); assert.equal(Object.keys(end.subs).length, g.settings.bench, 'a bench is not full')
    const mine = people.find(c => c.room.you === end.id)?.before
    if (mine) assert.equal(end.money, mine.money + end.deals.reduce((n, d) => n + d.got - d.paid, 0), 'the trades do not add up')
    const m = mine ?? end
    if (m.deals.length) { assert(m.money >= 0); continue }   // the money of a computer before its trades is in no view
    const cards = m.cards.reduce((n, c) => n + c.money + (c.bonus?.paid ?? 0), 0), sales = m.sold.filter(x => x.why !== 'board').reduce((n, x) => n + x.price, 0)
    const want = m.startMoney + cards + sales - all(m).reduce((n, x) => n + x.price, 0)
    // Only an emergency loan for somebody deep in debt may add money.
    assert(m.money >= 0 && (m.money === want || (withTeams(g) && m.money > want)), `the money does not add up: ${m.money}, expected ${want}, ${JSON.stringify([m.cards.map(c => [c.effect, c.money]), m.sold])}`)
  }
  if (court) {
    assert.equal(g.outcome.by, 'court'); assert.equal(g.season.order.length, g.managers.length); assert.equal(g.outcome.winnerId, g.season.order[0])
    const final = g.season.series.at(-1), wins = id => final.games.filter(x => (x.a > x.b ? final.a : final.b) === id).length
    assert.equal(Math.max(wins(final.a), wins(final.b)), 4, 'the Finals are not over'); assert.equal(wins(g.season.order[0]), 4, 'the champion lost the Finals')
    for (const t of [g.season.half, g.season.table]) assert(t, 'a table is missing')
    for (const k of ['half', 'season', 'playoffs', ...(g.settings.deals ? ['trade'] : [])]) assert(people.some(c => c.phases.has(k)), `no ${k} was seen`)
  }
  assert.equal(new Set(g.managers.flatMap(m => all(m).map(x => x.playerId))).size, (5 + g.settings.bench) * g.managers.length)
  const how = g.results.reduce((n, r) => ({ ...n, [r.result.how]: (n[r.result.how] ?? 0) + 1 }), {})
  ok(`full game to done: ${label} (${g.results.length} rounds ${JSON.stringify(how)}, winner by ${g.outcome.by}, ${g.managers.reduce((n, m) => n + m.deals.length, 0)} trades)`)
}

// ---------- the door ----------
async function door() {
  assert.equal((await post('/api/rooms', {}, {})).status, 403)
  assert.equal((await post('/api/rooms', {}, { origin: 'https://evil.example' })).status, 403)
  assert.equal((await post('/api/rooms', 'x'.repeat(30_000))).status, 413)
  assert.equal((await post('/api/rooms', '{')).status, 400)
  assert.equal((await post('/api/rooms', { settings: { ...QUICK, budget: 7 } })).status, 400)
  const res = await post('/api/rooms', {})
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  assert.match(res.headers.get('content-security-policy'), /default-src 'none'/)
  const { code } = await res.json()
  assert.match(code, /^[A-HJKMNP-Z2-9]{5}$/)
  assert.deepEqual(await info(code), { exists: true, status: 'lobby', seats: 0 })
  const unknown = code === 'ZZZZZ' ? 'YYYYY' : 'ZZZZZ'
  const lost = await new Client(unknown, 'lost').open()
  await lost.until('gone', c => c.gone)
  assert.equal((await info(unknown)).exists, false)
  await assert.rejects(new Client(code, 'evil').open({ origin: 'https://evil.example' }))
  ok('create a room; wrong origin, big, broken and unknown requests are refused')
}

/** A group keeps two games of the same friends, and only its maker may change it. */
async function friends() {
  assert.equal((await post('/api/groups', { name: 'x', token: 'a'.repeat(20) }, {})).status, 403)
  assert.equal((await post('/api/groups', { name: ' ', token: 'a'.repeat(20) })).status, 400)
  const x = await room(['amy', 'bob'], 1, { bench: 0, breakSec: 5, mode: 'nailbiter', winner: 'score' }), [amy, bob] = x.people
  const made = await (await post('/api/groups', { name: 'Test friends', token: amy.token })).json(), at = `/api/groups/${made.code}`
  assert.match(made.code, /^[A-HJKMNP-Z2-9]{8}$/)
  const look = async () => { const r = await fetch(base + at); return r.ok ? r.json() : r.status }
  assert.deepEqual((await look()).games, [])
  await bob.refused({ t: 'group', code: made.code }, /owner/)
  await amy.refused({ t: 'group', code: 'ZZZZZZZZ' }, /No group/)
  await amy.refused({ t: 'group', code: 'zz' }, /out of date/)
  amy.send({ t: 'group', code: made.code })
  await bob.until('the group', c => c.room.group?.code === made.code)
  const watcher = await new Client(x.code, 'watcher').open()
  watcher.send({ t: 'watch' }); await watcher.until('a view', c => c.room)
  assert.deepEqual(watcher.room.group, { name: 'Test friends', code: null }, 'a watcher sees the code')
  for (let n = 1; n <= 2; n++) {
    await start(x); await finish(`game ${n} of the friends`, x)
    await amy.until('the game to be kept', c => c.room.kept)
    const { games } = await look(), g = amy.game
    assert.equal(games.length, n); assert.equal(games[0].teams[0].name, g.managers.find(m => m.id === g.outcome.winnerId).name)
    assert.deepEqual(games[0].teams.map(t => t.team.length), [5, 5, 5]); assert(games[0].sales.length > 0)
    for (const s of secrets) assert(!JSON.stringify(games).includes(s), 'a token in the history')
    amy.send({ t: 'again' }); for (const c of x.people) { await c.until('the lobby', c => c.room.status === 'lobby'); c.before = undefined }
  }
  assert.equal((await post(at, { token: bob.token, do: 'delete' })).status, 403)
  assert.equal((await post(at, { token: amy.token, do: 'merge', from: 'amy', to: 'bob' })).status, 400)
  assert.equal((await post(at, { token: amy.token, do: 'explode' })).status, 400)
  const { games } = await look(), left = await (await post(at, { token: amy.token, do: 'forget', id: games[0].id })).json()
  assert.deepEqual(left.games.map(g => g.id), [games[1].id])
  assert.deepEqual(await (await post(at, { token: amy.token, do: 'delete' })).json(), { gone: true })
  assert.equal(await look(), 404)
  ok('history: two games kept once each, only the maker changes the group, a deleted group is gone')
}

async function hostile() {
  const x = await room(['ann', 'ben'], 0, {})
  const [ann, ben] = x.people
  const before = JSON.stringify([ann.room.seats, ann.room.settings, ann.room.list])
  const stranger = await new Client(x.code, 'eve').open()
  for (const raw of ['', 'hello', 'null', '[]', '{"t":"__proto__"}', '{"t":"act","action":{"type":"constructor"}}', `{"t":"join","name":"${'a'.repeat(9000)}","token":"${'t'.repeat(20)}"}`]) await stranger.refused(raw, /out of date/)
  await stranger.refused({ t: 'start' }, /seat first/)
  await stranger.refused({ t: 'act', action: { type: 'claim' } }, /No auction/)
  await ben.refused({ t: 'start' }, /owner/)
  await ben.refused({ t: 'addBot' }, /owner/)
  await ben.refused({ t: 'kick', seat: ann.room.you }, /owner/)
  await ann.refused({ t: 'settings', settings: { ...QUICK, budget: 1e9 } }, /Bad settings/)
  await ann.refused({ t: 'kick', seat: 'nobody' }, /No such seat/)
  await ann.refused(Buffer.from([1, 2, 3]).toString(), /out of date/)
  for (let i = 0; i < 40; i++) stranger.send('junk')
  await stranger.until('the rate limit', c => c.errors.includes('Slow down.'))
  assert.equal(JSON.stringify([ann.room.seats, ann.room.settings, ann.room.list]), before)
  ann.send('ping')
  await ann.until('pong', c => c.pong)
  ann.send({ t: 'react', emoji: '🔥' })
  await ben.until('the reaction', c => c.reaction?.from === ann.room.you)
  await start(x)
  await sleep(1100)
  for (const amount of [-5, 3, 1e15, '50', null]) await ben.refused({ t: 'act', action: { type: 'bid', amount } })
  await ben.refused({ t: 'act', action: { type: 'pause' } }, /owner/)
  await ben.refused({ t: 'act', action: { type: 'next' } }, /host/)
  await ben.refused({ t: 'act', action: { type: 'vote', managerId: 'x' } }, /not open/)
  await stranger.refused({ t: 'act', action: { type: 'ready' } }, /seat first/)
  assert.equal(ann.game.results.length, 0)
  for (const c of [ann, ben, stranger]) c.ws.close()
  ok('hostile messages get a plain refusal and change nothing')
}

async function upload(x) {
  const [owner, other] = x.people, path = `/api/rooms/${x.code}/list`
  const players = STARTER.map(p => p.position === 'C' ? { ...p, photo: PNG } : p)
  const body = { token: owner.token, name: 'Test squad', players }
  assert.equal((await post(path, body, {})).status, 403)
  assert.equal((await post(path, { ...body, token: other.token })).status, 403)
  assert.equal((await post(path, { ...body, players: [{ ...STARTER[0], photo: 'http://x.example/a.png' }] })).status, 400)
  assert.equal((await post(path, { ...body, players: [{ ...STARTER[0], value: 'many' }] })).status, 400)
  assert.equal((await post(path, 'x'.repeat(6 * 1024 * 1024 + 1))).status, 413)
  const res = await post(path, body)
  assert.equal(res.status, 200, await res.clone().text())
  await owner.until('the new list', c => c.room.list.name === 'Test squad')
  assert.equal(owner.room.list.count, STARTER.length)
  assert(owner.room.list.photos >= 8)
  assert.equal((await post(path, { token: owner.token, starter: true })).status, 200)
  await owner.until('the starter list', c => c.room.list.photos === 0)
  assert.equal((await post(path, body)).status, 200)
  await owner.until('the new list again', c => c.room.list.name === 'Test squad')
}
async function photoCheck({ owner }) {
  const p = owner.game.players.find(p => p.slot === 'C' && !p.last)
  assert.match(p.photo, new RegExp(`^/api/rooms/${owner.code}/photo/[0-9a-f]{24}$`))
  const res = await fetch(base + p.photo)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'image/png')
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  assert.match(res.headers.get('cache-control'), /max-age/)
  assert.equal(Buffer.from(await res.arrayBuffer()).toString('base64'), PNG.split(',')[1])
  assert.equal((await fetch(`${base}/api/rooms/${owner.code}/photo/${'0'.repeat(24)}`)).status, 404)
  ok('list upload with an embedded photo: stored, served, owner only, bad lists refused')
}

// ---------- games ----------
async function sealedGame() {
  const x = await room(['cat', 'dan'], 0, { sealedFinal: true, winner: 'score' })
  await upload(x)
  await start(x)
  await photoCheck(x)
  const [cat, dan] = x.people
  await cat.until('a sealed round', c => c.game.phase === 'bidding' && c.game.round.sealed && c.now > c.game.round.opensAt + 100, 30_000)
  const amount = cat.game.round.startPrice + 24
  cat.act({ type: 'bid', amount })
  await dan.until('the sealed flag', c => c.game.round.sealedIn.includes(cat.room.you))
  assert.equal(dan.game.round.mySealed, undefined)
  assert.equal(cat.game.round.mySealed, amount)
  dan.act({ type: 'bid', amount: amount - 4 })
  await cat.until('the hammer', c => c.game.round?.result)
  assert.equal(cat.game.round.result.managerId, cat.room.you)
  assert.equal(cat.game.round.result.price, amount)
  ok('sealed round: a rival sees only that a bid is in, the higher bid wins')
  await finish('classic, 2 seats, sealed', x)
  x.owner.send({ t: 'again' })
  for (const c of x.people) await c.until('the lobby', c => c.room.status === 'lobby' && c.game === null)
  assert.equal(x.owner.room.seats.length, 2)
  ok('again: back to the lobby with the same people and list')
}

async function nailGame() {
  const x = await room(['eli', 'fay'], 1, { mode: 'nailbiter' })
  await start(x)
  let [eli, fay] = x.people
  await eli.until('round 1', c => c.game.phase === 'bidding' && c.now > c.game.round.opensAt + 250, 30_000)
  assert(!eli.game.round.result)
  eli.act({ type: 'claim' })
  fay.act({ type: 'claim' })
  await eli.until('the sale', c => c.game.round?.result?.runnerUpId)
  const { result } = eli.game.round, ids = [eli.room.you, fay.room.you]
  assert(ids.includes(result.managerId) && ids.includes(result.runnerUpId) && result.managerId !== result.runnerUpId)
  assert.equal(eli.game.results.length, 1)
  const slot = eli.game.round.slot
  assert.equal(eli.game.managers.filter(m => m.team[slot]?.how === 'won').length, 1)
  ok(`two claims in the same instant: exactly one winner, by ${result.wonByMs} ms`)

  await eli.until('the teams', c => c.game.phase === 'teams')
  eli.act({ type: 'pause' })
  await fay.until('the pause', c => c.game.pausedAt !== null)
  await fay.refused({ t: 'act', action: { type: 'ready' } }, /paused/)
  await fay.refused({ t: 'act', action: { type: 'resume' } }, /owner/)
  await sleep(6500)
  assert.equal(eli.game.phase, 'teams')
  eli.act({ type: 'resume' })
  await fay.until('play again', c => c.game.pausedAt === null)
  ok('owner pause stops the clock, only the owner continues')

  const seat = fay.room.you
  fay.ws.terminate()
  await eli.until('the drop', c => c.room.seats.find(s => s.id === seat).connected === false)
  assert.equal(eli.game.pausedAt, null)
  const back = await new Client(x.code, 'someone else')
  back.token = fay.token
  await back.join()
  assert.equal(back.room.you, seat)
  await eli.until('the return', c => c.room.seats.find(s => s.id === seat).connected)
  ok('a dropped connection returns to the same seat')

  const watcher = await new Client(x.code, 'watcher').open()
  eli.ws.terminate(); back.ws.terminate()
  await watcher.until('the automatic pause', c => c.game?.pausedAt != null)
  const again = []
  for (const old of [eli, back]) { const c = new Client(x.code, old.name); c.token = old.token; again.push(await c.join()) }
  await watcher.until('the game to go on', c => c.game.pausedAt === null)
  watcher.ws.close()
  ok('the game pauses with nobody there and goes on when one returns')
  x.people = again
  x.owner = again[0]
  await finish('nail-biter, 3 seats', x)
}

async function bigGame() {
  const x = await room(['gus', 'hal', 'ivy'], 1, { studySec: 60, bench: 3 })
  x.owner.skips = true
  await start(x)
  const [gus, hal] = x.people, center = () => gus.game.players.find(p => p.slot === 'C' && !p.last)
  for (const m of [{ t: 'options', slot: 'C' }, { t: 'redraw', slot: null }, { t: 'swap', playerId: center().id, to: null }]) await hal.refused(m, /owner/)
  await gus.refused({ t: 'options', slot: 'XX' }, /out of date/)
  const old = center()
  gus.send({ t: 'options', slot: 'C' })
  await gus.until('the choice', c => c.options)
  gus.send({ t: 'swap', playerId: old.id, to: gus.options[0].at })
  await hal.until('the new center', c => c.game.players.find(p => p.id === old.id).name === gus.options[0].name)
  gus.send({ t: 'redraw', slot: null })
  await hal.until('a new draw', c => c.game.changes === 2)
  const extra = { name: 'Made Up', position: 'C', club: 'Nowhere', colors: ['#ffffff', '#000000'], value: 50, age: 22 }
  for (const m of [{ t: 'add', slot: 'C', to: null }, { t: 'edit', playerId: center().id, player: extra }, { t: 'drop', playerId: center().id }]) await hal.refused(m, /owner/)
  await gus.refused({ t: 'add', slot: 'C', to: null, player: { name: 'x' } }, /out of date/)
  gus.send({ t: 'add', slot: 'C', to: null, player: extra })
  await hal.until('the added center', c => c.game.players.some(p => p.name === 'Made Up'))
  gus.send({ t: 'edit', playerId: gus.game.players.find(p => p.name === 'Made Up').id, player: { ...extra, name: 'Made Over' } })
  await hal.until('the edited center', c => c.game.players.some(p => p.name === 'Made Over'))
  gus.send({ t: 'add', slot: 'BBI', to: null })
  await hal.until('one more for the bench', c => c.game.changes === 5)
  ok('only the owner changes the options, and everybody sees it')
  await finish('classic, 4 seats, bench of 3, extra options', x)
}
async function hostedGame() {
  const x = await room(['jo', 'kim'], 1, { host: 'owner', mode: 'nailbiter', bench: 5, showMoney: true })
  assert.equal(x.owner.room.seats.find(s => s.id === x.owner.room.you).paddle, 0)
  await start(x)
  assert(!x.owner.game.managers.some(m => m.id === x.owner.room.you))
  await finish('owner hosts, 1 person and 1 computer, bench of 5, open budgets', x)
}

async function story(scenario, mode, names, bots, bench = 0) {
  const x = await room(names, bots, { ...SCENARIO[scenario].set, scenario, mode, bench, studySec: 0 })
  await x.owner.until('teams for all', c => c.room.seats.every(s => s.club) && !c.room.listProblems.length)
  await x.people.at(-1).refused({ t: 'club', seat: x.people.at(-1).room.you, club: 'Nobody FC' }, /not in the player list/)
  await start(x)
  const g = x.owner.game, n = g.managers.length
  if (process.env.SPY) setInterval(() => { const q = x.owner.game; console.log(q.phase, q.stage, JSON.stringify(q.sale && { slot: q.sale.slot, past: q.sale.past.length, open: q.sale.open, picking: q.sale.picking, lots: q.sale.lots.length, out: q.sale.out, call: q.sale.call }), q.round && [q.round.only, !!q.round.result], q.ready, q.results.length) }, 10_000).unref()
  assert(g.managers.every(m => m.club))
  await finish(`${scenario}, ${mode}, ${n} seats, bench of ${bench}`, x)
  for (const c of x.people) {
    const m = x.owner.game.managers.find(m => m.id === c.room.you)
    assert(m.sold.some(s => s.playerId === c.mine), 'the player he sold is not gone')
  }
  // Nobody has a weak last option in his starting five: a place is filled by a kept player, a bought one, the bench or the G League.
  for (const m of x.owner.game.managers) { assert.equal(Object.keys(m.team).length, 5); for (const s of Object.values(m.team)) assert(s.how !== 'last' || /-kid-/.test(s.playerId), 'a last option in a club story') }
  assert(x.people.every(c => c.rounds.size >= 1), 'no selling round was seen')
  assert(x.people.some(c => c.picked), 'nobody picked a player')
}
const verdict = () => story('verdict', 'classic', ['leo', 'mia'], 1, 5)
const race = () => story('race', 'nailbiter', ['nia', 'oli', 'pat'], 1)
/** The host picks a theme: everybody sees it, and only its teams are on sale. */
const themes = async () => {
  for (const [theme, teams, want] of [['pacific', [], ['Golden State Warriors', 'Los Angeles Clippers', 'Los Angeles Lakers', 'Phoenix Suns', 'Sacramento Kings']], ['own', ['Boston Celtics', 'Miami Heat', 'Utah Jazz'], ['Boston Celtics', 'Miami Heat', 'Utah Jazz']]]) {
    const x = await room(['ann', 'ben'], 1, { theme, teams, studySec: 300 }), [ann, ben] = x.people
    await ben.until('the theme', c => c.room.settings.theme === theme)
    if (theme === 'own') {
      await ann.refused({ t: 'settings', settings: { ...ann.room.settings, theme: 'nba' } }, /Bad settings/)
      ann.send({ t: 'settings', settings: { ...ann.room.settings, teams: [] } }); await ann.until('a problem', c => c.room.listProblems.length)
      await ann.refused({ t: 'start' }, /Pick the teams first/)
      ann.send({ t: 'settings', settings: { ...ann.room.settings, teams } }); await ann.until('no problem', c => !c.room.listProblems.length)
    }
    await start(x)
    const seen = ben.game.players.filter(p => p.club)
    assert(seen.length >= 20); for (const p of seen) assert(want.includes(p.club), `${p.name} of ${p.club} in ${theme}`)
  }
  ok('themes: only the chosen teams are on sale')
}
/** Both pools with the retired greats, played to the champion. */
const legends = async () => {
  await Promise.all([['legends', ['ann', 'ben']], ['both', ['cat', 'dan']]].map(async ([theme, names]) => {
    const x = await room(names, 1, { theme, bench: 3, breakSec: 5, mode: 'nailbiter' }), [, guest] = x.people
    await guest.until('the theme', c => c.room.settings.theme === theme)
    await start(x)
    // Three options a position for three managers, and the last of each stays hidden: ten starters are on show.
    const old = guest.game.players.filter(p => p.legend).length
    assert(theme === 'legends' ? old >= 10 : old >= 3 && old <= 7, `${old} greats on show in ${theme}`)
    await finish(theme, x)
  }))
  ok('legends: both pools play to the end')
}
const guard = setTimeout(() => { console.error('FAIL took too long'); process.exit(1) }, 1_800_000)
const only = process.env.ONLY?.split(',')
const run = Object.entries({ door, friends, hostile, sealedGame, nailGame, bigGame, hostedGame, verdict, race, themes, legends }).filter(([k]) => !only || only.includes(k))
const results = await Promise.all(run.map(([name, fn]) => fn().catch(e => { console.error(`FAIL ${name}: ${e.stack ?? e}`); return 'failed' })))
clearTimeout(guard)
const bad = results.includes('failed') || failed
if (failed) console.error(`FAIL ${failed.stack ?? failed}`)
if (!bad) ok(`no view held a hidden last option, a sealed bid, the queue or a token (${frames} views checked)`)
process.exit(bad ? 1 : 0)
