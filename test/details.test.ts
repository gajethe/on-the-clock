import { expect, test } from 'vitest'
import { detailOf } from '../src/client/stats'
import { STARTER } from '../src/shared/starter'

test('every player of the list has bars and key numbers from 0 to 99', () => {
  for (const p of STARTER) {
    const d = detailOf(p)
    expect(d, p.name).toBeDefined()
    expect(d!.bars).toHaveLength(6)
    expect(d!.keys).toHaveLength(12)
    for (const v of [...d!.bars, ...d!.keys.flatMap(k => k ? [k[1]] : [])]) { expect(v, p.name).toBeGreaterThanOrEqual(0); expect(v, p.name).toBeLessThanOrEqual(99) }
    for (const k of d!.keys) if (k) expect(Number.isFinite(k[0]), p.name).toBe(true)
  }
})
test('a player the list does not know has no bars', () => { expect(detailOf({ name: 'Somebody Else' })).toBeUndefined(); expect(detailOf({})).toBeUndefined() })
