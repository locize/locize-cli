// sync.test.js
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import colors from 'colors'
import { createFetchSimulator, jsonHandler } from './helpers/fetchSimulator.js'

describe('sync (fetch-only mock, temp dir)', () => {
  let sync
  let tempDir
  let origFetch
  let fetchSim

  beforeEach(async () => {
    origFetch = global.fetch

    fetchSim = createFetchSimulator([
      jsonHandler('/languages/', { en: { isReferenceLanguage: true } }, 200),
      jsonHandler('/download/', [
        { key: 'pid/v1/en/common', size: 10, isPrivate: false }
      ], 200),
      jsonHandler('/pid/v1/en/common', { hello: 'world' }, 200)
    ])

    global.fetch = fetchSim
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-sync-test-'))

    const mod = await import('../src/sync.js')
    sync = mod.default
  })

  afterEach(() => {
    if (origFetch) global.fetch = origFetch
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true })
    }
    vi.restoreAllMocks()
  })

  // 12.14.0: --proposal and --source-language-only are the names --help shows; the old ones still work
  it('names --proposal and --source-language-only in its hints, as --help does', async () => {
    const lines = []
    vi.spyOn(console, 'log').mockImplementation((...a) => lines.push(colors.strip(a.join(' '))))
    const base = { apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', version: 'v1', path: tempDir, format: 'json', dry: true }
    await sync({ ...base, review: true, needsReview: true, referenceLanguageOnly: true })
    await sync({ ...base, autoTranslate: true, referenceLanguageOnly: false })
    expect(lines).toContain('The "--proposal" option (old name "--review") only applies to target languages. Add "--source-language-only false" to actually send them, otherwise only your source language is synced and nothing goes to review.')
    expect(lines).toContain('The "--needs-review" option only applies to target languages. Add "--source-language-only false" to actually send them, otherwise only your source language is synced and nothing gets marked.')
    expect(lines).toContain('Using the "--auto-translate true" option together with the "--source-language-only false" option might result in inconsistent target language translations (automatic translation vs. what is sent directly to Locize).')
  })

  afterAll(() => {
    setTimeout(() => process.exit(0), 100)
  })

  it('syncs and writes a file using only fetch mock', async () => {
    const opt = {
      apiEndpoint: 'http://api',
      projectId: 'pid',
      version: 'v1',
      language: 'en',
      namespace: 'common',
      path: tempDir,
      format: 'json',
      pathMask: '{{language}}/{{namespace}}',
      pathMaskInterpolationPrefix: '{{',
      pathMaskInterpolationSuffix: '}}',
      skipEmpty: false
    }

    await expect(sync(opt)).resolves.toBeUndefined()

    const calledUrls = fetchSim.mock.calls.map(call => call[0])
    expect(calledUrls.some(url => url.includes('/languages/'))).toBe(true)
    expect(calledUrls.some(url => url.includes('/download/'))).toBe(true)
    expect(calledUrls.some(url => url.includes('/pid/v1/en/common'))).toBe(true)

    const filePath = path.join(tempDir, 'en', 'common.json')
    expect(fs.existsSync(filePath)).toBe(true)
    expect(JSON.parse(fs.readFileSync(filePath, 'utf8'))).toEqual({ hello: 'world' })
  })

  // sync pulls the reference texts of a csv, xlsx, xliff or tmx file itself, next to the language's own namespace
  it('writes the reference texts next to the translation of a csv file', async () => {
    global.fetch = createFetchSimulator([
      jsonHandler('/languages/', { en: { isReferenceLanguage: true }, de: {} }, 200),
      jsonHandler('/download/', [
        { key: 'pid/v1/en/common', size: 10, isPrivate: false },
        { key: 'pid/v1/de/common', size: 10, isPrivate: false }
      ], 200),
      jsonHandler('/pid/v1/en/common', { hello: 'world' }, 200),
      jsonHandler('/pid/v1/de/common', { hello: 'welt' }, 200)
    ])
    await expect(sync({
      apiEndpoint: 'http://api',
      projectId: 'pid',
      version: 'v1',
      path: tempDir,
      format: 'csv',
      pathMask: '{{language}}/{{namespace}}',
      pathMaskInterpolationPrefix: '{{',
      pathMaskInterpolationSuffix: '}}',
      skipEmpty: false
    })).resolves.toBeUndefined()
    expect(fs.readFileSync(path.join(tempDir, 'de', 'common.csv'), 'utf8')).toBe('\ufeff"key","en","de"\n"hello","world","welt"\n')
  })

  it('--clean removes stale local files and deletes nothing remotely', async () => {
    fs.mkdirSync(path.join(tempDir, 'en'))
    fs.writeFileSync(path.join(tempDir, 'en', 'common.json'), '{"hello":"world"}')
    fs.writeFileSync(path.join(tempDir, 'en', 'stale.json'), '{}')
    await sync({
      apiEndpoint: 'http://api',
      apiKey: 'key',
      projectId: 'pid',
      version: 'v1',
      path: tempDir,
      format: 'json',
      clean: true,
      deleteRemoteNamespace: true
    })
    expect(fetchSim.mock.calls.some(([url]) => url.includes('/delete/'))).toBe(false)
    expect(fs.readdirSync(path.join(tempDir, 'en'))).toEqual(['common.json'])
  })

  it(
    'syncs multiple languages/namespaces and updates remote on local change',
    async () => {
      const TEST_PROJECT_ID = 'pid'
      const TEST_VERSION = 'v1'
      const TEST_API_KEY = 'api-key'
      const languages = ['en', 'de']
      const namespaces = ['common', 'extra']

      const initialData = {
        en: { common: { hello: 'world' }, extra: { foo: 'bar' } },
        de: { common: { hallo: 'welt' }, extra: { bar: 'foo' } }
      }

      function customFetch (url) {
        if (url.includes('/languages/')) {
          return Promise.resolve({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => ({ en: { isReferenceLanguage: true }, de: {} })
          })
        }

        if (url.includes('/download/')) {
          return Promise.resolve({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () =>
              languages.flatMap(lng =>
                namespaces.map(ns => ({
                  key: `${TEST_PROJECT_ID}/${TEST_VERSION}/${lng}/${ns}`,
                  url: `http://api/${TEST_PROJECT_ID}/${TEST_VERSION}/${lng}/${ns}`,
                  size: 10,
                  isPrivate: false
                }))
              )
          })
        }

        for (const lng of languages) {
          for (const ns of namespaces) {
            if (url.includes(`/${TEST_PROJECT_ID}/${TEST_VERSION}/${lng}/${ns}`)) {
              return Promise.resolve({
                status: 200,
                headers: { get: () => 'application/json' },
                json: async () => initialData[lng][ns]
              })
            }
          }
        }

        if (url.includes('/update/')) {
          return Promise.resolve({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => ({ success: true })
          })
        }

        throw new Error('Unexpected fetch: ' + url)
      }

      global.fetch = customFetch
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-sync-test-mlmn-'))

      const mod = await import('../src/sync.js')
      sync = mod.default

      // First sync
      await sync({
        apiEndpoint: 'http://api',
        projectId: TEST_PROJECT_ID,
        apiKey: TEST_API_KEY,
        version: TEST_VERSION,
        languages,
        namespace: namespaces.join(','),
        path: tempDir,
        format: 'json',
        pathMask: '{{language}}/{{namespace}}',
        pathMaskInterpolationPrefix: '{{',
        pathMaskInterpolationSuffix: '}}',
        skipEmpty: false
      })

      // Modify local file
      const enCommonPath = path.join(tempDir, 'en', 'common.json')
      const enCommon = JSON.parse(fs.readFileSync(enCommonPath, 'utf-8'))
      enCommon.newkey = 'newvalue'
      fs.writeFileSync(enCommonPath, JSON.stringify(enCommon, null, 2))

      // 🔑 Force ALL internal delays to resolve immediately
      const originalSetTimeout = global.setTimeout
      vi.spyOn(global, 'setTimeout').mockImplementation((fn) => {
        fn()
        return 0
      })

      await sync({
        apiEndpoint: 'http://api',
        projectId: TEST_PROJECT_ID,
        apiKey: TEST_API_KEY,
        version: TEST_VERSION,
        languages,
        namespace: namespaces.join(','),
        path: tempDir,
        format: 'json',
        pathMask: '{{language}}/{{namespace}}',
        pathMaskInterpolationPrefix: '{{',
        pathMaskInterpolationSuffix: '}}',
        skipEmpty: false
      })

      global.setTimeout = originalSetTimeout
    }
  )

  it(
    'appends autotranslate + autotranslatelanguages query params only on the reference language update',
    async () => {
      const TEST_PROJECT_ID = 'pid'
      const TEST_VERSION = 'v1'
      const TEST_API_KEY = 'api-key'
      const languages = ['en', 'de', 'fr']
      const namespaces = ['common']

      const initialData = {
        en: { common: { hello: 'world' } },
        de: { common: { hallo: 'welt' } },
        fr: { common: { bonjour: 'monde' } }
      }

      const updateUrls = []

      function customFetch (url) {
        if (url.includes('/languages/')) {
          return Promise.resolve({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => ({ en: { isReferenceLanguage: true }, de: {}, fr: {} })
          })
        }

        if (url.includes('/download/')) {
          return Promise.resolve({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () =>
              languages.flatMap(lng =>
                namespaces.map(ns => ({
                  key: `${TEST_PROJECT_ID}/${TEST_VERSION}/${lng}/${ns}`,
                  url: `http://api/${TEST_PROJECT_ID}/${TEST_VERSION}/${lng}/${ns}`,
                  size: 10,
                  isPrivate: false
                }))
              )
          })
        }

        if (url.includes('/update/')) {
          updateUrls.push(url)
          return Promise.resolve({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => ({ success: true })
          })
        }

        for (const lng of languages) {
          for (const ns of namespaces) {
            if (url.includes(`/${TEST_PROJECT_ID}/${TEST_VERSION}/${lng}/${ns}`)) {
              return Promise.resolve({
                status: 200,
                headers: { get: () => 'application/json' },
                json: async () => initialData[lng][ns]
              })
            }
          }
        }

        throw new Error('Unexpected fetch: ' + url)
      }

      global.fetch = customFetch
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-sync-test-atl-'))

      const mod = await import('../src/sync.js')
      sync = mod.default

      const baseOpt = {
        apiEndpoint: 'http://api',
        projectId: TEST_PROJECT_ID,
        apiKey: TEST_API_KEY,
        version: TEST_VERSION,
        languages,
        namespace: namespaces.join(','),
        path: tempDir,
        format: 'json',
        // use path.sep (like the CLI default) so local file discovery works on Windows too
        pathMask: `{{language}}${path.sep}{{namespace}}`,
        pathMaskInterpolationPrefix: '{{',
        pathMaskInterpolationSuffix: '}}',
        skipEmpty: false
      }

      // First sync to populate local files
      await sync(baseOpt)

      // Modify the reference language locally so it gets pushed
      const enCommonPath = path.join(tempDir, 'en', 'common.json')
      const enCommon = JSON.parse(fs.readFileSync(enCommonPath, 'utf-8'))
      enCommon.newkey = 'newvalue'
      fs.writeFileSync(enCommonPath, JSON.stringify(enCommon, null, 2))

      const originalSetTimeout = global.setTimeout
      vi.spyOn(global, 'setTimeout').mockImplementation((fn) => {
        fn()
        return 0
      })

      await sync({
        ...baseOpt,
        autoTranslate: true,
        autoTranslateLanguages: ['de', 'fr']
      })

      global.setTimeout = originalSetTimeout

      const enUpdate = updateUrls.find(url => url.includes(`/${TEST_VERSION}/en/common`))
      expect(enUpdate).toBeDefined()
      const decoded = decodeURIComponent(enUpdate)
      expect(decoded).toContain('autotranslate=true')
      expect(decoded).toContain('autotranslatelanguages=de,fr')

      // non-reference language updates (if any) must never carry the param
      updateUrls
        .filter(url => !url.includes(`/${TEST_VERSION}/en/common`))
        .forEach(url => expect(decodeURIComponent(url)).not.toContain('autotranslatelanguages'))
    }
  )

  // 12.14.1: --auto-translate-review goes to the api as given, false too; left out, nothing goes and the
  // api's default applies
  it(
    'appends autotranslatereview as given, only on the reference language update',
    async () => {
      const TEST_PROJECT_ID = 'pid'
      const TEST_VERSION = 'v1'
      const TEST_API_KEY = 'api-key'
      const languages = ['en', 'de']
      const namespaces = ['common']

      const initialData = {
        en: { common: { hello: 'world' } },
        de: { common: { hallo: 'welt' } }
      }

      const updateUrls = []

      function customFetch (url) {
        if (url.includes('/languages/')) {
          return Promise.resolve({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => ({ en: { isReferenceLanguage: true }, de: {} })
          })
        }

        if (url.includes('/download/')) {
          return Promise.resolve({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () =>
              languages.flatMap(lng =>
                namespaces.map(ns => ({
                  key: `${TEST_PROJECT_ID}/${TEST_VERSION}/${lng}/${ns}`,
                  url: `http://api/${TEST_PROJECT_ID}/${TEST_VERSION}/${lng}/${ns}`,
                  size: 10,
                  isPrivate: false
                }))
              )
          })
        }

        if (url.includes('/update/')) {
          updateUrls.push(url)
          return Promise.resolve({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => ({ success: true })
          })
        }

        for (const lng of languages) {
          for (const ns of namespaces) {
            if (url.includes(`/${TEST_PROJECT_ID}/${TEST_VERSION}/${lng}/${ns}`)) {
              return Promise.resolve({
                status: 200,
                headers: { get: () => 'application/json' },
                json: async () => initialData[lng][ns]
              })
            }
          }
        }

        throw new Error('Unexpected fetch: ' + url)
      }

      global.fetch = customFetch
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-sync-test-atr-'))

      const mod = await import('../src/sync.js')
      sync = mod.default

      const baseOpt = {
        apiEndpoint: 'http://api',
        projectId: TEST_PROJECT_ID,
        apiKey: TEST_API_KEY,
        version: TEST_VERSION,
        languages,
        namespace: namespaces.join(','),
        path: tempDir,
        format: 'json',
        pathMask: `{{language}}${path.sep}{{namespace}}`,
        pathMaskInterpolationPrefix: '{{',
        pathMaskInterpolationSuffix: '}}',
        skipEmpty: false
      }

      // First sync to populate local files
      await sync(baseOpt)

      const enCommonPath = path.join(tempDir, 'en', 'common.json')
      const changeEn = (key) => {
        const content = JSON.parse(fs.readFileSync(enCommonPath, 'utf-8'))
        content[key] = 'newvalue'
        fs.writeFileSync(enCommonPath, JSON.stringify(content, null, 2))
      }

      const originalSetTimeout = global.setTimeout
      vi.spyOn(global, 'setTimeout').mockImplementation((fn) => {
        fn()
        return 0
      })

      // false goes as false, the way it is given
      changeEn('newkey1')
      updateUrls.length = 0
      await sync({ ...baseOpt, autoTranslateReview: false })
      const falseUpdate = updateUrls.find(url => url.includes(`/${TEST_VERSION}/en/common`))
      expect(falseUpdate).toBeDefined()
      expect(decodeURIComponent(falseUpdate)).toContain('autotranslatereview=false')

      // true goes as true
      changeEn('newkey2')
      updateUrls.length = 0
      await sync({ ...baseOpt, autoTranslateReview: true })
      const trueUpdate = updateUrls.find(url => url.includes(`/${TEST_VERSION}/en/common`))
      expect(trueUpdate).toBeDefined()
      expect(decodeURIComponent(trueUpdate)).toContain('autotranslatereview=true')

      // left out: no autotranslatereview, the project's review setting decides
      changeEn('newkey3')
      updateUrls.length = 0
      await sync(baseOpt)
      const leftOutUpdate = updateUrls.find(url => url.includes(`/${TEST_VERSION}/en/common`))
      expect(leftOutUpdate).toBeDefined()
      expect(decodeURIComponent(leftOutUpdate)).not.toContain('autotranslatereview')

      // a non-reference language never carries the param
      changeEn('newkey4')
      const deCommonPath = path.join(tempDir, 'de', 'common.json')
      const deContent = JSON.parse(fs.readFileSync(deCommonPath, 'utf-8'))
      deContent.newkey = 'newvalue'
      fs.writeFileSync(deCommonPath, JSON.stringify(deContent, null, 2))
      updateUrls.length = 0
      await sync({ ...baseOpt, referenceLanguageOnly: false, autoTranslateReview: true })
      const deUpdate = updateUrls.find(url => url.includes(`/${TEST_VERSION}/de/common`))
      expect(deUpdate).toBeDefined()
      expect(decodeURIComponent(deUpdate)).not.toContain('autotranslatereview')
      const enUpdate = updateUrls.find(url => url.includes(`/${TEST_VERSION}/en/common`))
      expect(enUpdate).toBeDefined()
      expect(decodeURIComponent(enUpdate)).toContain('autotranslatereview=true')

      global.setTimeout = originalSetTimeout
    }
  )

  it(
    'appends review only on target languages, never on the reference language',
    async () => {
      const TEST_PROJECT_ID = 'pid'
      const TEST_VERSION = 'v1'
      const TEST_API_KEY = 'api-key'
      const languages = ['en', 'de']
      const namespaces = ['common']

      const initialData = {
        en: { common: { hello: 'world' } },
        de: { common: { hello: 'welt' } }
      }

      const updateUrls = []

      function customFetch (url) {
        if (url.includes('/languages/')) {
          return Promise.resolve({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => ({ en: { isReferenceLanguage: true }, de: {} })
          })
        }

        if (url.includes('/download/')) {
          return Promise.resolve({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () =>
              languages.flatMap(lng =>
                namespaces.map(ns => ({
                  key: `${TEST_PROJECT_ID}/${TEST_VERSION}/${lng}/${ns}`,
                  url: `http://api/${TEST_PROJECT_ID}/${TEST_VERSION}/${lng}/${ns}`,
                  size: 10,
                  isPrivate: false
                }))
              )
          })
        }

        if (url.includes('/update/')) {
          updateUrls.push(url)
          return Promise.resolve({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => ({ success: true })
          })
        }

        for (const lng of languages) {
          for (const ns of namespaces) {
            if (url.includes(`/${TEST_PROJECT_ID}/${TEST_VERSION}/${lng}/${ns}`)) {
              return Promise.resolve({
                status: 200,
                headers: { get: () => 'application/json' },
                json: async () => initialData[lng][ns]
              })
            }
          }
        }

        throw new Error('Unexpected fetch: ' + url)
      }

      global.fetch = customFetch
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-sync-test-review-'))

      const mod = await import('../src/sync.js')
      sync = mod.default

      const baseOpt = {
        apiEndpoint: 'http://api',
        projectId: TEST_PROJECT_ID,
        apiKey: TEST_API_KEY,
        version: TEST_VERSION,
        languages,
        namespace: namespaces.join(','),
        path: tempDir,
        format: 'json',
        pathMask: `{{language}}${path.sep}{{namespace}}`,
        pathMaskInterpolationPrefix: '{{',
        pathMaskInterpolationSuffix: '}}',
        skipEmpty: false,
        referenceLanguageOnly: false
      }

      // First sync to populate local files
      await sync(baseOpt)

      // a new key in BOTH languages: the reference one must be written, the
      // German one must arrive as a review proposal
      for (const lng of languages) {
        const file = path.join(tempDir, lng, 'common.json')
        const content = JSON.parse(fs.readFileSync(file, 'utf-8'))
        content.newkey = `new ${lng} value`
        fs.writeFileSync(file, JSON.stringify(content, null, 2))
      }

      const originalSetTimeout = global.setTimeout
      vi.spyOn(global, 'setTimeout').mockImplementation((fn) => {
        fn()
        return 0
      })

      await sync({ ...baseOpt, review: true })

      global.setTimeout = originalSetTimeout

      const deUpdate = updateUrls.find(url => url.includes(`/${TEST_VERSION}/de/common`))
      expect(deUpdate).toBeDefined()
      expect(decodeURIComponent(deUpdate)).toContain('review=true')

      const enUpdate = updateUrls.find(url => url.includes(`/${TEST_VERSION}/en/common`))
      expect(enUpdate).toBeDefined()
      expect(decodeURIComponent(enUpdate)).not.toContain('review=true')
    }
  )

  it('reads a local csv file and sends the key it adds', async () => {
    const updates = []
    global.fetch = createFetchSimulator([
      jsonHandler('/languages/', { en: { isReferenceLanguage: true } }, 200),
      jsonHandler('/download/', [{ key: 'pid/v1/en/common', url: 'http://api/pid/v1/en/common', size: 10, isPrivate: false }], 200),
      {
        match: (url) => url.includes('/update/'),
        response: async (url, options) => {
          updates.push(JSON.parse(options.body))
          return { status: 200, headers: { get: () => 'application/json' }, json: async () => ({}) }
        }
      },
      jsonHandler('/pid/v1/en/common', { hello: 'world' }, 200)
    ])
    vi.spyOn(global, 'setTimeout').mockImplementation((fn) => { fn(); return 0 })
    fs.mkdirSync(path.join(tempDir, 'en'))
    fs.writeFileSync(path.join(tempDir, 'en', 'common.csv'), '\ufeff"key","en"\n"hello","world"\n"bye","Goodbye"\n')

    await sync({
      apiEndpoint: 'http://api',
      apiKey: 'key',
      projectId: 'pid',
      version: 'v1',
      path: tempDir,
      format: 'csv',
      pathMask: ['{{language}}', '{{namespace}}'].join(path.sep),
      pathMaskInterpolationPrefix: '{{',
      pathMaskInterpolationSuffix: '}}',
      skipEmpty: false
    })

    expect(updates).toEqual([{ bye: 'Goodbye' }])
  })

  it('reads the local files of a mask typed with / (as the docs write it), also on Windows', async () => {
    const updates = []
    global.fetch = createFetchSimulator([
      jsonHandler('/languages/', { en: { isReferenceLanguage: true } }, 200),
      jsonHandler('/download/', [{ key: 'pid/v1/en/common', url: 'http://api/pid/v1/en/common', size: 10, isPrivate: false }], 200),
      {
        match: (url) => url.includes('/update/'),
        response: async (url, options) => {
          updates.push(JSON.parse(options.body))
          return { status: 200, headers: { get: () => 'application/json' }, json: async () => ({}) }
        }
      },
      jsonHandler('/pid/v1/en/common', { hello: 'world' }, 200)
    ])
    vi.spyOn(global, 'setTimeout').mockImplementation((fn) => { fn(); return 0 })
    fs.mkdirSync(path.join(tempDir, 'locales', 'en'), { recursive: true })
    fs.writeFileSync(path.join(tempDir, 'locales', 'en', 'common.json'), JSON.stringify({ hello: 'world', bye: 'Goodbye' }))

    await sync({
      apiEndpoint: 'http://api',
      apiKey: 'key',
      projectId: 'pid',
      version: 'v1',
      path: tempDir,
      format: 'json',
      pathMask: 'locales/{{language}}/{{namespace}}',
      pathMaskInterpolationPrefix: '{{',
      pathMaskInterpolationSuffix: '}}',
      skipEmpty: false
    })

    expect(updates).toEqual([{ bye: 'Goodbye' }])
  })

  describe('csv files of a target language', () => {
    let posts
    const csvSync = (more) => sync({
      apiEndpoint: 'http://api',
      apiKey: 'key',
      projectId: 'pid',
      version: 'v1',
      path: tempDir,
      format: 'csv',
      referenceLanguageOnly: false,
      pathMask: ['{{language}}', '{{namespace}}'].join(path.sep),
      pathMaskInterpolationPrefix: '{{',
      pathMaskInterpolationSuffix: '}}',
      skipEmpty: false,
      ...more
    })
    const write = (lng, text) => {
      fs.mkdirSync(path.join(tempDir, lng), { recursive: true })
      fs.writeFileSync(path.join(tempDir, lng, 'common.csv'), text)
    }
    beforeEach(() => {
      posts = []
      global.fetch = createFetchSimulator([
        jsonHandler('/languages/', { en: { isReferenceLanguage: true }, de: {} }, 200),
        jsonHandler('/download/', [
          { key: 'pid/v1/en/common', url: 'http://api/pid/v1/en/common', size: 10, isPrivate: false },
          { key: 'pid/v1/de/common', url: 'http://api/pid/v1/de/common', size: 10, isPrivate: false }
        ], 200),
        {
          match: (url, options) => String(options.method).toLowerCase() === 'post',
          response: async (url, options) => {
            posts.push([url.replace('http://api', ''), JSON.parse(options.body)])
            return { status: 200, headers: { get: () => 'application/json' }, json: async () => ({}) }
          }
        },
        jsonHandler('/pid/v1/en/common', { hello: 'world', other: 'x' }, 200),
        jsonHandler('/pid/v1/de/common', { hello: 'welt', other: 'y' }, 200)
      ])
      vi.spyOn(global, 'setTimeout').mockImplementation((fn) => { fn(); return 0 })
      write('en', '\ufeff"key","en"\n"hello","world"\n"other","x"\n')
    })

    // 12.0.0 to 12.12.0 wrote the reference column empty: read as the translation, every key looked removed
    it('removes nothing when the reference column of the file is empty', async () => {
      write('de', '\ufeff"key","en","de"\n"hello","","welt"\n"other","","y"\n')
      await csvSync()
      expect(posts).toEqual([])
    })

    it('sends a changed translation, not the reference text next to it', async () => {
      write('de', '\ufeff"key","en","de"\n"hello","world","Welt!"\n"other","x","y"\n')
      await csvSync({ updateValues: true })
      expect(posts).toEqual([['/update/pid/v1/de/common', { hello: 'Welt!' }]])
    })

    it('stops at a file it cannot read the columns of, instead of removing its keys', async () => {
      write('en', 'key;en\nhello;world\nother;x\n')
      const errors = []
      vi.spyOn(console, 'error').mockImplementation((message) => errors.push(colors.strip(message)))
      vi.spyOn(process, 'exit').mockImplementation((code) => { throw new Error(`exit ${code}`) })
      await expect(csvSync({ referenceLanguageOnly: true })).rejects.toThrow('exit 1')
      expect(errors.join('\n')).toContain('Invalid content for "csv" format!\nThe file has no "key" column (its columns: "key;en").')
      expect(posts).toEqual([])
    })
  })

  it('sends a .po msgctxt as the context of the keys it adds, and of no other key', async () => {
    const remote = { hello: 'world' }
    const updates = []
    global.fetch = createFetchSimulator([
      jsonHandler('/languages/', { en: { isReferenceLanguage: true } }, 200),
      jsonHandler('/download/', [{ key: 'pid/v1/en/common', url: 'http://api/pid/v1/en/common', size: 10, isPrivate: false }], 200),
      {
        match: (url) => url.includes('/update/'),
        response: async (url, options) => {
          updates.push(JSON.parse(options.body))
          return { status: 200, headers: { get: () => 'application/json' }, json: async () => ({}) }
        }
      },
      jsonHandler('/pid/v1/en/common', remote, 200)
    ])
    vi.spyOn(global, 'setTimeout').mockImplementation((fn) => { fn(); return 0 })
    fs.mkdirSync(path.join(tempDir, 'en'))
    fs.writeFileSync(path.join(tempDir, 'en', 'common.po'), [
      'msgid ""', 'msgstr ""', '"Content-Type: text/plain; charset=UTF-8\\n"', '',
      'msgid "hello"', 'msgstr "world"', '',
      'msgctxt "menu"', 'msgid "Open"', 'msgstr "Open"', '',
      'msgid "Save"', 'msgstr "Save"', ''
    ].join('\n'))

    await sync({
      apiEndpoint: 'http://api',
      apiKey: 'key',
      projectId: 'pid',
      version: 'v1',
      path: tempDir,
      format: 'po',
      pathMask: ['{{language}}', '{{namespace}}'].join(path.sep),
      pathMaskInterpolationPrefix: '{{',
      pathMaskInterpolationSuffix: '}}',
      skipEmpty: false
    })

    expect(updates).toEqual([{ 'Open\u0004menu': { value: 'Open', context: { text: 'menu' } }, Save: 'Save' }])
  })
})
