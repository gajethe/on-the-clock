// The form for one player, in the lobby and in a running game, and the host's own list of players.
import { useRef, useState } from 'preact/hooks'
import { plain, positionsFor } from '../shared/clubs'
import { checkPlayer, listJson } from '../shared/importer'
import { FORMS, MAX_LIST, POSITIONS, SLOT_NAME, type Form, type ListPlayer, type Position, type PublicPlayer, type Slot, type Stats } from '../shared/types'
import { formWord, Shirt } from './art'
import { Icon } from './icons'
import { download, money, plural, shrink } from './lib'
import { Sheet } from './sheet'
import type { Saved } from './store'

const POSITION: Record<string, string> = SLOT_NAME
const COUNTS = [['games', 'Games'], ['min', 'Minutes'], ['pts', 'Points'], ['reb', 'Rebounds'], ['ast', 'Assists'], ['stl', 'Steals'], ['blk', 'Blocks'], ['impact', 'Impact']] as const
type Clubs = ReadonlyMap<string, [string, string]>
export const clubColors = (players: readonly { club?: string; colors?: [string, string] }[]): Clubs => new Map(players.filter(p => p.club && p.colors).map(p => [p.club!, p.colors!]))

/** Everything about one player. `slot` fixes where he plays, as in a running game. */
export function PlayerForm({ from, clubs, slot, busy, save, back, remove }: {
  from?: Partial<ListPlayer> | PublicPlayer; clubs: Clubs; slot?: Slot; busy?: boolean; save: (p: ListPlayer) => void; back: () => void; remove?: () => void
}) {
  const p = (from ?? {}) as Partial<ListPlayer>, places = slot ? positionsFor(slot) : POSITIONS
  const [f, setF] = useState({
    name: p.name ?? '', club: p.club ?? '', position: p.position ?? places[0]!, a: p.colors?.[0] ?? '#33424f', b: p.colors?.[1] ?? '#edeae2', age: String(p.age ?? ''), value: String(p.value ?? ''), salary: String(p.salary ?? ''), form: p.form,
    award: p.award ?? '', price: String(p.startingPrice ?? ''), photo: p.photo ?? '', star: p.star,
    ...Object.fromEntries(COUNTS.map(([k]) => [k, String(p.seasons?.[0]?.[k] ?? '')])) as Record<typeof COUNTS[number][0], string>,
  })
  const [error, setError] = useState('')
  const put = (patch: Partial<typeof f>) => { setF({ ...f, ...patch }); setError('') }
  const num = (x: string) => x.trim() === '' ? undefined : Number(x.replace(',', '.'))
  const submit = () => {
    const stats: Stats = { season: p.seasons?.[0]?.season ?? '' }
    for (const [k] of COUNTS) { const v = num(f[k]); if (v !== undefined) stats[k] = v }
    const value = num(f.value), { estimated: _, ...rest } = p, own = f.photo.startsWith('/')
    const made = checkPlayer({
      ...rest, ...(p.estimated && value === p.value && { estimated: true }), name: f.name, club: f.club, position: f.position, colors: [f.a, f.b], age: num(f.age), value,
      award: f.award, startingPrice: num(f.price), salary: num(f.salary), form: f.form, photo: own ? undefined : f.photo.trim() || undefined, star: f.star, seasons: [stats, ...(p.seasons ?? []).slice(1)],
    })
    if (typeof made === 'string') return setError(made)
    save(own ? { ...made, photo: f.photo } : made)
  }
  const picture = async (file: File | undefined) => {
    if (!file) return
    const small = await shrink(file)
    if (small) put({ photo: small }); else setError('This picture could not be read.')
  }
  const text = (k: 'name' | 'club' | 'award' | 'photo' | 'age' | 'value' | 'salary' | 'price' | typeof COUNTS[number][0], label: string, more: Record<string, unknown> = {}) =>
    <label class="field"><span>{label}</span><input value={f[k]} onInput={e => put({ [k]: e.currentTarget.value })} {...more} /></label>
  const n = { inputMode: 'decimal' as const, autocomplete: 'off' }
  return (
    <form class="pform" onSubmit={e => { e.preventDefault(); submit() }}>
      {text('name', 'Name', { maxLength: 40, autocomplete: 'off' })}
      <div class="two">
        <label class="field"><span>Team</span><input list="clubs" value={f.club} maxLength={40} autocomplete="off" onInput={e => { const club = e.currentTarget.value, c = clubs.get(club); put({ club, ...(c && { a: c[0], b: c[1] }) }) }} />
          <datalist id="clubs">{[...clubs.keys()].sort().map(c => <option key={c} value={c} />)}</datalist></label>
        <div class="field"><span>Jersey and trim</span><div class="colors">
          <input type="color" aria-label="Jersey colour" value={f.a} onInput={e => put({ a: e.currentTarget.value })} /><input type="color" aria-label="Trim colour" value={f.b} onInput={e => put({ b: e.currentTarget.value })} />
          <Shirt colors={[f.a, f.b]} club={f.club} label={f.position} size={44} /></div></div>
      </div>
      {places.length > 1 && <label class="field"><span>Position</span><select value={f.position} onChange={e => put({ position: e.currentTarget.value as Position })}>{places.map(x => <option key={x} value={x}>{POSITION[x]}</option>)}</select></label>}
      <div class="two">{text('age', 'Age', n)}{text('value', 'Worth, $m', n)}{text('salary', 'Salary, $m', n)}{text('price', 'Opening price', { ...n, placeholder: 'Auto' })}</div>
      <div class="field"><span>One of the best at his position</span>
        <div class="seg" role="group" aria-label="One of the best">{([[undefined, 'Work it out'], [true, 'Yes'], [false, 'No']] as const).map(([v, label]) => <button type="button" key={label} aria-pressed={f.star === v} onClick={() => put({ star: v })}>{label}</button>)}</div></div>
      <label class="field"><span>Form</span><select value={f.form ?? ''} onChange={e => put({ form: (e.currentTarget.value || undefined) as Form | undefined })}><option value="">Not shown</option>{FORMS.map(x => <option key={x} value={x}>{formWord(x)}</option>)}</select></label>
      <h3>{p.seasons?.[0]?.season ? `Season ${p.seasons[0].season}` : 'This season'}, per game</h3>
      <div class="three">{COUNTS.map(([k, label]) => <div key={k}>{text(k, label, n)}</div>)}</div>
      {text('award', 'Awards', { maxLength: 200, placeholder: "All-NBA 2026" })}
      {f.photo.startsWith('data:') || f.photo.startsWith('/') ? <div class="row between"><img class="thumb" src={f.photo} alt="" /><button type="button" class="btn line small" onClick={() => put({ photo: '' })}>Take the photo away</button></div>
        : <>{text('photo', 'Photo link', { placeholder: 'https://', type: 'url' })}
          {!slot && <label class="btn line file">Or choose a picture<input type="file" accept="image/*" onChange={e => { void picture(e.currentTarget.files?.[0]); e.currentTarget.value = '' }} /></label>}</>}
      {error && <p class="warn" role="alert">{error}</p>}
      <div class="row"><button type="submit" class="btn yellow grow" disabled={busy}>{from ? 'Save him' : 'Add him'}</button><button type="button" class="btn line" onClick={back}>Back</button></div>
      {remove && <button type="button" class="btn line" disabled={busy} onClick={remove}>Take him out of the list</button>}
    </form>
  )
}

/** The whole list: find somebody, change him, take him out, add one. Every change is saved at once and can be undone. */
export function Roster({ list, busy, error, save, close }: { list: Saved; busy: boolean; error: string; save: (l: Saved) => Promise<boolean>; close: () => void }) {
  const [find, setFind] = useState('')
  const [pos, setPos] = useState<Position | ''>('')
  const [at, setAt] = useState<number | 'new' | null>(null)
  const [note, setNote] = useState('')
  const past = useRef<Saved[]>([])
  const { players } = list, word = plain(find), clubs = clubColors(players)
  const found = players.map((p, i) => ({ p, i })).filter(({ p }) => (!word || plain(p.name).includes(word) || plain(p.club).includes(word)) && (!pos || p.position === pos)).sort((a, b) => b.p.value - a.p.value)
  const change = async (next: ListPlayer[], say: string) => {
    if (!await save({ ...list, players: next })) return
    past.current = [...past.current.slice(-19), list]
    setNote(say); setAt(null)
  }
  const twice = (p: ListPlayer, but: number) => players.some((x, i) => i !== but && plain(x.name) === plain(p.name) && plain(x.club) === plain(p.club))
  const put = (p: ListPlayer) => {
    if (twice(p, typeof at === 'number' ? at : -1)) return setNote(`${p.name} of ${p.club} is in the list already.`)
    if (at === 'new') return players.length >= MAX_LIST ? setNote(`A list holds at most ${MAX_LIST} players.`) : void change([...players, p], `${p.name} is in.`)
    void change(players.map((x, i) => i === at ? p : x), `${p.name} is changed.`)
  }
  const remove = (i: number) => {
    const p = players[i]!, left = players.filter(x => x.club === p.club).length - 1
    void change(players.filter((_, x) => x !== i), `${p.name} is out.${left < 5 && left > 0 ? ` ${p.club} has ${plural(left, 'player')} left, too few to start a story with.` : ''}`)
  }
  const undo = async () => { const old = past.current.at(-1); if (old && await save(old)) { past.current.pop(); setNote('Undone.') } }
  const who = typeof at === 'number' ? players[at] : undefined
  return (
    <Sheet title={at === null ? 'Edit the players' : who?.name ?? 'New player'} onClose={at === null ? close : () => setAt(null)} kind="clubs roster">
      {error && <p class="warn" role="alert">{error}</p>}
      {note && <div class="row between" role="status"><p class="grow">{note}</p>{at === null && past.current.length > 0 && <button type="button" class="btn line small" disabled={busy} onClick={undo}>Undo</button>}</div>}
      {at !== null ? <PlayerForm key={at} from={who} clubs={clubs} busy={busy} save={put} back={() => { setAt(null); setNote('') }} {...(typeof at === 'number' && { remove: () => remove(at) })} /> : <>
        <div class="row"><button type="button" class="btn yellow grow" onClick={() => { setAt('new'); setNote('') }}>Add a player</button>
          <button type="button" class="btn line" onClick={() => download('my-players.json', listJson(players))}>Download</button></div>
        <div class="two"><label class="field"><span>Name or team</span><input value={find} onInput={e => setFind(e.currentTarget.value)} /></label>
          <label class="field"><span>Position</span><select value={pos} onChange={e => setPos(e.currentTarget.value as Position | '')}><option value="">All</option>{POSITIONS.map(x => <option key={x} value={x}>{POSITION[x]}</option>)}</select></label></div>
        <p class="muted">{plural(found.length, 'player')}{found.length > 60 ? ', the 60 dearest are shown' : ''}</p>
        <ul class="rows">{found.slice(0, 60).map(({ p, i }) => <li key={i}><button type="button" class="prow" aria-label={`Edit ${p.name}`} onClick={() => { setAt(i); setNote('') }}>
          <Shirt colors={p.colors} club={p.club} label={p.position} size={36} />
          <span class="grow"><b>{p.name}</b><span class="muted">{p.club}, {p.age}</span></span><span class="end">{money(p.value)}</span><Icon name="next" size={16} /></button></li>)}</ul>
        {!found.length && <p class="muted">Nobody by that name.</p>}
      </>}
    </Sheet>
  )
}
