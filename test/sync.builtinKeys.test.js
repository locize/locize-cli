import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createFetchSimulator, jsonHandler } from './helpers/fetchSimulator.js'
import sync, { compareNamespace } from '../src/sync.js'

// a key named like a built-in property (toString, constructor) was read from the other side's prototype when that side
// lacked it: a plain sync never added such a key and never removed one that exists only in the project (2026-12-03;
// save-missing: test/missing.test.js)
const builtinNames = ['toString', 'constructor', 'valueOf', 'hasOwnProperty']
const object = (names, value) => Object.fromEntries(names.map((n) => [n, value(n)]))

describe('compareNamespace with keys named like built-in properties', () => {
  it('adds a local key the project lacks and removes a key only the project has', () => {
    const local = { title: 'Title', ...object(builtinNames, (n) => `local ${n}`) }
    const remote = { title: 'Title', ...object(['__defineGetter__', 'isPrototypeOf'], (n) => `remote ${n}`) }
    expect(compareNamespace(local, remote)).toEqual({
      toAdd: builtinNames,
      toAddLocally: [],
      toUpdate: [],
      toUpdateLocally: [],
      toRemove: ['__defineGetter__', 'isPrototypeOf'],
      toRemoveLocally: []
    })
  })

  it('downloads them instead when the project changed last', () => {
    const local = { title: 'Title', toString: 'local' }
    const remote = { title: 'Title', constructor: 'remote' }
    expect(compareNamespace(local, remote, new Date(1000), new Date(2000))).toEqual({
      toAdd: [],
      toAddLocally: ['constructor'],
      toUpdate: [],
      toUpdateLocally: [],
      toRemove: [],
      toRemoveLocally: ['toString']
    })
  })

  it('adds an empty local value the project lacks, as for any other key', () => {
    expect(compareNamespace({ toString: '', other: '' }, {}).toAdd).toEqual(['toString', 'other'])
  })

  it('still updates a key named like a built-in that both sides have, either way', () => {
    const local = { toString: 'new', constructor: { value: 'new' } }
    const remote = { toString: 'old', constructor: 'old' }
    expect(compareNamespace(local, remote)).toEqual({
      toAdd: [],
      toAddLocally: [],
      toUpdate: ['toString', 'constructor'],
      toUpdateLocally: [],
      toRemove: [],
      toRemoveLocally: []
    })
    expect(compareNamespace(local, remote, new Date(1000), new Date(2000)).toUpdateLocally).toEqual(['toString', 'constructor'])
  })
})

describe('sync with keys named like built-in properties', () => {
  let dir, origFetch
  beforeEach(() => {
    origFetch = global.fetch
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-builtin-keys-test-'))
    vi.spyOn(global, 'setTimeout').mockImplementation((fn) => { fn(); return 0 })
  })
  afterEach(() => {
    global.fetch = origFetch
    vi.restoreAllMocks()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  // a local key the project lacks (added) and a key only the project has (gone): the posts of a plain sync
  const postsOfSync = async (added, gone) => {
    const posts = []
    global.fetch = createFetchSimulator([
      jsonHandler('/languages/', { en: { isReferenceLanguage: true } }),
      jsonHandler('/download/', [{ key: 'pid/v1/en/common', url: 'http://api/pid/v1/en/common', size: 10 }]),
      {
        match: (url, options) => String(options.method).toLowerCase() === 'post',
        response: async (url, options) => {
          posts.push([url.replace('http://api', ''), JSON.parse(options.body)])
          return { status: 200, headers: { get: () => 'application/json' }, json: async () => ({}) }
        }
      },
      jsonHandler(/\/\/api\/pid\/v1\/en\/common$/, { title: 'Title', [gone]: 'Gone' })
    ])
    fs.rmSync(path.join(dir, 'en'), { recursive: true, force: true })
    fs.mkdirSync(path.join(dir, 'en'))
    fs.writeFileSync(path.join(dir, 'en', 'common.json'), JSON.stringify({ title: 'Title', [added]: 'Added' }))
    await sync({
      apiEndpoint: 'http://api',
      apiKey: 'key',
      projectId: 'pid',
      version: 'v1',
      path: dir,
      format: 'json',
      pathMask: `{{language}}${path.sep}{{namespace}}`,
      pathMaskInterpolationPrefix: '{{',
      pathMaskInterpolationSuffix: '}}'
    })
    return JSON.stringify(posts)
  }

  it('adds the key toString and removes the key constructor as it does any other key', async () => {
    const ordinary = await postsOfSync('added', 'gone')
    expect(ordinary).toContain('"added":"Added"')
    expect(ordinary).toContain('"gone":null')
    expect(await postsOfSync('toString', 'constructor')).toEqual(ordinary.replaceAll('"added"', '"toString"').replaceAll('"gone"', '"constructor"'))
  })
})
