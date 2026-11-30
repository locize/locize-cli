import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import getRemoteNamespace from '../src/getRemoteNamespace.js'
import { createFetchSimulator, jsonHandler } from './helpers/fetchSimulator.js'

describe('getRemoteNamespace (fetch-only mock)', () => {
  let origFetch
  beforeEach(() => {
    origFetch = global.fetch
  })
  afterEach(() => {
    global.fetch = origFetch
  })

  it('returns flattened resources for a namespace', async () => {
    const resources = { hello: { world: 'test' }, foo: 'bar' }
    global.fetch = createFetchSimulator([
      jsonHandler('/pid/v1/en/common', resources)
    ])
    const opt = { apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', version: 'v1' }
    const result = await getRemoteNamespace(opt, 'en', 'common')
    expect(result.result).toEqual({ 'hello.world': 'test', foo: 'bar' })
    expect(result.lastModified).toBeUndefined()
  })

  it('throws on error status', async () => {
    global.fetch = createFetchSimulator([
      jsonHandler('/pid/v1/en/common', {}, 500, {}, 'Server Error')
    ])
    const opt = { apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', version: 'v1' }
    await expect(getRemoteNamespace(opt, 'en', 'common')).rejects.toThrow()
  })

  // a raw answer comes nested unless one of its keys forbids it: the marks are on the leaves
  it('keeps the overridden keys of a nested answer with overriddenOnly, and the keys named in alsoKeys', async () => {
    global.fetch = createFetchSimulator([jsonHandler('/pull/pid/v1/en/common', {
      title: { value: 'Title', overrides: 'Title of the parent' },
      nav: {
        home: { value: 'Home', overrides: 'NOT_EXISTING_ON_PARENT' },
        back: { value: 'Back' },
        more: { value: 'More' }
      },
      plain: { value: 'Plain' }
    })])
    const opt = { apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', version: 'v1', unpublished: true, overriddenOnly: true }
    expect((await getRemoteNamespace(opt, 'en', 'common')).result).toEqual({ 'nav.home': 'Home', title: 'Title' })
    expect((await getRemoteNamespace({ ...opt, alsoKeys: new Set(['nav.back']) }, 'en', 'common')).result)
      .toEqual({ 'nav.back': 'Back', 'nav.home': 'Home', title: 'Title' })
    expect((await getRemoteNamespace({ ...opt, raw: true }, 'en', 'common')).result)
      .toEqual({ 'nav.home': { value: 'Home', overrides: 'NOT_EXISTING_ON_PARENT' }, title: { value: 'Title', overrides: 'Title of the parent' } })
  })

  // the /pull route takes the namespace as one path parameter: a legacy 'legacy/ns' raw missed the route (404)
  it('pulls an unpublished namespace with \'/\' in its name as one segment', async () => {
    const fetchSim = createFetchSimulator([jsonHandler(/\/pull\/pid\/v1\/en\/legacy%2Fns$/, { a: 'b' })])
    global.fetch = fetchSim
    const opt = { apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', version: 'v1', unpublished: true }
    expect((await getRemoteNamespace(opt, 'en', 'legacy/ns')).result).toEqual({ a: 'b' })
  })
})
