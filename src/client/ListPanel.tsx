import { useEffect, useState } from 'preact/hooks'
import { clubsOf, plain } from '../shared/clubs'
import { listProblems } from '../shared/draw'
import { mergeLists, parseList, templateCsv, templateJson, templateXlsx } from '../shared/importer'
import { STARTER, STARTER_INFOS } from '../shared/starter'
import { MAX_LIST, POSITIONS, type ClubInfo, type ListPlayer, type RoomView } from '../shared/types'
import { Roster } from './Editor'
import { download, plural, shrink } from './lib'
import { fetchList, sendList } from './net'
import { loadList, saveList, type Saved } from './store'

type Parsed = ReturnType<typeof parseList>

const joinFacts = (old: ClubInfo[], add: ClubInfo[]) => [...new Map([...old, ...add].map(c => [plain(c.club), c])).values()].slice(0, 60)

export function ListPanel({ room, isOwner }: { room: RoomView; isOwner: boolean }) {
  const [open, setOpen] = useState(false)
  const [files, setFiles] = useState<Parsed[] | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [here, setHere] = useState<Saved | null>(null)
  const [edit, setEdit] = useState<Saved | null>(null)
  const [last, setLast] = useState<Saved | null>(null)
  const managers = Math.max(2, room.seats.filter(x => !(room.settings.host === 'owner' && x.id === room.owner)).length)
  const reset = () => { setOpen(false); setFiles(null); setText(''); setError('') }
  useEffect(() => { if (isOwner) { void loadList(room.code).then(setHere); void loadList('last').then(setLast) } }, [isOwner, room.list.name, room.list.count])

  // The list in the room, if this browser knows what is in it.
  const builtIn = room.list.count === STARTER.length && !room.list.photos && here?.name !== room.list.name
  const current: Saved | null = here && here.name === room.list.name && here.players.length === room.list.count ? here : builtIn ? { name: 'My players', players: STARTER, clubs: STARTER_INFOS } : null
  const offer = builtIn && last

  const parse = (name: string, bytes: Uint8Array): Parsed | string => {
    try {
      const p = parseList(name, bytes)
      if (p.players.length) return p
      return p.problems[0] ? `No players found in ${name}. Row ${p.problems[0].row}: ${p.problems[0].text}` : `No players found in ${name}. The first row must name the columns.`
    } catch { return `${name} could not be read. Use .xlsx, .csv or .json.` }
  }
  const show = (all: (Parsed | string)[]) => {
    const good = all.filter(x => typeof x !== 'string'), bad = all.filter(x => typeof x === 'string')
    setError(bad.join(' '))
    if (good.length) setFiles(good)
  }
  const pick = async (list: File[]) => {
    if (!list.length) return
    setError('')
    if (list.reduce((n, f) => n + f.size, 0) > 20e6) return setError('These files are too large. The limit is 20 MB.')
    show(await Promise.all(list.map(async f => parse(f.name, new Uint8Array(await f.arrayBuffer())))))
  }
  const paste = () => {
    const t = text.trim()
    setError('')
    show([parse(/^(```(json)?\s*)?[[{]/i.test(t) ? 'pasted.json' : 'pasted.csv', new TextEncoder().encode(t))])
  }
  /** What is really in the room: this browser may have an older copy, or none. */
  const load = async (): Promise<Saved | null> => {
    setBusy('Loading'); setError('')
    const list = await fetchList(room.code, here?.players ?? [])
    setBusy('')
    const now = list ? builtIn ? { ...list, name: 'My players' } : list : current
    if (now && !builtIn) setHere(now)
    if (!now) setError('The list could not be loaded. Try again.')
    return now
  }
  const upload = async (list: Saved): Promise<boolean> => {
    if (new Blob([JSON.stringify(list.players)]).size > 5.9e6) { setBusy(''); setError('This list is too large with its photos. Use fewer or smaller photos.'); return false }
    setBusy('Sending'); setError('')
    const e = await sendList(room.code, list)
    if (e) setError(e)
    else { await saveList(room.code, list); setHere(list); setLast(list); reset() }
    setBusy('')
    return !e
  }
  const change = async (l: Saved) => { const ok = await upload(l); if (ok) setEdit(l); return ok }
  const use = async (add: boolean) => {
    if (!files) return
    setBusy('Preparing photos'); setError('')
    let players: ListPlayer[] = add ? current!.players : [], clubs = add ? current!.clubs : []
    for (const f of files) {
      const small = await shrinkAll(f)
      players = players.length ? mergeLists(players, small).players : small
      clubs = joinFacts(clubs, f.clubs)
    }
    await upload({ name: (files[0]!.name + (files.length > 1 ? ` and ${files.length - 1} more` : '')).slice(0, 40), players, clubs })
  }
  const starter = async () => {
    setBusy('Sending'); setError('')
    const e = await sendList(room.code, { starter: true })
    setBusy('')
    if (e) setError(e); else reset()
  }

  return (
    <section class="block list" aria-label="Player list">
      <div class="row between">
        <div class="grow"><h2>Player list</h2><p class="muted">{room.list.name}{room.list.name.includes('players') ? '' : `, ${plural(room.list.count, 'player')}`}{room.list.photos ? `, ${plural(room.list.photos, 'photo')}` : ''}</p></div>
        {isOwner && !open && <button type="button" class="btn line small" disabled={!!busy} onClick={() => { setOpen(true); if (!current) void load() }}>Change</button>}
      </div>
      {isOwner && !open && <button type="button" class="btn line" disabled={!!busy} onClick={() => void load().then(setEdit)}>{busy || 'Edit, add or remove players'}</button>}
      {edit && <Roster list={edit} busy={!!busy} error={error} save={change} close={() => { setEdit(null); setError('') }} />}
      {room.listProblems.length > 0 && <Problems title={`Not enough for ${managers} managers`} list={room.listProblems} />}
      {!isOwner && <p class="muted">Only the room owner can change the list.</p>}
      {isOwner && offer && !files && <button type="button" class="btn line" disabled={!!busy} onClick={() => void upload(offer)}>Use my last list: {offer.name}, {plural(offer.players.length, 'player')}</button>}
      {isOwner && open && !files && <>
        <label class="btn solid file">Choose files (.xlsx, .csv, .json)
          <input type="file" multiple accept=".xlsx,.csv,.json,.tsv,.txt" onChange={e => { void pick([...e.currentTarget.files ?? []]); e.currentTarget.value = '' }} /></label>
        <label class="field"><span>Or paste CSV or JSON, straight from an AI chat</span>
          <textarea rows={4} value={text} spellcheck={false} placeholder="name,position,team,worth_m,age" onInput={e => setText(e.currentTarget.value)} /></label>
        <button type="button" class="btn line" disabled={!text.trim()} onClick={paste}>Check the pasted list</button>
        <div class="row templates"><span class="muted">Templates</span>
          <button type="button" class="link" onClick={() => download('players.xlsx', templateXlsx())}>Excel</button>
          <button type="button" class="link" onClick={() => download('players.csv', templateCsv())}>CSV</button>
          <button type="button" class="link" onClick={() => download('players.json', templateJson())}>JSON</button>
        </div>
        <div class="row"><button type="button" class="btn line grow" disabled={!!busy} onClick={starter}>Back to the built-in list</button><button type="button" class="btn line" onClick={reset}>Cancel</button></div>
      </>}
      {files && <Preview files={files} room={room} managers={managers} base={current} />}
      {files && <>
        <div class="row">
          <button type="button" class="btn solid grow" disabled={!!busy || !current} onClick={() => use(true)}>{busy || 'Add to this list'}</button>
          <button type="button" class="btn line grow" disabled={!!busy} onClick={() => use(false)}>Replace the list</button>
          <button type="button" class="btn line" onClick={() => { setFiles(null); setError('') }}>Back</button>
        </div>
      </>}
      {error && <p class="warn" role="alert">{error}</p>}
    </section>
  )
}

function Problems({ title, list }: { title: string; list: string[] }) {
  return <div class="problems"><b>{title}</b><ul>{list.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
}

function Preview({ files, room, managers, base }: { files: Parsed[]; room: RoomView; managers: number; base: Saved | null }) {
  let added = files[0]!.players, facts = files[0]!.clubs
  for (const f of files.slice(1)) { added = mergeLists(added, f.players).players; facts = joinFacts(facts, f.clubs) }
  const merged = base && mergeLists(base.players, added)
  const groups = [...POSITIONS].map(k => [k, added.filter(x => x.position === k).length] as const).filter(([, n]) => n)
  const startable = (players: ListPlayer[]) => clubsOf(players, room.settings, facts).map(c => c.name)
  const problems = files.flatMap(f => f.problems.map(p => `${files.length > 1 ? f.name + ', row' : 'Row'} ${p.row}: ${p.text}`))
  const alone = startable(added), missing = listProblems(added, managers)
  return (
    <div class="preview">
      <h3>{plural(added.length, 'player')} found in {files.map(f => f.name).join(', ')}</h3>
      {merged && <p>Adding them: {merged.added} new, {merged.updated} updated, {merged.removed > 0 && `${merged.removed} no longer at their team and taken out, `}{merged.players.length} in all{merged.players.length >= MAX_LIST ? ` (a list holds ${MAX_LIST})` : ''}.</p>}
      <dl class="counts">{groups.map(([k, n]) => <div key={k}><dt>{k}</dt><dd>{n}</dd></div>)}</dl>
      <p><b>Teams you can start with</b><br />{(merged ? startable(merged.players) : alone).join(', ') || 'None yet. A team needs 5 players.'}</p>
      {merged && <p class="muted">On its own this file gives {alone.length ? alone.join(', ') : 'no team'}.</p>}
      {files.flatMap(f => f.notes).map(n => <p key={n}>{n}</p>)}
      {missing.length > 0 && <Problems title={`On its own, not enough for ${managers} managers`} list={missing} />}
      {problems.length > 0 && <Problems title={plural(problems.length, 'row left out')} list={problems.slice(0, 40)} />}
    </div>
  )
}

/** Embedded pictures and data URIs become small WebP images; web addresses stay as they are. */
async function shrinkAll(p: Parsed): Promise<ListPlayer[]> {
  const out: ListPlayer[] = []
  for (let i = 0; i < p.players.length; i++) {
    const player = { ...p.players[i]! }
    const embedded = p.photos.get(i)
    let source: Blob | null = embedded ? new Blob([embedded.bytes as BlobPart], { type: embedded.mime }) : null
    if (!source && player.photo?.startsWith('data:')) source = fromDataUri(player.photo)
    if (source) {
      const small = await shrink(source)
      if (small) player.photo = small; else delete player.photo
    }
    out.push(player)
  }
  return out
}
function fromDataUri(uri: string): Blob | null {
  const m = /^data:(image\/[\w.+-]+);base64,(.*)$/s.exec(uri)
  if (!m) return null
  try { return new Blob([Uint8Array.from(atob(m[2]!), c => c.charCodeAt(0))], { type: m[1]! }) } catch { return null }
}
