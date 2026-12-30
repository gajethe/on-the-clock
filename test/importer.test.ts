import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { checkPlayer, mergeLists, parseList, templateCsv, templateJson, templateXlsx, toAge, toMillions, toPosition } from '../src/shared/importer'

const text = (name: string, body: string) => parseList(name, strToU8(body))
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c => c.charCodeAt(0))
const URI = 'data:image/png;base64,' + btoa(String.fromCharCode(...PNG))
const HEAD = 'name,position,team,team_color,trim_color,country,worth_m,age,award,photo'

const example = [HEAD, 'Jokić,C,Denver Nuggets,#0E2240,#FEC524,Serbia,89,31,,', 'Curry,PG,Golden State Warriors,#1D428A,#FFC72C,USA,34,38,MVP 2015 and 2016,']

describe('csv', () => {
  it('reads the three fenced blocks of an AI chat', () => {
    const [head, ...rows] = example
    expect(head).toBe(HEAD)
    const block = (r: string) => '```csv\n' + head + '\n' + r + '\n```'
    const pasted = `Here is your list, with all values checked.\n\n${block(rows.join('\n'))}\n\nSecond part:\n${block('Flagg,SF,Dallas Mavericks,#00538C,#B8C4CA,USA,40,20,,')}\n\n${block('Dončić,PG,Los Angeles Lakers,#552583,#FDB927,Slovenia,62,27,,')}\n\nMarket values: 29 December 2026.`
    const out = text('Pasted.csv', pasted)
    expect(out.problems).toEqual([])
    expect(out.players.map(p => p.name)).toEqual(['Jokić', 'Curry', 'Flagg', 'Dončić'])
    expect(out.players[1]).toEqual({ name: 'Curry', position: 'PG', club: 'Golden State Warriors', colors: ['#1d428a', '#ffc72c'], country: 'USA', value: 34, age: 38, award: 'MVP 2015 and 2016' })
    expect(out.name).toBe('Pasted')
    // The same without the fences, as some chat windows copy it.
    expect(text('a.csv', pasted.replace(/```(csv)?/g, '')).players).toHaveLength(4)
  })
  it('takes semicolons, tabs, a BOM, quotes, Indonesian headers and long position names', () => {
    const out = text('x.csv', '\ufeffNama;Posisi;Klub;Nilai Pasar;Tanggal Lahir;Penghargaan\r\n"O""Neil";Center;Alpha;€80.00m;Jul 21, 2000 (26);"A; B"\r\nBo;Small Forward;Alpha;€800 Th.;21/07/2004;\r\nCy;SG/SF;Alpha;7,5;2004-07-21;=1+1')
    expect(out.problems).toEqual([])
    expect(out.players.map(p => [p.name, p.position, p.value])).toEqual([['O"Neil', 'C', 80], ['Bo', 'SF', .8], ['Cy', 'SG', 7.5]])
    expect(out.players[0]!.award).toBe('A; B')
    expect(out.players[2]!.award).toBe('=1+1')
    expect(out.players[0]!.colors).toEqual(out.players[2]!.colors)
    expect(out.players[0]!.colors[0]).not.toBe(out.players[0]!.colors[1])
    expect(text('t.csv', 'name\tposition\tclub\tvalue\tage\nA\tPoint Guard\tB\t46000000\t20').players[0]).toMatchObject({ position: 'PG', value: 46 })
  })
  it('fills colours from the same club and keeps the trim different', () => {
    const out = text('x.csv', `${HEAD}\nA,C,Zed,,,,5,20,,\nB,C,Zed,sky blue,#6cabdd,,5,20,,`)
    expect(out.players[0]!.colors).toEqual(out.players[1]!.colors)
    expect(out.players[1]!.colors).toEqual(['#6cabdd', '#111111'])
  })
  it('leaves out bad rows, says why with the row number and keeps the rest', () => {
    const out = text('x.csv', `${HEAD}\nA,C,Zed,,,,5,20,,\n,C,Zed,,,,5,20,,\nB,Coach,Zed,,,,5,20,,\nC,C,Zed,,,,free,20,,\nD,C,Zed,,,,5,,,\nE,C,Zed,,,,5,20,one, two,x,y\na,C,zed,,,,9,20,,\nF,C,Zed,,,,5,20,,http://insecure.example/x.png`)
    expect(out.players.map(p => p.name)).toEqual(['A', 'D', 'F'])
    expect(out.problems.map(p => p.row)).toEqual([3, 4, 5, 7, 8, 9])
    expect(out.notes.join()).toMatch(/No age for D\. 26/)
    expect(out.players[2]!.photo).toBeUndefined()
  })
  it('moves embedded pictures into photos', () => {
    const out = text('x.csv', `${HEAD}\nA,C,Zed,,,,5,20,,\nB,C,Zed,,,,5,20,,"${URI}"`)
    expect([...out.photos.keys()]).toEqual([1])
    expect(out.photos.get(1)).toEqual({ mime: 'image/png', bytes: PNG })
    expect(out.players[1]!.photo).toBeUndefined()
  })
  it('reads values, ages and positions', () => {
    expect(['160', '7.5', '7,5', '€160m', '160.00m', '500k', '€800 Th.', '160000000', '€1.20bn', '160.000.000'].map(toMillions))
      .toEqual([160, 7.5, 7.5, 160, 160, .5, .8, 160, 1200, 160])
    expect(['', '-', 'abc', '1.2.3'].map(toMillions)).toEqual([undefined, undefined, undefined, undefined])
    const today = new Date('2026-12-29')
    expect(['26', 'Jul 21, 2000 (26)', '2000-12-30', '21/07/2000', '36728'].map(x => toAge(x, today))).toEqual([26, 26, 25, 26, 26])
    expect(['Point Guard', 'Shooting-guard', 'SF/PF', 'Power Forward', 'Centre', 'G-F', 'coach'].map(toPosition))
      .toEqual(['PG', 'SG', 'SF', 'PF', 'C', 'SF', undefined])
  })
})

describe('json', () => {
  it('reads an array, a wrapped array and lists keyed by position', () => {
    const p = { name: 'A', club: 'Zed', value: '€5m', age: 20 }
    expect(text('a.json', JSON.stringify([{ ...p, position: 'C', colors: ['#000', '#fff'] }])).players[0]!.colors).toEqual(['#000000', '#ffffff'])
    expect(text('a.json', JSON.stringify({ meta: 1, players: [{ ...p, position: 'PG' }] })).players).toHaveLength(1)
    const keyed = text('a.json', '```json\n' + JSON.stringify({ C: [p], Guards: [{ ...p, name: 'B' }] }) + '\n```')
    expect(keyed.players.map(x => x.position)).toEqual(['C', 'PG'])
  })
})

/** A workbook as Excel writes it: shared strings, a second sheet first, and a picture on a row. */
function workbook(pictureRow: number) {
  const strings = ['name', 'position', 'club', 'value_m', 'date of birth', 'Haaland', 'C', 'Manchester City', 'Kane & Co', 'Bayern', 'Notes only']
  const s = (ref: string, i: number) => `<c r="${ref}" t="s"><v>${i}</v></c>`
  const row = (r: number, cells: string) => `<row r="${r}">${cells}</row>`
  const rel = (id: string, target: string) => `<Relationship Id="${id}" Type="x" Target="${target}"/>`
  const files: Record<string, string | Uint8Array> = {
    'xl/workbook.xml': '<workbook><sheets><sheet name="Cover" sheetId="1" r:id="rId1"/><sheet name="Players" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': `<Relationships>${rel('rId1', 'worksheets/sheet1.xml')}${rel('rId2', '/xl/worksheets/sheet2.xml')}</Relationships>`,
    'xl/sharedStrings.xml': `<sst>${strings.map((v, i) => i === 8 ? '<si><r><t>Kane </t></r><r><t>&amp; Co</t></r></si>' : `<si><t>${v}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${row(1, s('A1', 10))}</sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml': `<worksheet><sheetData>${row(1, [0, 1, 2, 3, 4].map((i, c) => s('ABCDE'[c] + '1', i)).join(''))}${
      row(2, s('A2', 5) + s('B2', 6) + s('C2', 7) + '<c r="D2"><v>160000000</v></c><c r="E2" s="1"><v>36728</v></c>')}${
      row(3, s('A3', 8) + s('B3', 6) + s('C3', 9) + '<c r="D3"><v>70</v></c><c r="E3" t="inlineStr"><is><t>28.07.1993</t></is></c>')}</sheetData><drawing r:id="rId1"/></worksheet>`,
    'xl/worksheets/_rels/sheet2.xml.rels': `<Relationships>${rel('rId1', '../drawings/drawing1.xml')}</Relationships>`,
    'xl/drawings/drawing1.xml': `<xdr:wsDr><xdr:twoCellAnchor><xdr:from><xdr:col>5</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${pictureRow - 1}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>6</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${pictureRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:pic><xdr:blipFill><a:blip r:embed="rId1"/></xdr:blipFill></xdr:pic></xdr:twoCellAnchor></xdr:wsDr>`,
    'xl/drawings/_rels/drawing1.xml.rels': `<Relationships>${rel('rId1', '../media/image1.png')}</Relationships>`,
    'xl/media/image1.png': PNG,
  }
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])))
}

describe('xlsx', () => {
  it('reads shared strings, the first sheet with a header and the picture on its row', () => {
    const out = parseList('squad.xlsx', workbook(3))
    expect(out.problems).toEqual([])
    expect(out.players.map(p => [p.name, p.value])).toEqual([['Haaland', 160], ['Kane & Co', 70]])
    expect(out.players[0]!.age).toBeGreaterThanOrEqual(26)
    expect([...out.photos.keys()]).toEqual([1])
    expect([...parseList('squad.xlsx', workbook(2)).photos.keys()]).toEqual([0])
  })
})

describe('templates and malformed files', () => {
  it('reads its own three templates', () => {
    for (const [name, bytes] of [['a.csv', strToU8(templateCsv())], ['a.json', strToU8(templateJson())], ['a.xlsx', templateXlsx()]] as const) {
      const out = parseList(name, bytes)
      expect(out.problems).toEqual([])
      expect(out.players.map(p => p.name)).toEqual(['Nikola Jokić', 'Donovan Mitchell', 'Cooper Flagg'])
    }
  })
  it('never throws', () => {
    const broken = [
      ['a.xlsx', strToU8('not a zip')], ['a.xlsx', strToU8('PK\x03\x04garbage')], ['a.xlsx', templateXlsx().slice(0, 200)],
      ['a.xlsx', zipSync({ 'xl/worksheets/sheet1.xml': strToU8('<worksheet><row><c t="s"><v>99') })],
      ['a.json', strToU8('{"players": [')], ['a.json', strToU8('[1,null,"x",[[]],{}]')], ['a.json', strToU8('[{"name":{},"position":[null],"value":1e999}]')],
      ['a.csv', strToU8('')], ['a.csv', strToU8('just some words here')], ['a.csv', strToU8('name,position\n"unclosed,C\nB,C')], ['a.csv', new Uint8Array([0, 255, 1, 254])],
    ] as const
    for (const [name, bytes] of broken) {
      const out = parseList(name, bytes)
      expect(out.players).toEqual([])
      expect(out.problems.length).toBeGreaterThan(0)
    }
  })
  it('checkPlayer refuses what is wrong and drops unknown fields', () => {
    const good = { name: 'A', position: 'C', club: 'B', colors: ['#000000', '#ffffff'], value: 1, age: 20 }
    expect(checkPlayer({ ...good, evil: 1 })).toEqual(good)
    expect(checkPlayer({ ...good, photo: URI })).toMatchObject({ photo: URI })
    for (const bad of [null, [], { ...good, name: 5 }, { ...good, position: 'DM' }, { ...good, colors: ['red', '#fff'] }, { ...good, value: '1' }, { ...good, value: NaN }, { ...good, age: 7 },
      { ...good, photo: 'http://x.example/a.png' }, { ...good, photo: 'javascript:alert(1)' }, { ...good, photo: '/api/rooms/x' }, { ...good, photo: 'data:image/svg+xml;base64,AAAA' },
      { ...good, photo: 'data:image/png;base64,AAAA' }, { ...good, photo: 'https://x.example/' + 'a'.repeat(500) }, { ...good, salary: -1 }, { ...good, form: 'great' }, { ...good, seasons: [{ pts: 'x' }] }]) {
      expect(typeof checkPlayer(bad)).toBe('string')
    }
  })
})

describe('rosters from an AI chat', () => {
  const p = (name: string, more: object = {}) => ({ name, position: 'C', team: 'Utah Jazz', team_color: '#1D3C8B', trim_color: '#FFFFFF', country: 'Italy', worth_m: 20, age: 22, award: '', photo: '', ...more })
  const text = (...blocks: unknown[]) => new TextEncoder().encode(blocks.map(b => 'Here you go:\n```json\n' + JSON.stringify(b, null, 1) + '\n```\n').join('\n'))
  it('reads the optional numbers: null is unknown and 0 is zero', () => {
    const r = parseList('a.json', text([p('A', { jersey_number: 9, salary: '$12.5m', form: 'Hot', games: 17, ppg: 20.44, rebounds: 0, assists: null, blocks: '', impact: -1.5, season: '2026-27' }), p('B')]))
    expect(r.problems).toEqual([])
    expect(r.players[0]).toMatchObject({ number: 9, salary: 12.5, form: 'hot', seasons: [{ games: 17, pts: 20.4, reb: 0, impact: -1.5, season: '2026-27' }] })
    expect(r.players[0]!.seasons![0]).not.toHaveProperty('ast'); expect(r.players[1]!.seasons).toBeUndefined()
    expect(checkPlayer(r.players[0])).toEqual(r.players[0])
  })
  it('reads several blocks and the payroll of a team, in any place', () => {
    for (const blocks of [[[p('A')], { club_info: { team: 'Utah Jazz', payroll: 184.2 } }], [{ team: 'Utah Jazz', club_info: { payroll: '$184.2m' }, players: [p('A')] }], [[p('A')], { team: 'Utah Jazz', payroll_m: 184.2 }]]) {
      const r = parseList('a.json', text(...blocks))
      expect(r.problems).toEqual([]); expect(r.players.map(x => x.name)).toEqual(['A']); expect(r.clubs).toEqual([{ club: 'Utah Jazz', payroll: 184.2 }])
    }
  })
  it('joins two lists and knows Haliburton from Tyrese Haliburton', () => {
    const at = (name: string, more = {}) => parseList('a.json', text([p(name, { team: 'Indiana Pacers', age: 26, ...more })])).players[0]!
    const m = mergeLists([at('Haliburton', { award: 'All-NBA 2024' }), at('Siakam', { position: 'PF' })], [at('Tyrese Haliburton', { points: 19, games: 17 }), at('Turner', { position: 'C' })])
    expect(m).toMatchObject({ added: 1, updated: 1, from: [0, null, 1] }); expect(m.players[0]).toMatchObject({ name: 'Tyrese Haliburton', award: 'All-NBA 2024', seasons: [{ pts: 19 }] })
  })
  it('does not lose a player with a digit in his name, and reads &amp;', () => {
    const r = parseList('a.csv', new TextEncoder().encode('name,position,club,value_m,age\nPlayer 1,PG,Brighton &amp; Hove Albion,5,20\n'))
    expect(r.players).toHaveLength(1); expect(r.players[0]!.club).toBe('Brighton & Hove Albion')
  })
})
it('reads hidden gems', () => {
  const r = parseList('g.json', new TextEncoder().encode(JSON.stringify([{ name: 'Josh King', position: 'SF', club: 'Fulham', value_m: 25, age: 19, tier: 'gem', potential: 88, overall: null, gem_note: 'Left foot' }, { name: 'B', position: 'C', club: 'Fulham', value_m: 25, age: 29, tier: '', potential: 80 }])))
  expect(r.problems).toEqual([]); expect(r.players[0]!.gem).toEqual({ potential: 88, note: 'Left foot' }); expect(r.players[1]!.gem).toBeUndefined()
})

describe('rosters with gaps', () => {
  const rows = (n: number, club: string, over: object = {}) => Array.from({ length: n }, (_, i) => ({ name: `${club} ${i}`, position: 'SF', club, value_m: 20, age: 25, games: 15, points: 14, ...over }))
  const json = (x: unknown) => text('x.json', JSON.stringify(x))
  it('estimates a missing worth from the season or the salary, and says so', () => {
    const one = (over: object) => json([{ name: 'New Man', position: 'SF', club: 'Zed', age: 25, value_m: null, ...over }])
    const at = (over: object) => one(over).players[0]!
    expect(at({ points: 25, rebounds: 8, assists: 6, impact: 5 }).estimated).toBe(true); expect(at({ points: 25, rebounds: 8, assists: 6, impact: 5 }).value).toBeGreaterThan(at({ points: 12, rebounds: 4, assists: 2, impact: 0 }).value * 2)
    expect(at({ salary: 40 }).value).toBeGreaterThan(at({ salary: 5 }).value); expect(one({}).notes.join()).toMatch(/1 of 1 players/)
  })
  it('lets a whole roster replace the old one, keeps a known worth over a guess, and follows a trade', () => {
    const old = json([...rows(3, 'Zed'), { ...rows(1, 'Yon')[0], name: 'Other Man' }, { ...rows(1, 'Yon')[0], name: 'Moved Man' }]).players
    const squad = json([...rows(15, 'Zed').slice(1), { ...rows(1, 'Zed')[0], name: 'Zed 1', value_m: null }, { ...rows(1, 'Zed')[0], name: 'Moved Man' }]).players
    const guess = squad.map(p => p.name === 'Zed 1' ? { ...p, value: 3, estimated: true as const } : p), out = mergeLists(old, guess)
    expect(out.removed).toBe(1); expect(out.players.some(p => p.name === 'Zed 0')).toBe(false)
    expect(out.players.find(p => p.name === 'Zed 1')).toMatchObject({ value: 20 }); expect(out.players.find(p => p.name === 'Zed 1')!.estimated).toBeUndefined()
    expect(out.players.filter(p => p.name === 'Moved Man').map(p => p.club)).toEqual(['Zed']); expect(out.players.some(p => p.name === 'Other Man')).toBe(true)
  })
})
