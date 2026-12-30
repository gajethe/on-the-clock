// Two real browsers against a running server: BASE=http://localhost:8790 node test/browser.mjs (pictures in OUT)
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const base = (process.env.BASE ?? 'http://localhost:8787').replace(/\/$/, ''), out = process.env.OUT ?? '/tmp/on-the-clock-browser'
mkdirSync(out, { recursive: true })
const chrome = process.env.CHROMIUM || ['/opt/pw-browsers/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync)
const browser = await chromium.launch({ executablePath: chrome, args: ['--autoplay-policy=no-user-gesture-required'] })
const problems = []
const person = async (name, size) => {
  const p = await (await browser.newContext({ viewport: size, acceptDownloads: true })).newPage()
  p.setDefaultTimeout(15_000)
  p.on('pageerror', e => problems.push(`${name}: ${e.message}`))
  p.on('console', m => m.type() === 'error' && problems.push(`${name}: ${m.text()}`))
  return p
}
const shot = (p, n) => p.screenshot({ path: join(out, n + '.png') })
const ann = await person('Ann', { width: 390, height: 844 }), ben = await person('Ben', { width: 1280, height: 800 })
try {
  await ann.goto(base)
  await ann.fill('input[autocomplete=nickname]', 'Ann')
  await ann.click('text=Open a room')
  await ann.waitForURL('**/r/*')
  await ann.waitForSelector('text=(you)')

  // A picture large enough that it has to be shrunk, and a gem.
  const photo = await ann.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 800; const x = c.getContext('2d'); x.fillStyle = '#c33'; x.fillRect(0, 0, 600, 800); x.fillStyle = '#fff'; x.fillRect(150, 200, 300, 300); return c.toDataURL('image/png') })
  const squad = ['PG', 'PG', 'SG', 'SG', 'SF', 'SF', 'PF', 'PF', 'C', 'C', 'SG', 'C'].map((position, i) => ({ name: `Red ${i + 1}`, position, club: 'Sacramento Kings', club_color: '#c8102e', trim_color: '#ffffff', country: 'USA', value_m: 10 + i * 2, age: 20 + i, award: null, photo: i ? null : photo, games: 20, points: 11.5, rebounds: 4, assists: 2 }))
  const file = join(out, 'kings.json')
  writeFileSync(file, '```json\n' + JSON.stringify([...squad, { name: 'Little Gem', position: 'C', club: 'Chicago Bulls', club_color: '#ffffff', trim_color: '#000000', country: 'USA', value_m: 15, age: 18, tier: 'gem', overall: 70, potential: 88, gem_note: 'Starts every week at 18' }]) + '\n```')
  await ann.click('.list >> text=Change')
  const [down] = await Promise.all([ann.waitForEvent('download'), ann.click('.templates >> text=Excel')])
  await ann.setInputFiles('input[type=file]', await down.path().then(async p => { const { copyFileSync } = await import('node:fs'); const t = join(out, 'players.xlsx'); copyFileSync(p, t); return t }))
  await ann.waitForSelector('.preview'); await shot(ann, '1-template')
  await ann.click('.list >> text=Back')
  await ann.setInputFiles('input[type=file]', file)
  await ann.waitForSelector('text=13 players found'); await shot(ann, '2-preview')
  await ann.click('text=Add to this list')
  await ann.waitForSelector('.list >> text=1 photo')

  // One player by hand: a price for the gem, a new one, one out, one back.
  const editor = async () => { await ann.click('text=Edit, add or remove players'); await ann.waitForSelector('.sheet .prow') }, count = async () => Number(/(\d+) players/.exec(await ann.textContent('.list'))[1])
  const had = await count()
  await editor(); await ann.getByLabel('Name or team').fill('little gem'); await ann.click('[aria-label="Edit Little Gem"]')
  await ann.getByLabel('Opening price').fill('34'); await shot(ann, '3-form'); await ann.click('text=Save him'); await ann.waitForSelector('text=Little Gem is changed')
  await ann.click('.sheet >> text=Add a player'); await ann.getByLabel('Name', { exact: true }).fill('Brand New'); await ann.getByLabel('Team', { exact: true }).fill('Chicago Bulls'); await ann.locator('.pform select').first().selectOption('C')
  await ann.getByLabel('Age', { exact: true }).fill('20'); await ann.click('text=Add him'); await ann.waitForSelector('.sheet [role=alert]')   // no value yet
  await ann.getByLabel('Worth, $m').fill('30'); await ann.click('text=Add him'); await ann.waitForSelector('text=Brand New is in')
  await ann.getByLabel('Name or team').fill('red 12'); await ann.click('[aria-label="Edit Red 12"]'); await ann.click('text=Take him out of the list'); await ann.waitForSelector('text=Red 12 is out')
  await ann.click('.sheet >> text=Undo'); await ann.waitForSelector('text=Undone'); await shot(ann, '3-editor')
  const [saved] = await Promise.all([ann.waitForEvent('download'), ann.click('.sheet >> text=Download')])
  const { readFileSync } = await import('node:fs'), mine = JSON.parse(readFileSync(await saved.path(), 'utf8'))
  assert.equal(mine.find(p => p.name === 'Little Gem').starting_price, 34); assert(mine.some(p => p.name === 'Red 12') && mine.some(p => p.name === 'Brand New'))
  await ann.click('.sheet-head button'); assert.equal(await count(), had + 1)
  await editor(); await ann.getByLabel('Name or team').fill('little gem'); await ann.click('[aria-label="Edit Little Gem"]'); assert.equal(await ann.getByLabel('Opening price').inputValue(), '34')
  await ann.click('.pform button:text-is("Back")'); await ann.click('.sheet-head button')

  await ben.goto(ann.url()); await ben.fill('input[autocomplete=nickname]', 'Ben'); await ben.click('text=Take a seat'); await ben.waitForSelector('text=(you)')
  await ann.click('section >> text=Story >> xpath=.. >> button').catch(() => ann.click('button[aria-expanded]'))
  await ann.click('.stories >> text=The rebuild'); await ann.waitForSelector('text=Sacramento Kings'); await ann.click('[aria-label=Bench] >> text=3'); await shot(ann, '4-lobby'); await shot(ben, '4-lobby-ben')
  await ann.click('text=Start the auction')

  for (const p of [ann, ben]) await p.click('text=Seen it')
  // Keep or sell, one position after the other. Both sell, so both bid for the players who are offered.
  await ann.waitForSelector('text=Position 1 of 5'); await shot(ann, '4-sell'); await shot(ben, '4-sell-ben')
  assert.equal(await ann.$('.bench'), null, 'the bench is shown while they choose')
  const seen = new Set(), lots = new Set(), end = Date.now() + 100_000
  while (Date.now() < end && lots.size < 3) for (const [p, n] of [[ann, 'ann'], [ben, 'ben']]) {
    assert.equal(await p.$('text=Change the options'), null)
    const kind = (await p.getAttribute('.stage', 'class').catch(() => 'other')) + ((await p.$('.offers')) ? ' offers' : '')
    if (!seen.has(n + kind)) { seen.add(n + kind); await shot(p, `5-${n}-${kind.replace(/\W+/g, '-')}`) }
    if (kind.includes('sold')) lots.add(await p.textContent('.ticket').catch(() => '') + lots.size * 0)
    if ((await p.textContent('.top').catch(() => '')).includes('Bidding war')) seen.add('war')
    const sell = await p.$('.ph-market .pick:has-text("Trade him and sign"):not([aria-checked=true])')
    if (sell) await sell.click().catch(() => {})
    // Both go for the first player on offer: a bidding war.
    if (!(await p.$('.offers .pick[aria-checked=true]'))) await p.click('.offers .pick:not([disabled]) >> nth=0', { timeout: 200 }).catch(() => {})
    // Ann bids, Ben gives up.
    const word = n === 'ann' ? /seen it|carry on|trade him|go for|none of them|^next|next lot|^Bid/i : /seen it|carry on|trade him|go for|none of them|^next|next lot|^Pass/i
    for (const b of await p.$$('.dock button:not([disabled])')) if (word.test(await b.textContent().catch(() => '') ?? '')) { await b.click({ timeout: 800 }).catch(() => {}); break }
    await p.waitForTimeout(150)
  }
  console.log('seen:', [...seen].join(' | '))
  assert([...seen].some(k => k.includes('offers')), 'the players on offer were never shown')
  assert(seen.has('war'), 'no bidding war')
  assert(lots.size >= 3, 'no lot was sold')
} catch (e) { problems.push(String(e.stack)); await shot(ann, 'fail-ann'); await shot(ben, 'fail-ben') }
await browser.close()
for (const p of problems) console.log('PROBLEM', p)
console.log(problems.length ? 'FAILED' : 'ok  two browsers: upload with a photo, players edited, a club story with a bench, lots sold')
process.exit(problems.length ? 1 : 0)
