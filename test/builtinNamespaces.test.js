import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createFetchSimulator, jsonHandler } from './helpers/fetchSimulator.js'
import download from '../src/download.js'
import sync from '../src/sync.js'

// a namespace named like a built-in property (constructor, toString, valueOf) is a namespace like any other. The
// namespaces were looked up by name in plain objects, which hand out the built-in where the name is not there: the
// stats of the project listed a namespace constructor it does not have (--namespace constructor asked for it), and a
// map of the downloads by namespace gave Object, on which `push` crashed sync and download with --format xcstrings
// (2026-12-03)
const names = ['constructor', 'toString', 'valueOf']

const options = (dir, more) => ({
  apiEndpoint: 'http://api',
  apiKey: 'key',
  projectId: 'pid',
  version: 'v1',
  path: dir,
  pathMask: `{{language}}${path.sep}{{namespace}}`,
  pathMaskInterpolationPrefix: '{{',
  pathMaskInterpolationSuffix: '}}',
  ...more
})

// every file under dir, as a path with '/'
const filesIn = (dir) => fs.readdirSync(dir, { recursive: true })
  .filter((f) => fs.statSync(path.join(dir, f)).isFile())
  .map((f) => f.split(path.sep).join('/'))
  .sort()

// the paths the CLI asked the api for, the languages file apart
const requestedPaths = (sim) => sim.mock.calls
  .map(([url]) => url.replace('http://api', '').split('?')[0])
  .filter((url) => !url.startsWith('/languages/'))

// the texts of a namespace: { title: '<language> <namespace>' }, published (cdn) or unpublished (/pull)
const texts = (languages, namespaces, prefix = '') => languages.flatMap((l) => namespaces.map((n) =>
  jsonHandler(new RegExp(`//api${prefix}/pid/v1/${l}/${n}$`), { title: `${l} ${n}` })))

describe.each([['download', download], ['sync', sync]])('%s with a namespace named like a built-in property', (command, run) => {
  let dir, origFetch
  beforeEach(() => {
    origFetch = global.fetch
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-builtin-namespaces-test-'))
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => {
    global.fetch = origFetch
    vi.restoreAllMocks()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  describe('--format xcstrings', () => {
    const listing = (version) => names.flatMap((n) => ['en', 'de'].map((l) => ({ key: `pid/${version}/${l}/${n}`, size: 10 })))

    it('writes a catalog for it, as for any other namespace', async () => {
      global.fetch = createFetchSimulator([
        jsonHandler('/languages/', { en: { isReferenceLanguage: true }, de: {} }),
        jsonHandler('/download/', listing('v1')),
        ...texts(['en', 'de'], names)
      ])
      await run(options(dir, { format: 'xcstrings' }))
      expect(filesIn(dir)).toEqual(names.map((n) => `${n}.xcstrings`).sort())
      names.forEach((n) => {
        const catalog = JSON.parse(fs.readFileSync(path.join(dir, `${n}.xcstrings`), 'utf8'))
        expect(catalog.strings.title.localizations.en.stringUnit.value).toBe(`en ${n}`)
        expect(catalog.strings.title.localizations.de.stringUnit.value).toBe(`de ${n}`)
      })
    })

    it('writes the catalogs of the unpublished texts too', async () => {
      global.fetch = createFetchSimulator([
        jsonHandler('/languages/', { en: { isReferenceLanguage: true } }),
        jsonHandler('/stats/project/', { v1: { en: Object.fromEntries(names.map((n) => [n, { segmentsTranslated: 1 }])) } }),
        ...texts(['en'], names, '/pull')
      ])
      await run(options(dir, { format: 'xcstrings', unpublished: true }))
      expect(filesIn(dir)).toEqual(names.map((n) => `${n}.xcstrings`).sort())
    })
  })

  describe('--namespace with a list (or one name) on the unpublished texts', () => {
    const stats = { v1: { en: { common: { segmentsTranslated: 1 }, valueOf: { segmentsTranslated: 1 } } } }
    const serve = (projectStats = stats) => {
      const sim = createFetchSimulator([
        jsonHandler('/languages/', { en: { isReferenceLanguage: true } }),
        jsonHandler('/stats/project/', projectStats),
        ...texts(['en'], ['common', ...names], '/pull')
      ])
      global.fetch = sim
      return sim
    }

    it('asks for the namespaces the project has, not for a built-in of that name', async () => {
      const sim = serve()
      await run(options(dir, { unpublished: true, namespace: 'constructor,common,valueOf,toString' }))
      expect(requestedPaths(sim).sort()).toEqual(['/pull/pid/v1/en/common', '/pull/pid/v1/en/valueOf', '/stats/project/pid'])
      expect(filesIn(dir)).toEqual(['en/common.json', 'en/valueOf.json'])
    })

    it('asks for nothing when the one namespace it names is not the project\'s', async () => {
      const sim = serve()
      await run(options(dir, { unpublished: true, namespace: 'constructor' }))
      expect(requestedPaths(sim)).toEqual(['/stats/project/pid'])
      expect(filesIn(dir)).toEqual([])
    })

    it('still downloads a namespace of that name the project has', async () => {
      const sim = serve({ v1: { en: { common: { segmentsTranslated: 1 }, constructor: { segmentsTranslated: 1 }, toString: { segmentsTranslated: 0 } } } })
      // --skip-empty leaves out a namespace without translated segments, whatever its name
      await run(options(dir, { unpublished: true, skipEmpty: true, namespace: 'constructor,common,toString' }))
      expect(requestedPaths(sim).sort()).toEqual(['/pull/pid/v1/en/common', '/pull/pid/v1/en/constructor', '/stats/project/pid'])
      expect(JSON.parse(fs.readFileSync(path.join(dir, 'en', 'constructor.json'), 'utf8'))).toEqual({ title: 'en constructor' })
      expect(filesIn(dir)).toEqual(['en/common.json', 'en/constructor.json'])
    })

    it('downloads the one namespace it names when the project has it', async () => {
      const sim = serve({ v1: { en: { constructor: { segmentsTranslated: 1 } } } })
      await run(options(dir, { unpublished: true, namespace: 'constructor' }))
      expect(requestedPaths(sim)).toEqual(['/stats/project/pid', '/pull/pid/v1/en/constructor'])
      expect(filesIn(dir)).toEqual(['en/constructor.json'])
    })
  })
})

describe('download with a namespace or version named like a built-in property', () => {
  let dir, origFetch
  beforeEach(() => {
    origFetch = global.fetch
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-builtin-namespaces-test-'))
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => {
    global.fetch = origFetch
    vi.restoreAllMocks()
    delete Object.common
    fs.rmSync(dir, { recursive: true, force: true })
  })

  // --skip-empty false: a language lacking a namespace another language has gets it empty, a namespace named
  // constructor included (it was taken as the language's own, as Object, and left out)
  it('gives a language the empty file of a namespace only another language has', async () => {
    global.fetch = createFetchSimulator([
      jsonHandler('/languages/', { en: { isReferenceLanguage: true }, de: {} }),
      jsonHandler('/download/', [
        ...names.map((n) => ({ key: `pid/v1/en/${n}`, size: 10 })),
        { key: 'pid/v1/en/common', size: 10 },
        { key: 'pid/v1/de/common', size: 10 }
      ]),
      ...texts(['en'], names),
      ...texts(['en', 'de'], ['common']),
      // what the api answers for a namespace a language does not have
      ...names.map((n) => jsonHandler(new RegExp(`//api/pid/v1/de/${n}$`), {}))
    ])
    await download(options(dir, { skipEmpty: false }))
    expect(filesIn(dir)).toEqual(['common', ...names].flatMap((n) => [`de/${n}.json`, `en/${n}.json`]).sort())
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'de', 'constructor.json'), 'utf8'))).toEqual({})
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'en', 'constructor.json'), 'utf8'))).toEqual({ title: 'en constructor' })
  })

  it('writes a catalog for a version named constructor without writing onto Object', async () => {
    global.fetch = createFetchSimulator([
      jsonHandler('/languages/', { en: { isReferenceLanguage: true } }),
      jsonHandler('/download/', [{ key: 'pid/constructor/en/common', size: 10 }]),
      jsonHandler(/\/\/api\/pid\/constructor\/en\/common$/, { title: 'Title' })
    ])
    await download(options(dir, { format: 'xcstrings', version: 'constructor' }))
    expect(filesIn(dir)).toEqual(['common.xcstrings'])
    expect(Object.common).toBeUndefined()
  })
})
