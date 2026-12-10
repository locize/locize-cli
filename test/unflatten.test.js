import { describe, it, expect } from 'vitest'
import unflatten from '../src/unflatten.js'

describe('unflatten', () => {
  it('unflattens a simple object', () => {
    const flat = { 'a.b': 1, 'a.c': 2 }
    const result = unflatten(flat)
    expect(result).toEqual({ a: { b: 1, c: 2 } })
  })
  it('handles arrays if keys are numeric', () => {
    const flat = { 'arr.0': 'a', 'arr.1': 'b' }
    const result = unflatten(flat)
    expect(result).toEqual({ arr: ['a', 'b'] })
  })
  it('returns empty object for empty input', () => {
    expect(unflatten({})).toEqual({})
  })
  // 2026-11-05: a key with a reserved segment wrote onto Object.prototype
  it('skips keys with a __proto__ segment or a constructor.prototype pair, keeps the rest', () => {
    const res = unflatten({
      'a.__proto__.pollutedOne': 'polluted',
      '__proto__.pollutedTwo': 'polluted',
      'constructor.prototype.pollutedThree': 'polluted',
      'a.constructor.prototype.pollutedFour': 'polluted',
      'a.b': 'kept',
      'Array.prototype.map': 'kept too'
    }, true)
    for (const name of ['pollutedOne', 'pollutedTwo', 'pollutedThree', 'pollutedFour']) expect(({})[name]).toBeUndefined()
    expect(res.a.b).toBe('kept')
    expect(res.Array.prototype.map).toBe('kept too')
    expect(Object.keys(res).sort()).toEqual(['Array', 'a'])
  })
  it('keeps a key it does not split (a space) even when it names __proto__', () => {
    expect(unflatten({ 'Never write obj.__proto__ here': 'v' }, true)['Never write obj.__proto__ here']).toBe('v')
  })

  it('writes inherited names such as constructor or toString as own keys and leaves the built-ins alone', () => {
    const res = unflatten({ 'constructor.unflattenOwnOne': 'a', toString: 'b', 'valueOf.unflattenOwnTwo': 'c', 'a.constructor.unflattenOwnThree': 'd' })
    expect(JSON.stringify(res)).toBe('{"constructor":{"unflattenOwnOne":"a"},"toString":"b","valueOf":{"unflattenOwnTwo":"c"},"a":{"constructor":{"unflattenOwnThree":"d"}}}')
    expect([Object.unflattenOwnOne, Object.prototype.valueOf.unflattenOwnTwo, Object.unflattenOwnThree]).toEqual([undefined, undefined, undefined])
    expect(unflatten({ s: 'x', 's.constructor.unflattenOwnFour.': 'e' })).toEqual({ s: 'x' })
    expect(String['unflattenOwnFour.']).toBeUndefined()
  })

  // 2026-12-10: the check of a sparse array (more than 50 places, under half filled) ran before each key was added, so
  // the gap the last key of an array made was never checked and was written as nulls
  it('a sparse array made by the last key becomes an object, wherever it sits', () => {
    expect(JSON.stringify(unflatten({ 'a.0': 'x', 'a.1000': 'y' }))).toBe('{"a":{"0":"x","1000":"y"}}')
    expect(JSON.stringify(unflatten({ 'a.0': 'x', 'a.50': 'y' }))).toBe('{"a":{"0":"x","50":"y"}}')
    expect(JSON.stringify(unflatten({ 'a.0': 'x', 'a.5': 'y', 'a.99': 'z' }))).toBe('{"a":{"0":"x","5":"y","99":"z"}}')
    expect(JSON.stringify(unflatten({ 'x.a.0': 'x', 'x.a.70': 'y', 'x.b': 'z' }))).toBe('{"x":{"a":{"0":"x","70":"y"},"b":"z"}}')
    expect(JSON.stringify(unflatten({ 'a.0.b.0': 'x', 'a.0.b.80': 'y', 'a.1': 'q' }))).toBe('{"a":[{"b":{"0":"x","80":"y"}},"q"]}')
    // testNatural (the json format): a key kept whole is no array place
    expect(JSON.stringify(unflatten({ 'a.0': 'x', 'a.1000': 'y', 'Hello world.': 'z' }, true))).toBe('{"a":{"0":"x","1000":"y"},"Hello world.":"z"}')
  })

  it('an array of 50 places or fewer, or one at least half filled, stays an array', () => {
    expect(unflatten({ 'a.0': 'x', 'a.49': 'y' }).a).toHaveLength(50)
    const half = unflatten(Object.fromEntries([...Array.from({ length: 29 }, (_, i) => [`a.${i}`, `v${i}`]), ['a.59', 'last']])).a
    expect(Array.isArray(half)).toBe(true)
    expect(half).toHaveLength(60)
  })

  // the end check only adds: sorted as the namespaces are sorted, `a.100` comes before `a.11`, so before the last key
  // `a.9` the array held 50 of 101 places and was marked; it ends 51 of 101 filled and stays an object, as before
  it('an array the check before each key marked stays an object, though it ends at least half filled', () => {
    const keys = [...Array.from({ length: 50 }, (_, i) => `a.${i}`), 'a.100'].sort()
    const a = unflatten(Object.fromEntries(keys.map((k) => [k, k]))).a
    expect(Array.isArray(a)).toBe(false)
    expect(Object.keys(a)).toHaveLength(51)
  })

  it('a key of thousands of segments unflattens', () => {
    const key = Array.from({ length: 3000 }, (_, i) => `s${i}`).join('.')
    let node = unflatten({ [key]: 'v' })
    for (let i = 0; i < 3000; i++) node = node[`s${i}`]
    expect(node).toBe('v')
  })
})
