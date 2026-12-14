import { expect, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createFetchSimulator, jsonHandler } from './helpers/fetchSimulator.js'
import missing from '../src/missing.js'
import * as missingModule from '../src/missing.js'

describe('missing (fetch-only mock)', () => {
  let origFetch
  let origExit
  beforeEach(() => {
    origFetch = global.fetch
    origExit = process.exit
    process.exit = (code) => { throw new Error(`process.exit called with ${code}`) }
  })
  afterEach(() => {
    global.fetch = origFetch
    process.exit = origExit
  })

  it('default export runs without error (minimal happy path)', async () => {
    // Create a temp dir and minimal en/common.json file
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-missing-test-'))
    const enDir = path.join(tempDir, 'en')
    fs.mkdirSync(enDir)
    fs.writeFileSync(path.join(enDir, 'common.json'), JSON.stringify({ a: 1 }))
    global.fetch = createFetchSimulator([
      // getRemoteLanguages
      jsonHandler('/languages/pid', { en: { isReferenceLanguage: true } }),
      // getRemoteNamespace
      jsonHandler('/pid/v1/en/common', { result: { a: 1 } }),
      // request (final call)
      jsonHandler('/missing/pid/v1/en/common', {})
    ])
    const opt = {
      format: 'json',
      apiEndpoint: 'http://api',
      apiKey: 'key',
      projectId: 'pid',
      version: 'v1',
      path: tempDir,
      pathMask: ['{{language}}', '{{namespace}}'].join(path.sep),
      pathMaskInterpolationPrefix: '{{',
      pathMaskInterpolationSuffix: '}}'
    }
    await expect(missing(opt)).resolves.toBeUndefined()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  it('reads the local files of a mask typed with / (as the docs write it), also on Windows', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-missing-test-'))
    fs.mkdirSync(path.join(tempDir, 'locales', 'en'), { recursive: true })
    fs.writeFileSync(path.join(tempDir, 'locales', 'en', 'common.json'), JSON.stringify({ a: 'A', b: 'B' }))
    const sent = []
    global.fetch = createFetchSimulator([
      jsonHandler('/languages/pid', { en: { isReferenceLanguage: true } }),
      {
        match: (url) => url.includes('/missing/pid/v1/en/common'),
        response: async (url, options) => {
          sent.push(JSON.parse(options.body))
          return { status: 200, headers: { get: () => 'application/json' }, json: async () => ({}) }
        }
      },
      jsonHandler('/pid/v1/en/common', { a: 'A' })
    ])
    try {
      await missing({
        format: 'json',
        apiEndpoint: 'http://api',
        apiKey: 'key',
        projectId: 'pid',
        version: 'v1',
        path: tempDir,
        pathMask: 'locales/{{language}}/{{namespace}}',
        pathMaskInterpolationPrefix: '{{',
        pathMaskInterpolationSuffix: '}}'
      })
      expect(sent).toEqual([{ b: 'B' }])
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true })
    }
  })

  // 12.14.1: --auto-translate-review goes to the api as given, on every language
  it('sends autoTranslateReview as given: false, true or nothing', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-missing-test-'))
    fs.mkdirSync(path.join(tempDir, 'en'))
    fs.writeFileSync(path.join(tempDir, 'en', 'common.json'), JSON.stringify({ a: 'A', b: 'B' }))
    const fetchSim = createFetchSimulator([
      jsonHandler('/languages/pid', { en: { isReferenceLanguage: true } }),
      jsonHandler('/missing/pid/v1/en/common', {}),
      jsonHandler('/pid/v1/en/common', { a: 'A' })
    ])
    global.fetch = fetchSim
    vi.spyOn(global, 'setTimeout').mockImplementation((fn) => { fn(); return 0 })
    try {
      const base = {
        format: 'json',
        apiEndpoint: 'http://api',
        apiKey: 'key',
        projectId: 'pid',
        version: 'v1',
        path: tempDir,
        pathMask: ['{{language}}', '{{namespace}}'].join(path.sep),
        pathMaskInterpolationPrefix: '{{',
        pathMaskInterpolationSuffix: '}}'
      }
      await missing({ ...base, autoTranslateReview: false })
      await missing({ ...base, autoTranslateReview: true })
      await missing(base)
      // the full URL, query included, is what fetch was called with
      const sent = fetchSim.mock.calls.filter(([url]) => url.includes('/missing/pid/v1/en/common')).map(([url]) => url)
      expect(sent).toHaveLength(3)
      expect(sent[0]).toContain('autotranslatereview=false')
      expect(sent[1]).toContain('autotranslatereview=true')
      expect(sent[2]).not.toContain('autotranslatereview')
    } finally {
      vi.restoreAllMocks()
      fs.rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('compareNamespace returns keys to add', () => {
    const { compareNamespace } = missingModule
    const local = { a: 1, b: 2 }
    const remote = { a: 1 }
    const diff = compareNamespace(local, remote)
    expect(diff.toAdd).toEqual(['b'])
  })

  it('compareNamespace ignores empty string keys', () => {
    const { compareNamespace } = missingModule
    const local = { a: '', b: 2 }
    const remote = { a: '' }
    const diff = compareNamespace(local, remote)
    expect(diff.toAdd).toEqual(['b'])
  })

  // the project's side is read as own properties only (2026-12-03, as test/sync.builtinKeys.test.js)
  it('compareNamespace returns a key named like a built-in property the project lacks', () => {
    const { compareNamespace } = missingModule
    const names = ['toString', 'constructor', 'valueOf', 'hasOwnProperty']
    const local = Object.fromEntries(['title', ...names].map((n) => [n, n]))
    expect(compareNamespace(local, { title: 'title', toString: '' }).toAdd).toEqual(names)
  })
})
