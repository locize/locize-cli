import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import { createFetchSimulator, jsonHandler } from './helpers/fetchSimulator.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

describe('get (fetch-only mock)', () => {
  let get, tempDir, origFetch, fetchSim

  beforeAll(async () => {
    const mod = await import('../src/get.js')
    get = mod.default
  })

  beforeEach(() => {
    origFetch = global.fetch
    fetchSim = createFetchSimulator([
      jsonHandler('/pid/v1/en/common', { hello: 'world' }, 200),
      jsonHandler('/pid/v1/en/common', { foo: 'bar' }, 200)
    ])
    global.fetch = fetchSim
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-get-test-'))
  })

  afterEach(() => {
    global.fetch = origFetch
    vi.restoreAllMocks()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  it('fetches and logs a key (happy path)', async () => {
    const opt = {
      apiEndpoint: 'http://api',
      projectId: 'pid',
      version: 'v1',
      language: 'en',
      namespace: 'common',
      key: 'hello',
    }
    // Suppress console.log output
    const logSpy = { mockImplementation: () => {} }
    await expect(get(opt)).resolves.toBeUndefined()
    const expectedUrl = 'http://api/pid/v1/en/common'
    const expectedUserAgent = `${pkg.name}/v${pkg.version} (node/${process.version}; ${process.platform} ${process.arch})`
    const placeholderUserAgent = `__packageName__/__v_packageVersion__ (node/${process.version}; ${process.platform} ${process.arch})`
    const call = fetchSim.mock.calls[0]
    expect(call[0]).toBe(expectedUrl)
    expect(call[1]).toMatchObject({ method: 'get' })
    const headers = call[1].headers
    expect([
      expectedUserAgent,
      placeholderUserAgent
    ]).toContain(headers['User-Agent'])
    expect([
      expectedUserAgent,
      placeholderUserAgent
    ]).toContain(headers['X-User-Agent'])
    logSpy.mockRestore && logSpy.mockRestore()
  })

  it('throws if key not found', async () => {
    const opt = {
      apiEndpoint: 'http://api',
      projectId: 'pid',
      version: 'v1',
      language: 'en',
      namespace: 'common',
      key: 'hello',
    }
    // Use a new fetch simulator for the error case
    const errorFetchSim = createFetchSimulator([
      jsonHandler('/pid/v1/en/common', { foo: 'bar' }, 200)
    ])
    global.fetch = errorFetchSim
    await expect(get(opt)).rejects.toThrow('hello not found')
    global.fetch = fetchSim
  })

  // every object has a toString, a constructor and a valueOf: they are keys of the namespace only when it has them
  describe('keys named like built-in properties', () => {
    const opt = (more) => ({ apiEndpoint: 'http://api', projectId: 'pid', version: 'v1', language: 'en', namespace: 'common', ...more })
    const serve = (content) => { global.fetch = createFetchSimulator([jsonHandler('/pid/v1/en/common', content, 200)]) }
    const spies = () => ({
      log: vi.spyOn(console, 'log').mockImplementation(() => {}),
      table: vi.spyOn(console, 'table').mockImplementation(() => {}),
      error: vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    it.each(['toString', 'constructor', 'valueOf', 'hasOwnProperty'])('does not find %s in a namespace without it', async (key) => {
      const { log } = spies()
      serve({ hello: 'world' })
      await expect(get(opt({ key }))).rejects.toThrow(`${key} not found in v1/en/common`)
      expect(log).not.toHaveBeenCalled()
    })

    it('does not find them either when the namespace does not exist', async () => {
      spies()
      global.fetch = createFetchSimulator([jsonHandler('/pid/v1/en/common', {}, 404)])
      await expect(get(opt({ key: 'toString', cdnType: 'standard' }))).rejects.toThrow('toString not found in v1/en/common')
    })

    it('prints them when the namespace has them, also nested', async () => {
      const { log } = spies()
      serve({ toString: 'own toString', nested: { constructor: 'nested constructor' } })
      await get(opt({ key: 'toString' }))
      await get(opt({ key: 'nested.constructor' }))
      expect(log.mock.calls).toEqual([['own toString'], ['nested constructor']])
    })

    it('leaves them out of a list of keys, and does not find a list of them alone', async () => {
      const { table } = spies()
      serve({ hello: 'world', valueOf: 'own valueOf' })
      await get(opt({ key: 'hello,toString,valueOf' }))
      expect(table).toHaveBeenCalledTimes(1)
      expect(table.mock.calls[0][0]).toEqual({ hello: 'world', toString: undefined, valueOf: 'own valueOf' })
      await expect(get(opt({ key: 'toString,constructor' }))).rejects.toThrow('toString, constructor not found in v1/en/common')
    })
  })
})
