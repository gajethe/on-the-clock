// The last uploaded list stays in this browser, so that more players can be added to it later.
import type { ClubInfo, ListPlayer } from '../shared/types'

export interface Saved { name: string; players: ListPlayer[]; clubs: ClubInfo[] }

function run<T>(mode: IDBTransactionMode, job: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return new Promise(done => {
    try {
      const open = indexedDB.open('otc', 1)
      open.onupgradeneeded = () => { open.result.createObjectStore('lists') }
      open.onerror = () => done(null)
      open.onsuccess = () => {
        const db = open.result, t = db.transaction('lists', mode), r = job(t.objectStore('lists'))
        t.oncomplete = () => { db.close(); done(r.result) }
        t.onabort = () => { db.close(); done(null) }
      }
    } catch { done(null) }   // storage blocked: the list is simply not remembered
  })
}
export async function loadList(key: string): Promise<Saved | null> {
  const x = await run<Saved | undefined>('readonly', s => s.get(key) as IDBRequest<Saved | undefined>)
  return x && Array.isArray(x.players) ? x : null
}
/** Kept for this room and as "my last list". Only one room's copy is kept: photos are large. */
export async function saveList(code: string, list: Saved): Promise<void> {
  await run('readwrite', s => { s.clear(); s.put(list, code); return s.put(list, 'last') })
}
