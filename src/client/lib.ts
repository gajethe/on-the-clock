import { useEffect, useRef, useState } from 'preact/hooks'
import { SLOT_NAME, type Slot } from '../shared/types'

export function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem('otc.' + key)
    return v == null ? fallback : (JSON.parse(v) as T)
  } catch { return fallback }
}
export function write(key: string, value: unknown) {
  try { localStorage.setItem('otc.' + key, JSON.stringify(value)) } catch { /* storage full or blocked */ }
}
export const loadName = () => { const n = read<unknown>('name', ''); return typeof n === 'string' ? n.slice(0, 16) : '' }
export const saveName = (n: string) => write('name', n)
export function token(): string {
  let t = read<string>('token', '')
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(t)) {
    const b = crypto.getRandomValues(new Uint8Array(24))
    t = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
    write('token', t)
  }
  return t
}
const joined = () => { const j = read<unknown>('joined', []); return Array.isArray(j) ? (j as string[]) : [] }
export const hasJoined = (code: string) => joined().includes(code)
export const setJoined = (code: string, on: boolean) => {
  const rest = joined().filter(c => c !== code)
  write('joined', on ? [...rest, code].slice(-20) : rest)
}

/** The groups of friends this browser knows. `mine` = made here, so it may change them. */
export interface Known { code: string; name: string; mine?: true }
export const myGroups = (): Known[] => { const g = read<unknown>('groups', []); return Array.isArray(g) ? (g as Known[]).filter(x => typeof x?.code === 'string' && typeof x.name === 'string') : [] }
export const knowGroup = (g: Known) => write('groups', [{ ...myGroups().find(x => x.code === g.code), ...g }, ...myGroups().filter(x => x.code !== g.code)].slice(0, 12))
export const forgetGroup = (code: string) => write('groups', myGroups().filter(x => x.code !== code))

export function go(path: string) {
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}
export function usePath() {
  const [path, set] = useState(location.pathname)
  useEffect(() => {
    const on = () => set(location.pathname)
    addEventListener('popstate', on)
    return () => removeEventListener('popstate', on)
  }, [])
  return path
}
/** Draws again every `ms` while something on screen moves with the clock. 0 = not needed. */
export function useTicker(ms: number) {
  const [, set] = useState(0)
  useEffect(() => {
    if (!ms) return
    const i = setInterval(() => set(n => n + 1), ms)
    return () => clearInterval(i)
  }, [ms])
}
export function useWide(query = '(min-width: 1000px)') {
  const [on, set] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query), f = () => set(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [query])
  return on
}

export const money = (n: number) => (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-US') + 'm'
/** Null = a budget that is nobody else's business. */
export const cash = (n: number | null) => n === null ? 'Hidden' : money(n)
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
export const slotWord = (p: Slot) => SLOT_NAME[p].toLowerCase()
export const aSlot = (p: Slot) => (/^[aeiou]/.test(slotWord(p)) ? 'an ' : 'a ') + slotWord(p)
export const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return s < 60 ? `${s}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** Counts from the last number to the new one. */
export function useCount(to: number, ms = 900): number {
  const [v, set] = useState(to)
  const from = useRef(to)
  useEffect(() => {
    const a = from.current
    if (a === to || reducedMotion()) { from.current = to; set(to); return }
    let raf = 0
    const t0 = performance.now()
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms), x = Math.round(a + (to - a) * (1 - (1 - k) ** 3))
      from.current = x; set(x)
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [to])
  return v
}

export function download(name: string, data: string | Uint8Array | Blob) {
  const url = URL.createObjectURL(new Blob([data as BlobPart]))
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
/** A small WebP copy of a picture. */
export async function shrink(source: Blob): Promise<string | null> {
  try {
    const img = await createImageBitmap(source)
    const k = Math.min(1, 240 / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    for (const q of [.82, .6, .4]) {
      const url = c.toDataURL('image/webp', q)
      if (url.length <= 100_000) return url
    }
  } catch { /* not a picture */ }
  return null
}
