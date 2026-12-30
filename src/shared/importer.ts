// Reads a player list from CSV, JSON or XLSX. Pure: runs in the browser and in Node.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { plain } from './clubs'
import { guessValue } from './value'
import { FORMS, MAX_LIST, POSITIONS, type ClubInfo, type Form, type Gem, type ListPlayer, type Position, type Stats } from './types'

export interface Problem { row: number; text: string }
export interface Photo { mime: string; bytes: Uint8Array }
export interface Parsed {
  name: string
  players: ListPlayer[]
  problems: Problem[]
  photos: Map<number, Photo>   // key = index in players
  clubs: ClubInfo[]            // facts about clubs, when the file has them
  notes: string[]              // what was worked out because the file does not say
}

export const PHOTO_MAX = 80 * 1024
const COLUMNS = ['name', 'position', 'team', 'team_color', 'trim_color', 'worth_m', 'salary_m', 'age', 'award', 'form', 'jersey_number', 'games', 'minutes', 'points', 'rebounds', 'assists', 'steals', 'blocks', 'impact', 'season', 'photo'] as const

// ---------- one player ----------
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const HTML: Record<string, string> = { '&amp;': '&', '&quot;': '"', '&#39;': "'", '&#x27;': "'", '&apos;': "'" }
const clean = (x: unknown) => typeof x === 'string' ? x.replace(/&(amp|quot|#39|#x27|apos);/g, m => HTML[m]!).replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, ' ').replace(/\s+/g, ' ').trim() : ''
const HEX = /^#[0-9a-f]{6}$/i
const DATA = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/

const sniff = (b: Uint8Array): string | null =>
  b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'image/png'
  : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
  : String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP' ? 'image/webp'
  : null

/** The bytes of a data: picture whose content really is what it says, or null. */
export function decodePhoto(uri: string): Photo | null {
  const m = DATA.exec(uri)
  if (!m) return null
  let raw: string
  try { raw = atob(m[2]!) } catch { return null }
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0))
  return sniff(bytes) === m[1] ? { mime: m[1]!, bytes } : null
}

function httpsUrl(x: string): boolean {
  if (x.length > 500 || !/^https:\/\/[^\s"'<>\\]+$/.test(x)) return false
  try { return new URL(x).protocol === 'https:' } catch { return false }
}

const NUMBERS = ['games', 'min', 'pts', 'reb', 'ast', 'stl', 'blk', 'impact'] as const
function checkSeason(x: unknown): Stats | undefined | string {
  if (!isObj(x)) return 'The numbers of a season are not valid.'
  const out: Stats = { season: clean(x.season).slice(0, 12) }
  for (const k of NUMBERS) {
    const v = x[k]
    if (v === undefined) continue
    if (typeof v !== 'number' || !Number.isFinite(v) || v < (k === 'impact' ? -40 : 0) || v > 100) return 'The numbers of a season are not valid.'
    out[k] = Math.round(v * 10) / 10
  }
  return Object.keys(out).length > 1 ? out : undefined
}
function checkGem(x: unknown): Gem | undefined | string {
  if (x === undefined) return undefined
  if (!isObj(x)) return 'The potential is not valid.'
  const out: Gem = {}, note = clean(x.note).slice(0, 160)
  for (const k of ['potential', 'overall'] as const) {
    const v = x[k]
    if (v === undefined) continue
    if (typeof v !== 'number' || !(v >= 1 && v <= 99)) return 'The potential must be from 1 to 99.'
    out[k] = v
  }
  return note ? { ...out, note } : out
}
/** A clean copy of what a list says about a team, or null. */
export function checkClub(x: unknown): ClubInfo | null {
  if (!isObj(x)) return null
  const at = (words: string) => Object.entries(x).find(([k]) => words.split(' ').includes(k.toLowerCase().replace(/[^a-z0-9]/g, '')) && typeof (x as Record<string, unknown>)[k] !== 'undefined')?.[1]
  const club = clean(at('club team name clubname teamname')).slice(0, 40), pay = at('payroll payrollm totalsalary')
  const payroll = typeof pay === 'number' ? pay : typeof pay === 'string' ? toMillions(pay) : undefined
  return club && payroll !== undefined && Number.isFinite(payroll) && payroll >= 0 && payroll <= 1000 ? { club, payroll } : null
}

/** A clean copy with known fields only, or what is wrong. */
export function checkPlayer(x: unknown): ListPlayer | string {
  if (!isObj(x)) return 'This is not a player.'
  const name = clean(x.name), club = clean(x.club), country = clean(x.country), award = clean(x.award)
  if (!name) return 'The name is missing.'
  if (name.length > 40) return 'The name is longer than 40 letters.'
  if (!(POSITIONS as readonly unknown[]).includes(x.position)) return 'The position is missing or unknown.'
  if (!club) return 'The team is missing.'
  if (club.length > 40) return 'The team name is longer than 40 letters.'
  const c = x.colors
  if (!Array.isArray(c) || c.length !== 2 || !c.every(v => typeof v === 'string' && HEX.test(v))) return 'The team colours are not valid.'
  const { value, age, salary, startingPrice: start, photo } = x
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 500) return 'The worth is missing or not valid.'
  if (salary !== undefined && !(typeof salary === 'number' && salary >= 0 && salary <= 500)) return 'The salary is not valid.'
  if (typeof age !== 'number' || !Number.isInteger(age) || age < 14 || age > 50) return 'The age must be from 14 to 50.'
  if (country.length > 40) return 'The country is longer than 40 letters.'
  if (award.length > 200) return 'The award text is longer than 200 letters.'
  if (start !== undefined && !(typeof start === 'number' && start >= 0 && start <= 1000)) return 'The starting price is not valid.'
  if (photo !== undefined) {
    if (typeof photo !== 'string') return 'The photo is not valid.'
    if (photo.startsWith('data:')) {
      if (photo.length > PHOTO_MAX * 4 / 3 + 40) return 'The photo is larger than 80 KB.'
      const p = decodePhoto(photo)
      if (!p) return 'The photo must be a PNG, JPEG or WebP picture.'
      if (p.bytes.length > PHOTO_MAX) return 'The photo is larger than 80 KB.'
    } else if (!httpsUrl(photo)) return 'The photo link must start with https:// and have at most 500 characters.'
  }
  const gem = checkGem(x.gem)
  if (typeof gem === 'string') return gem
  if (x.star !== undefined && typeof x.star !== 'boolean') return 'The mark for the best is not valid.'
  const { number, form } = x, seasons: Stats[] = []
  if (x.seasons !== undefined) {
    if (!Array.isArray(x.seasons) || x.seasons.length > 4) return 'A player has at most four seasons.'
    for (const y of x.seasons) { const z = checkSeason(y); if (typeof z === 'string') return z; if (z) seasons.push(z) }
  }
  if (number !== undefined && !(Number.isInteger(number) && (number as number) >= 0 && (number as number) <= 99)) return 'The jersey number must be from 0 to 99.'
  if (form !== undefined && !(FORMS as readonly unknown[]).includes(form)) return 'The form is not known.'
  return {
    ...(x.estimated === true && { estimated: true as const }), ...(number !== undefined && { number: number as number }),
    ...(form !== undefined && { form: form as Form }), ...(seasons.length && { seasons }), ...(gem && { gem }), ...(x.star !== undefined && { star: x.star as boolean }),
    name, position: x.position as Position, club, colors: [(c[0] as string).toLowerCase(), (c[1] as string).toLowerCase()],
    value, age, ...(salary !== undefined && { salary: salary as number }),
    ...(country && { country }), ...(award && { award }),
    ...(start !== undefined && { startingPrice: start as number }),
    ...(photo !== undefined && { photo: photo as string }),
  }
}

// ---------- words to fields ----------
const HEADERS: Record<string, string> = {}
for (const [field, words] of Object.entries({
  name: 'name player playername nama pemain namapemain',
  position: 'position pos posisi mainposition',
  club: 'team club teamname clubname currentteam currentclub tim klub',
  club_color: 'teamcolor teamcolour clubcolor clubcolour jerseycolor primary primarycolor shirtcolor color colour warna warnaklub warnautama',
  trim_color: 'trimcolor trimcolour trim secondary secondarycolor secondcolor warnakedua',
  country: 'country nationality nation negara kewarganegaraan',
  value_m: 'worthm worth valuem value marketvalue marketvaluem price nilai nilaipasar harga hargapasar',
  salary_m: 'salarym salary contract pay caphit gaji',
  age: 'age dateofbirth dob birthdate dateofbirthage umur usia tanggallahir',
  award: 'award awards penghargaan',
  shirt_number: 'jerseynumber number shirtnumber jersey shirt nomorpunggung',
  form: 'form trend',
  games: 'games gamesplayed gp g apps matches',
  min: 'minutes min mpg minutespergame mp',
  pts: 'points pts ppg pointspergame poin',
  reb: 'rebounds reb rpg trb reboundspergame',
  ast: 'assists assist ast apg assistspergame',
  stl: 'steals stl spg stealspergame',
  blk: 'blocks blk bpg blockspergame',
  impact: 'impact bpm boxplusminus plusminus netrating',
  tier: 'tier',
  world_class: 'best star superstar elite',
  potential: 'potential',
  overall: 'overall ovr rating',
  gem_note: 'gemnote note notes scoutnote',
  stats_season: 'statsseason season musim',
  starting_price: 'startingprice startprice hargaawal',
  photo: 'photo picture image photourl imageurl foto gambar',
  colors: 'colors colours',
})) for (const w of words.split(' ')) HEADERS[w] = field

const headerOf = (x: string): string | undefined => HEADERS[x.replace(/\(.*?\)|\[.*?\]/g, '').toLowerCase().replace(/[^a-z]/g, '')]
function isHeader(cells: string[]): boolean {
  // "Player 1,GK,..." is a player, not a header.
  if (cells.some(c => /\d/.test(c) && headerOf(c) === 'name')) return false
  const f = new Set(cells.map(headerOf))
  return f.has('name') && (f.has('position') || f.has('club') || f.has('value_m'))
}

const POS: Record<string, Position> = {}
for (const [p, words] of Object.entries({
  PG: 'pg pointguard pointguards point playmaker guard guards g',
  SG: 'sg shootingguard shootingguards offguard twoguard',
  SF: 'sf smallforward smallforwards wing wings gf fg swingman forward forwards f',
  PF: 'pf powerforward powerforwards bigforward stretchfour fc',
  C: 'c center centers centre cf bigman big',
})) for (const w of words.split(' ')) POS[w] = p as Position

export function toPosition(x: string): Position | undefined {
  const all = x.split(/[/,;|-]/).map(y => POS[y.toLowerCase().replace(/[^a-z]/g, '')]).filter(y => y !== undefined)
  return POS[x.toLowerCase().replace(/[^a-z]/g, '')] ?? all[0]
}

/** Millions. A plain number of 10000 or more is in euros. */
export function toMillions(x: string): number | undefined {
  let t = x.toLowerCase().replace(/€|\$|£|eur|usd|rp|\s|\u00a0|\+/g, '')
  const unit = /(billion|bn|b|million|mio\.?|mn|m|juta|jt|thousand|th\.?|ribu|rb|k)\.?$/.exec(t)?.[0] ?? ''
  t = t.slice(0, t.length - unit.length)
  if (!/^\d+([.,]\d+)*$/.test(t)) return undefined
  let n: number
  const grouped = /^\d{1,3}([.,]\d{3})+$/.test(t) ? Number(t.replace(/[.,]/g, '')) : null
  if (grouped !== null && !unit && grouped >= 10000) n = grouped
  else if (/^\d+([.,]\d+)?$/.test(t)) n = Number(t.replace(',', '.'))
  else {
    // 1.234,5 or 1,234.5: the last separator is the decimal one.
    const i = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','))
    const whole = t.slice(0, i), sep = t[i]!
    if (whole.includes(sep)) { if (grouped === null) return undefined; n = grouped } else n = Number(whole.replace(/[.,]/g, '') + '.' + t.slice(i + 1))
  }
  if (!Number.isFinite(n)) return undefined
  if (/^(billion|bn|b)/.test(unit)) n *= 1000
  else if (/^(thousand|th|ribu|rb|k)/.test(unit)) n /= 1000
  else if (!unit && n >= 10000) n /= 1e6
  return Math.round(n * 1000) / 1000
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTHS_ID: Record<string, string> = { mei: 'may', agu: 'aug', okt: 'oct', des: 'dec' }

/** An age, or a date of birth (also an Excel day number). Day comes before month in 03/04/2000. */
export function toAge(x: string, today = new Date()): number | undefined {
  const t = x.trim().toLowerCase()
  const given = /\((\d{1,2})\)/.exec(t) ?? /^(\d{1,2})(\.0+)?(\s*(years?|yrs?|tahun|th|y\.?o\.?))?$/.exec(t)
  if (given) return Number(given[1])
  let y: number, m: number, d: number, r: RegExpExecArray | null
  if (/^\d{5}(\.\d+)?$/.test(t) && +t > 15000 && +t < 60000) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(+t) * 86400_000)
    y = date.getUTCFullYear(); m = date.getUTCMonth() + 1; d = date.getUTCDate()
  } else if ((r = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t))) { y = +r[1]!; m = +r[2]!; d = +r[3]! }
  else if ((r = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(t))) { d = +r[1]!; m = +r[2]!; y = +r[3]!; if (m > 12) [d, m] = [m, d] }
  else if (/\b(19|20)\d\d\b/.test(t)) {
    y = +/\b(19|20)\d\d\b/.exec(t)![0]
    const word = /[a-z]{3}/.exec(t)?.[0] ?? ''
    m = MONTHS.indexOf(MONTHS_ID[word] ?? word) + 1 || 1
    d = +(/(?<!\d)\d{1,2}(?!\d)/.exec(t)?.[0] ?? 1)
  } else return undefined
  const mm = today.getUTCMonth() + 1
  return today.getUTCFullYear() - y - (mm < m || (mm === m && today.getUTCDate() < d) ? 1 : 0)
}

const NAMED: Record<string, string> = {
  white: '#ffffff', black: '#111111', red: '#d00027', blue: '#1452b8', navy: '#132257', skyblue: '#6cabdd', lightblue: '#6cabdd',
  royalblue: '#0050c8', darkblue: '#132257', yellow: '#fde100', gold: '#d4af37', orange: '#f57c1f', green: '#0a8a3f',
  darkgreen: '#05502a', purple: '#5b2a86', violet: '#5b2a86', maroon: '#7a263a', claret: '#670e36', crimson: '#a50044',
  burgundy: '#6c1d45', pink: '#f27eb2', grey: '#808080', gray: '#808080', silver: '#c0c0c0', brown: '#7b4b2a', teal: '#0f7f7f',
  turquoise: '#1fb5ad', cyan: '#12a0d7', amber: '#ffbf00', cream: '#f5efd8', beige: '#e8dcc0', lime: '#a4d233',
  putih: '#ffffff', hitam: '#111111', merah: '#d00027', biru: '#1452b8', birumuda: '#6cabdd', birutua: '#132257', kuning: '#fde100',
  hijau: '#0a8a3f', ungu: '#5b2a86', jingga: '#f57c1f', oranye: '#f57c1f', abuabu: '#808080', emas: '#d4af37',
}
export function toColor(x: string): string | undefined {
  const t = x.trim().toLowerCase()
  const hex = /^#?([0-9a-f]{6})$/.exec(t)?.[1] ?? /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(t)?.slice(1).map(c => c + c).join('')
  return hex ? '#' + hex : NAMED[t.replace(/[^a-z]/g, '')]
}
const rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))
const near = (a: string, b: string) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]!)) < 90
const contrast = (c: string) => { const [r, g, b] = rgb(c); return r! * .3 + g! * .6 + b! * .1 > 140 ? '#111111' : '#ffffff' }
function fromClub(club: string): string {
  let h = 0
  for (const ch of club.toLowerCase()) h = (h * 31 + ch.codePointAt(0)!) >>> 0
  const hue = h % 360, f = (n: number) => { const k = (n + hue / 30) % 12; return Math.round(255 * (.4 - .26 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0') }
  return `#${f(0)}${f(8)}${f(4)}`
}

// ---------- rows ----------
interface Raw { row: number; fields: Record<string, string>; picture?: Photo; seasons?: unknown[] }

function build(name: string, raws: Raw[], problems: Problem[], infos: ClubInfo[] = []): Parsed {
  const players: ListPlayer[] = [], photos = new Map<number, Photo>()
  const clubs = new Map<string, [string | undefined, string | undefined]>()
  const colorsOf = (f: Record<string, string>): [string | undefined, string | undefined] => {
    const both = (f.colors ?? '').split(/[,;/|]/)
    return [toColor(f.club_color || both[0] || ''), toColor(f.trim_color || both[1] || '')]
  }
  for (const { fields: f } of raws) {
    const key = clean(f.club).toLowerCase(), [a, b] = colorsOf(f), had = clubs.get(key)
    clubs.set(key, [had?.[0] ?? a, had?.[1] ?? b])
  }
  const noAge: string[] = []
  const seen = new Set<string>()
  for (const { row, fields: f, picture, seasons: past } of raws) {
    const fail = (text: string) => problems.push({ row, text: clean(f.name) ? `${clean(f.name).slice(0, 40)}: ${text}` : text })
    try {
      const position = toPosition(f.position ?? '')
      if (clean(f.name) && !position) { fail(f.position ? `"${clean(f.position).slice(0, 30)}" is not a position I know.` : 'The position is missing.'); continue }
      const known = toMillions(f.value_m ?? ''), blank = (x?: string) => /^\s*(-|\?|null|none|n\/a|unknown)?\s*$/i.test(x ?? '')
      const age = toAge(f.age ?? '') ?? (blank(f.age) ? 26 : undefined), salary = toMillions(f.salary_m ?? '')
      const n = (x?: string) => { const t = x?.trim().replace(',', '.') ?? ''; return t && Number.isFinite(+t) && Math.abs(+t) <= 100 ? +t : undefined }
      const numbers = Object.fromEntries(NUMBERS.map(k => [k, n(f[k])]).filter(([k, v]) => v !== undefined && (k === 'impact' || (v as number) >= 0))) as Partial<Stats>
      const stats: Stats = { season: clean(f.stats_season), ...numbers }
      // No worth at all is worked out from the season, or from the salary. A worth that makes no sense is still a mistake.
      const value = known ?? (blank(f.value_m) && position ? guessValue({ stats, ...(salary !== undefined && { salary }) }) : undefined), estimated = known === undefined
      if (clean(f.name) && value === undefined) { fail('The worth is not a number.'); continue }
      if (clean(f.name) && age === undefined) { fail('The age or date of birth is missing.'); continue }
      const club = clean(f.club), [a, b] = colorsOf(f), had = clubs.get(club.toLowerCase())
      const shirt = a ?? had?.[0] ?? fromClub(club)
      let trim = b ?? had?.[1] ?? contrast(shirt)
      if (near(shirt, trim)) trim = contrast(shirt)

      const start = f.starting_price?.trim() ? toMillions(f.starting_price) : undefined
      if (f.starting_price?.trim() && !(start !== undefined && start <= 1000)) fail('The starting price is ignored: it is not a valid amount.')
      const link = (f.photo ?? '').trim()
      let photo: string | undefined, embedded = picture
      if (link.startsWith('data:')) {
        const p = decodePhoto(link.replace(/\s/g, ''))
        if (p) embedded ??= p
        else fail('The photo is ignored: it is not a PNG, JPEG or WebP picture.')
      } else if (link && !/^(-|none|n\/a)$/i.test(link)) {
        if (httpsUrl(link)) photo = link
        else fail('The photo is ignored: the link must start with https://.')
      }

      const count = (x: string | undefined) => { const t = x?.trim() ?? ''; return /^\d{1,3}(\.0+)?$/.test(t) ? Math.round(+t) : undefined }
      const number = count(f.shirt_number), form = (f.form ?? '').trim().toLowerCase()
      const years = (past ?? []).slice(0, 4).map(checkSeason).filter(y => isObj(y))
      // A list may say "gem", or "standard" for everybody else.
      const gem = /gem|wonderkid/i.test(f.tier ?? '') ? { potential: count(f.potential) || undefined, overall: count(f.overall) || undefined, note: f.gem_note } : undefined

      const p = checkPlayer({
        star: /^(yes|true|1|ya|x)$/i.test(f.world_class?.trim() ?? '') ? true : /^(no|false|0|tidak)$/i.test(f.world_class?.trim() ?? '') ? false : undefined,
        gem, seasons: years.length ? years : Object.keys(numbers).length ? [stats] : undefined, number: number !== undefined && number <= 99 ? number : undefined, form: (FORMS as readonly string[]).includes(form) ? form : undefined, salary,
        name: f.name, position, club: f.club, colors: [shirt, trim], value, age, ...(estimated && { estimated: true }), country: f.country,
        award: /^\s*(-|none|no|n\/a)\s*$/i.test(f.award ?? '') ? '' : f.award,
        startingPrice: start !== undefined && start <= 1000 ? start : undefined,
        photo: embedded ? undefined : photo,
      })
      if (typeof p === 'string') { fail(p); continue }
      const id = `${plain(p.name)}|${plain(p.club)}`
      if (seen.has(id)) { fail('This player is in the list twice. The first one is kept.'); continue }
      if (players.length >= MAX_LIST) { fail(`Only ${MAX_LIST} players fit. This one and the rest are left out.`); break }
      seen.add(id)
      if (toAge(f.age ?? '') === undefined) noAge.push(p.name)
      if (embedded) photos.set(players.length, embedded)
      players.push(p)
    } catch { fail('This row could not be read.') }
  }
  if (!raws.length && !problems.length) problems.push({ row: 0, text: 'No players found. The first line needs the column names, for example: name,position,team,worth_m,age' })
  problems.sort((a, b) => a.row - b.row)
  const guessed = players.filter(p => p.estimated).length, notes: string[] = []
  if (guessed) notes.push(`${guessed} of ${players.length} players came without a worth. Theirs is estimated from the season or the salary.`)
  if (noAge.length) notes.push(`No age for ${noAge.slice(0, 8).join(', ')}${noAge.length > 8 ? ` and ${noAge.length - 8} more` : ''}. 26 is assumed.`)
  return { name, players, problems, photos, clubs: infos, notes }
}

function toRaw(row: number, header: (string | undefined)[], cells: string[]): Raw {
  const fields: Record<string, string> = {}
  header.forEach((h, i) => { if (h && !fields[h]?.trim()) fields[h] = cells[i] ?? '' })
  return { row, fields }
}

// ---------- CSV ----------
function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
}

/** One record from `at`. A quote that never closes properly is an ordinary letter. */
function record(text: string, at: number, sep: string): { cells: string[]; next: number; lines: number } {
  const cells: string[] = []
  let i = at, lines = 1
  for (;;) {
    let cell: string | null = null, j = i
    while (text[j] === ' ') j++
    if (text[j] === '"') {
      let out = '', k = j + 1
      for (; k < text.length && k - j < 2000; k++) {
        if (text[k] !== '"') out += text[k]
        else if (text[k + 1] === '"') { out += '"'; k++ }
        else break
      }
      let e = k + 1
      while (text[e] === ' ') e++
      if (text[k] === '"' && (e >= text.length || text[e] === sep || text[e] === '\n' || text[e] === '\r')) {
        cell = out; i = e; lines += out.split('\n').length - 1
      }
    }
    if (cell === null) {
      let e = i
      while (e < text.length && text[e] !== sep && text[e] !== '\n') e++
      cell = text.slice(i, e).replace(/\r$/, ''); i = e
    }
    cells.push(cell.trim())
    if (text[i] === '\r') i++
    if (text[i] === sep) { i++; continue }
    return { cells, next: i + 1, lines }
  }
}

/** Markdown code fences from a chat: keep what is inside them, and the line numbers. */
function unfence(text: string): string {
  const lines = text.split('\n')
  let inside = false
  const marks = lines.map(l => {
    if (/^\s*(```|~~~)/.test(l)) { inside = !inside; return 'fence' }
    return inside ? 'in' : 'out'
  })
  const header = (l: string) => [',', ';', '\t'].some(s => isHeader(l.split(s).map(c => c.replace(/"/g, ''))))
  const only = lines.some((l, i) => marks[i] === 'in' && (header(l) || /^\s*[[{]/.test(l)))
  // A block that lost its fence still counts when it starts with its own header line.
  let loose = false
  return lines.map((l, i) => {
    if (marks[i] === 'fence') { loose = false; return '' }
    if (!only || marks[i] === 'in') return l
    loose = header(l) || (loose && /[,;\t].*[,;\t].*[,;\t]/.test(l))
    return loose ? l : ''
  }).join('\n')
}

function fromCsv(name: string, text: string): Parsed {
  const raws: Raw[] = [], problems: Problem[] = []
  let header: (string | undefined)[] | null = null, sep = ',', at = 0, row = 1
  while (at < text.length && raws.length <= MAX_LIST * 2) {
    const end = text.indexOf('\n', at), line = text.slice(at, end < 0 ? text.length : end)
    const found = [',', ';', '\t'].find(s => isHeader(record(line, 0, s).cells))
    if (found) sep = found
    const r = record(text, at, sep), cells = r.cells, filled = cells.filter(Boolean)
    if (found) header = cells.map(headerOf)
    else if (header && filled.length) {
      const prose = filled.length === 1 && (filled[0]!.split(/\s+/).length > 3 || /^(csv|copy code|copy|download)$/i.test(filled[0]!))
      if (cells.slice(header.length).some(Boolean)) problems.push({ row, text: `${cells[0]!.slice(0, 40)}: this row has more cells than the header. Look for a comma inside a cell.` })
      else if (!prose && !cells.every(c => /^[-:|\s]*$/.test(c))) raws.push(toRaw(row, header, cells))
    }
    at = r.next; row += r.lines
  }
  if (!header) problems.push({ row: 1, text: 'No header line found. It needs the column names, for example: name,position,team,worth_m,age' })
  return build(name, raws, problems)
}

// ---------- JSON ----------
/** Every outermost [...] or {...} in a text. */
function blocks(text: string): string[] {
  const out: string[] = []
  let depth = 0, from = 0, quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; continue }
    if (c === '"' && depth) quoted = true
    else if (c === '[' || c === '{') { if (!depth++) from = i }
    else if ((c === ']' || c === '}') && depth && !--depth) out.push(text.slice(from, i + 1))
  }
  if (depth) out.push(text.slice(from))
  return out
}
function fromJson(name: string, text: string): Parsed {
  const values: unknown[] = [], late: Problem[] = []
  try { values.push(JSON.parse(text)) } catch {
    // Several blocks after each other with talk in between, as pasted from a chat.
    let broken = false
    for (const part of blocks(text)) try { values.push(JSON.parse(part)) } catch { broken = true }
    if (!values.length) return build(name, [], [{ row: 1, text: 'This is not valid JSON.' }])
    if (broken) late.push({ row: 0, text: 'One block is not valid JSON and was left out. It may have been cut off.' })
  }
  const raws: Raw[] = [], problems: Problem[] = late, infos: ClubInfo[] = []
  let row = 0
  // Facts about a club look a little like a player: a name, but no worth.
  const info = (x: unknown) => {
    if (!isObj(x) || Object.keys(x).some(k => headerOf(k) === 'value_m') || (typeof x.position === 'string' && toPosition(x.position))) return false
    const c = checkClub(x)
    if (c && !infos.some(i => plain(i.club) === plain(c.club))) infos.push(c)
    return !!c
  }
  const add = (x: unknown, position?: string) => {
    if (info(x)) return
    row++
    if (!isObj(x)) { problems.push({ row, text: 'This is not a player.' }); return }
    const fields: Record<string, string> = {}
    for (const [k, v] of Object.entries(x)) {
      const h = headerOf(k)
      if (h && !fields[h] && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || Array.isArray(v))) fields[h] = Array.isArray(v) ? v.join(h === 'award' ? '; ' : ',') : String(v)
    }
    if (position && !fields.position) fields.position = position
    raws.push({ row, fields, ...(Array.isArray(x.seasons) && { seasons: x.seasons }) })
  }
  const walk = (x: unknown, depth: number) => {
    if (depth > 4 || raws.length > MAX_LIST * 2) return
    if (Array.isArray(x)) { for (const v of x) if (Array.isArray(v) || (isObj(v) && Object.values(v).some(y => Array.isArray(y) && y.some(z => isObj(z) && Object.keys(z).some(k => headerOf(k) === 'name'))))) walk(v, depth + 1); else add(v); return }
    if (!isObj(x)) return
    const team = isObj(x.club_info) || (!!(x.club ?? x.team) && Object.values(x).some(v => Array.isArray(v) && v.some(isObj)))
    if (isObj(x.club_info)) info({ club: x.club ?? x.team ?? x.name, ...x.club_info })
    else if (!team && !Object.values(x).some(Array.isArray) || !Object.values(x).some(v => Array.isArray(v) && v.some(isObj))) { if (info(x)) return }
    if (Object.keys(x).some(k => headerOf(k) === 'name') && !Object.values(x).some(v => Array.isArray(v) && v.some(isObj))) { add(x); return }
    const keyed = Object.entries(x).filter(([k, v]) => toPosition(k) && Array.isArray(v))
    if (keyed.length) { for (const [k, v] of keyed) for (const p of v as unknown[]) add(p, k); return }
    for (const [k, v] of Object.entries(x)) if (k !== 'club_info' && (isObj(v) || (Array.isArray(v) && v.some(y => isObj(y) || Array.isArray(y))))) walk(v, depth + 1)
  }
  for (const v of values) walk(v, 0)
  return build(name, raws, problems, infos)
}

// ---------- XLSX ----------
const unxml = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (all, e: string) => {
  if (e[0] !== '#') return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()]!
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)
  return n <= 0x10ffff ? String.fromCodePoint(n) : all
})

/** Every <tag> element with its attributes and inner text. Linear time, also on broken files. */
function elements(xml: string, tag: string): { attrs: string; body: string }[] {
  const out: { attrs: string; body: string }[] = []
  const open = new RegExp(`<${tag}(?=[\\s/>])([^>]*)>`, 'g')
  let m: RegExpExecArray | null
  while ((m = open.exec(xml))) {
    if (m[1]!.endsWith('/')) { out.push({ attrs: m[1]!, body: '' }); continue }
    const end = xml.indexOf(`</${tag}>`, open.lastIndex)
    if (end < 0) break
    out.push({ attrs: m[1]!, body: xml.slice(open.lastIndex, end) })
    open.lastIndex = end + tag.length + 3
  }
  return out
}
const attr = (attrs: string, name: string) => { const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(attrs); return m ? unxml(m[2] ?? m[3]!) : undefined }
const textOf = (xml: string) => elements(xml.replace(/<rPh[\s\S]*?<\/rPh>/g, ''), 't').map(t => unxml(t.body)).join('')

function fromXlsx(name: string, bytes: Uint8Array): Parsed {
  const bad = (text: string) => build(name, [], [{ row: 0, text }])
  let files: Record<string, Uint8Array>
  try {
    let total = 0
    files = unzipSync(bytes, { filter: f => f.originalSize <= 20e6 && (total += f.originalSize) <= 80e6 })
  } catch { return bad('This file is not a readable Excel file. Save it as .xlsx and try again.') }
  // Element prefixes such as <x:row> or <xdr:from> are dropped.
  const xml = (path: string) => files[path] ? strFromU8(files[path]!).replace(/<(\/?)[A-Za-z0-9]+:/g, '<$1') : ''
  const resolve = (from: string, target: string) => {
    const parts = target.startsWith('/') ? [] : from.split('/').slice(0, -1)
    for (const p of target.split('/')) if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p)
    return parts.join('/')
  }
  const rels = (path: string) => new Map(elements(xml(path.replace(/([^/]+)$/, '_rels/$1.rels')), 'Relationship')
    .map(r => [attr(r.attrs, 'Id') ?? '', resolve(path, attr(r.attrs, 'Target') ?? '')]))

  const strings = elements(xml('xl/sharedStrings.xml'), 'si').map(s => textOf(s.body))
  const workbook = rels('xl/workbook.xml')
  let sheets = elements(xml('xl/workbook.xml'), 'sheet').map(s => workbook.get(attr(s.attrs, 'r:id') ?? '') ?? '').filter(p => files[p])
  if (!sheets.length) sheets = Object.keys(files).filter(p => /^xl\/worksheets\/[^/]+\.xml$/.test(p)).sort()

  for (const sheet of sheets) {
    let header: (string | undefined)[] | null = null, rowNo = 0
    const raws: Raw[] = [], byRow = new Map<number, Raw>()
    for (const row of elements(xml(sheet), 'row')) {
      rowNo = Number(attr(row.attrs, 'r')) || rowNo + 1
      const cells: string[] = []
      let col = -1
      for (const c of elements(row.body, 'c')) {
        const ref = /^[A-Z]{1,3}/.exec(attr(c.attrs, 'r') ?? '')?.[0]
        col = ref ? [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : col + 1
        if (col > 200) continue
        const type = attr(c.attrs, 't'), v = unxml(elements(c.body, 'v')[0]?.body ?? '')
        cells[col] = (type === 's' ? strings[+v] ?? '' : type === 'inlineStr' ? textOf(c.body) : type === 'e' ? '' : v).trim()
      }
      const full = Array.from(cells, c => c ?? '')
      if (isHeader(full)) header = full.map(headerOf)
      else if (header && full.some(Boolean)) {
        const raw = toRaw(rowNo, header, full)
        raws.push(raw); byRow.set(rowNo, raw)
        if (raws.length > MAX_LIST * 2) break
      }
    }
    if (!header) continue

    const problems: Problem[] = []
    for (const drawing of rels(sheet).values()) {
      if (!/drawings\/[^/]+\.xml$/.test(drawing)) continue
      const media = rels(drawing), text = xml(drawing)
      for (const a of [...elements(text, 'twoCellAnchor'), ...elements(text, 'oneCellAnchor')]) {
        const id = /<blip\b[^>]*\sr:embed\s*=\s*"([^"]*)"/.exec(a.body)?.[1]
        const file = id ? files[media.get(id) ?? ''] : undefined
        if (!file) continue
        // The row under the middle of the picture, taking a usual row of 15 points.
        const edge = (tag: string) => {
          const e = elements(a.body, tag)[0]?.body
          if (e === undefined) return undefined
          return Number(elements(e, 'row')[0]?.body) + Math.min(.99, (Number(elements(e, 'rowOff')[0]?.body) || 0) / 190500)
        }
        const from = edge('from'), to = edge('to')
        if (from === undefined || Number.isNaN(from)) continue
        const middle = Math.floor(to === undefined || Number.isNaN(to) ? from : (from + to) / 2) + 1
        const raw = byRow.get(middle) ?? byRow.get(Math.floor(from) + 1)
        if (!raw) continue
        const mime = sniff(file)
        if (mime) raw.picture ??= { mime, bytes: file }
        else problems.push({ row: raw.row, text: 'The picture is ignored: use PNG, JPEG or WebP.' })
      }
    }
    return build(name, raws, problems)
  }
  return bad('No sheet has a header row with the column names, for example: name, position, team, worth_m, age')
}

// ---------- entry ----------
export function parseList(fileName: string, bytes: Uint8Array): Parsed {
  const name = clean(fileName.replace(/^.*[/\\]/, '').replace(/\.(csv|tsv|txt|json|xlsx)$/i, '')).slice(0, 40) || 'My players'
  try {
    if ((bytes[0] === 0x50 && bytes[1] === 0x4b) || /\.xlsx$/i.test(fileName)) return fromXlsx(name, bytes)
    if (bytes.length > 30e6) return build(name, [], [{ row: 0, text: 'This file is too large.' }])
    const text = unfence(decodeText(bytes).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'))
    return /^\s*[[{]/.test(text) ? fromJson(name, text) : fromCsv(name, text)
  } catch {
    return build(name, [], [{ row: 0, text: 'This file could not be read.' }])
  }
}

// ---------- templates ----------
const EXAMPLES: string[][] = [
  ['Nikola Jokić', 'C', 'Denver Nuggets', '#0E2240', '#FEC524', '89', '59', '31', 'MVP 2024; All-NBA first team 2024, 2025', 'steady', '15', '30', '34.8', '28.4', '12.6', '10.2', '1.4', '0.7', '12.9', '2026-27', ''],
  ['Donovan Mitchell', 'SG', 'Cleveland Cavaliers', '#6F263D', '#FFB81C', '33', '50', '30', 'All-NBA first team 2025', '', '45', '', '', '', '', '', '', '', '', '', ''],
  ['Cooper Flagg', 'SF', 'Dallas Mavericks', '#00538C', '#B8C4CA', '', '14.5', '20', '', '', '32', '29', '34', '21.5', '7', '4.6', '1.4', '0.9', '3.1', '2026-27', ''],
]
const NUMERIC = new Set([5, 6, 7, 10, 11, 12, 13, 14, 15, 16, 17, 18])

export const templateCsv = (): string => [COLUMNS.join(','), ...EXAMPLES.map(r => r.map(x => x.includes(',') ? `"${x}"` : x).join(','))].join('\n') + '\n'
export const templateJson = (): string => JSON.stringify(EXAMPLES.map(r =>
  Object.fromEntries(COLUMNS.map((c, i) => [c, NUMERIC.has(i) ? r[i] ? Number(r[i]) : null : r[i]]))), null, 2) + '\n'

/** A list as a file that can be read again. */
export const listJson = (players: readonly ListPlayer[]): string => JSON.stringify(players.map(p => { const y = p.seasons?.[0]; return {
  name: p.name, position: p.position, team: p.club, team_color: p.colors[0], trim_color: p.colors[1], country: p.country, worth_m: p.value, salary_m: p.salary, age: p.age, award: p.award, form: p.form,
  best: p.star, starting_price: p.startingPrice, jersey_number: p.number, ...(p.gem && { tier: 'gem', potential: p.gem.potential, overall: p.gem.overall, gem_note: p.gem.note }),
  games: y?.games, minutes: y?.min, points: y?.pts, rebounds: y?.reb, assists: y?.ast, steals: y?.stl, blocks: y?.blk, impact: y?.impact, season: y?.season, seasons: (p.seasons?.length ?? 0) > 1 ? p.seasons : undefined, photo: p.photo,
} }), null, 1) + '\n'

export function templateXlsx(): Uint8Array {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const rows = [[...COLUMNS] as string[], ...EXAMPLES].map((cells, r) => `<row r="${r + 1}">${cells.map((v, c) => {
    const ref = `${String.fromCharCode(65 + c)}${r + 1}`
    return r && NUMERIC.has(c) && v ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`
  }).join('')}</row>`).join('')
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships'
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
  return zipSync(Object.fromEntries(Object.entries({
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Players" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${main}"><cols><col min="1" max="21" width="18" customWidth="1"/></cols><sheetData>${rows}</sheetData></worksheet>`,
  }).map(([k, v]) => [k, strToU8(head + v)])))
}

// ---------- two lists into one ----------
/** The same person at the same club, also when one list says "Haaland" and the other "Erling Haaland". */
function same(a: ListPlayer, b: ListPlayer): boolean {
  if (plain(a.club) !== plain(b.club)) return false
  const x = plain(a.name).split(' '), y = plain(b.name).split(' ')
  if (x.join() === y.join()) return true
  const [few, many] = x.length < y.length ? [x, y] : [y, x]
  return few.length < many.length && few.every(w => many.includes(w)) && Math.abs(a.age - b.age) <= 1 && a.position === b.position
}
/** He was traded: the same full name and age at another team. */
const moved = (a: ListPlayer, b: ListPlayer) => plain(a.name) === plain(b.name) && plain(a.name).includes(' ') && Math.abs(a.age - b.age) <= 1 && plain(a.club) !== plain(b.club)
const FULL = 10
/** Adds a list to another one. What the new list knows about a player wins; what it does not know stays.
 *  A whole squad replaces the old squad of that club. */
export function mergeLists(old: readonly ListPlayer[], add: readonly ListPlayer[]): { players: ListPlayer[]; from: (number | null)[]; added: number; updated: number; removed: number } {
  let players = [...old], from: (number | null)[] = old.map(() => null)
  let added = 0, updated = 0
  add.forEach((p, i) => {
    const near = players.findIndex(x => same(x, p)), at = near >= 0 ? near : players.findIndex(x => moved(x, p))
    if (at >= 0) {
      const had = players[at]!, { estimated: _, ...rest } = had, guess = p.estimated && !had.estimated
      players[at] = { ...rest, ...p, name: p.name.length < 4 ? had.name : p.name, ...(guess && { value: had.value }) }
      if (guess) delete players[at]!.estimated
      from[at] = i; updated++
    } else if (players.length < MAX_LIST) { players.push(p); from.push(i); added++ }
  })
  const size = new Map<string, number>()
  for (const p of add) size.set(plain(p.club), (size.get(plain(p.club)) ?? 0) + 1)
  const stay = players.map((p, i) => from[i] !== null || (size.get(plain(p.club)) ?? 0) < FULL), removed = stay.filter(x => !x).length
  players = players.filter((_, i) => stay[i]); from = from.filter((_, i) => stay[i])
  return { players, from, added, updated, removed }
}
