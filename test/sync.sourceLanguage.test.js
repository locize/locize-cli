// sync.sourceLanguage.test.js — sync stops when no local language is the project's source language
// and a local language is missing in the project (files in en-US, project in en), before any write
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createFetchSimulator } from './helpers/fetchSimulator.js'

const jsonResponse = (json, status = 200, contentType = 'application/json') => ({
  status,
  headers: {
    get: (name) => (name.toLowerCase() === 'content-type' ? contentType : undefined)
  },
  json: async () => json,
  statusText: status === 200 ? 'OK' : 'ERROR'
})

describe('sync with local files in none of the project\'s source language (fetch-only mock, temp dir)', () => {
  let sync
  let tempDir
  let origFetch
  let exitSpy
  let errorSpy

  const writeFile = (rel, content = { hello: 'world' }) => {
    fs.mkdirSync(path.dirname(path.join(tempDir, rel)), { recursive: true })
    fs.writeFileSync(path.join(tempDir, rel), JSON.stringify(content))
  }
  const listLocal = (dir = tempDir) => fs.readdirSync(dir).sort().flatMap((entry) => {
    const full = path.join(dir, entry)
    return fs.statSync(full).isDirectory() ? [`${entry}/`, ...listLocal(full).map((e) => `${entry}/${e}`)] : [entry]
  })

  const baseOpt = () => ({
    apiEndpoint: 'http://api',
    projectId: 'pid',
    version: 'v1',
    apiKey: 'key',
    path: tempDir,
    format: 'json',
    pathMask: '{{language}}/{{namespace}}',
    pathMaskInterpolationPrefix: '{{',
    pathMaskInterpolationSuffix: '}}',
    referenceLanguageOnly: true,
    skipEmpty: false
  })

  // a project in en and de; records the languages created and every request that is not a read
  const project = (languages = { en: { isReferenceLanguage: true }, de: {} }) => {
    const added = []
    const writes = []
    const fetch = createFetchSimulator([
      {
        match: (url, options) => url.includes('/language/') && (options.method || '').toLowerCase() === 'post',
        response: async (url) => {
          added.push(url.split('/').pop())
          return jsonResponse({})
        }
      },
      // a function answers each read anew (a languages file that is still empty at first)
      { match: (url) => url.includes('/languages/'), response: async () => jsonResponse(typeof languages === 'function' ? languages() : languages) },
      { match: (url) => url.includes('/stats/project/'), response: async () => jsonResponse({ v1: { en: { common: { segmentsTranslated: 1, segmentsTotal: 1 } }, de: { common: { segmentsTranslated: 1, segmentsTotal: 1 } } } }) },
      { match: (url) => url.includes('/download/'), response: async () => jsonResponse([]) },
      {
        match: (url) => url.includes('/missing/') || url.includes('/update/'),
        response: async (url) => {
          writes.push(url)
          return jsonResponse({})
        }
      },
      { match: (url) => url.includes('/pid/v1/'), response: async () => jsonResponse({}) }
    ])
    global.fetch = fetch
    const onlyLanguagesRead = () => fetch.mock.calls.every(([url, options]) => url.includes('/languages/') && (options.method || 'get').toLowerCase() === 'get')
    return { added, writes, onlyLanguagesRead }
  }

  const stoppedWith = () => errorSpy.mock.calls.map((c) => String(c[0])).join('\n')

  beforeEach(async () => {
    origFetch = global.fetch
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-sync-source-'))
    exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined)
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(global, 'setTimeout').mockImplementation((fn) => {
      fn()
      return 0
    })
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

  afterAll(() => {
    setTimeout(() => process.exit(0), 100)
  })

  describe('stops before any write', () => {
    it('files in en-US, project in en: no language created, nothing sent or downloaded', async () => {
      writeFile('en-US/common.json')
      const before = listLocal()
      const remote = project()

      await sync(baseOpt())
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.added).toEqual([])
      expect(remote.writes).toEqual([])
      expect(remote.onlyLanguagesRead()).toBe(true)
      expect(listLocal()).toEqual(before)
      const message = stoppedWith()
      expect(message).toContain('Stopped before any change: the local files are in "en-US", not in this project\'s source language "en", and "en-US" is not in the project.')
      expect(message).toContain('A sync would try to add "en-US" to the project next to "en"')
      expect(message).toContain('rename the folder or file of your source files to "en"')
      expect(message).toContain('--reference-language-path-mask')
      expect(message).toContain('add it in the project settings first')
    })

    it('also on a dry run', async () => {
      writeFile('en-US/common.json')
      const remote = project()

      await sync({ ...baseOpt(), dry: true })
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.onlyLanguagesRead()).toBe(true)
      expect(stoppedWith()).toContain('Stopped before any change: the local files are in "en-US"')
    })

    it('also without an api-key, which could not create the language but would download', async () => {
      writeFile('en-US/common.json')
      const before = listLocal()
      const remote = project()
      const opt = baseOpt()
      delete opt.apiKey

      await sync(opt)
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.onlyLanguagesRead()).toBe(true)
      expect(listLocal()).toEqual(before)
      expect(stoppedWith()).toContain('Stopped before any change: the local files are in "en-US"')
    })

    it('also when --language names the local language', async () => {
      writeFile('en-US/common.json')
      const remote = project()

      await sync({ ...baseOpt(), language: 'en-US' })
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.added).toEqual([])
      expect(remote.onlyLanguagesRead()).toBe(true)
      expect(stoppedWith()).toContain('Stopped before any change: the local files are in "en-US"')
    })

    it('also for target files only, when one of their languages is not in the project', async () => {
      writeFile('de/common.json')
      writeFile('it/common.json')
      const remote = project()

      await sync(baseOpt())
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.added).toEqual([])
      expect(remote.onlyLanguagesRead()).toBe(true)
      expect(stoppedWith()).toContain('Stopped before any change: the local files are in "de", "it", none of them in this project\'s source language "en", and "it" is not in the project.')
      expect(stoppedWith()).toContain('if "it" should be a language of its own, add it in the project settings first')
    })

    it('also with files named by language in one folder, when --languages names them', async () => {
      writeFile('locales/common.en-US.json')
      const remote = project()

      await sync({ ...baseOpt(), path: tempDir, pathMask: 'locales/{{namespace}}.{{language}}', languages: ['en-US'] })
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.added).toEqual([])
      expect(remote.onlyLanguagesRead()).toBe(true)
      expect(stoppedWith()).toContain('Stopped before any change: the local files are in "en-US"')
    })

    it('also when the source language has only an empty folder (or one with a dot file)', async () => {
      writeFile('en-US/common.json')
      fs.mkdirSync(path.join(tempDir, 'en'))
      fs.writeFileSync(path.join(tempDir, 'en', '.gitkeep'), '')
      const before = listLocal()
      const remote = project()

      await sync(baseOpt())
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.added).toEqual([])
      expect(remote.onlyLanguagesRead()).toBe(true)
      expect(listLocal()).toEqual(before)
      expect(stoppedWith()).toContain('Stopped before any change: the local files are in "en-US", not in this project\'s source language "en"')
    })

    it('also when the source folder holds only a file of another format', async () => {
      writeFile('en-US/common.json')
      fs.mkdirSync(path.join(tempDir, 'en'))
      fs.writeFileSync(path.join(tempDir, 'en', 'config.yml'), 'tool: other\n')
      const remote = project()

      await sync(baseOpt())
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.onlyLanguagesRead()).toBe(true)
      expect(stoppedWith()).toContain('Stopped before any change: the local files are in "en-US"')
    })

    it('also with Android\'s codes in the folder names (values-en-rUS)', async () => {
      fs.mkdirSync(path.join(tempDir, 'values-en-rUS'), { recursive: true })
      fs.writeFileSync(path.join(tempDir, 'values-en-rUS', 'strings.xml'), '<resources><string name="hello">Hello</string></resources>')
      const remote = project()

      await sync({ ...baseOpt(), format: 'android', pathMask: 'values-{{language}}/{{namespace}}', languages: ['en-US'] })
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.onlyLanguagesRead()).toBe(true)
      expect(stoppedWith()).toContain('Stopped before any change: the local files are in "en-US"')
    })

    it('also with an .xcstrings file, which holds every language', async () => {
      fs.writeFileSync(path.join(tempDir, 'Localizable.xcstrings'), JSON.stringify({ sourceLanguage: 'en-US', version: '1.0', strings: { hello: { localizations: { 'en-US': { stringUnit: { state: 'translated', value: 'Hello' } } } } } }))
      const remote = project()

      await sync({ ...baseOpt(), format: 'xcstrings', languages: ['en-US', 'de'] })
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.onlyLanguagesRead()).toBe(true)
      expect(stoppedWith()).toContain('Stopped before any change: the local files are in "en-US", "de", none of them in this project\'s source language "en", and "en-US" is not in the project.')
    })

    it('also with a language folder prefix', async () => {
      writeFile('lang-en-US/common.json')
      const remote = project()

      await sync({ ...baseOpt(), languageFolderPrefix: 'lang-' })
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.onlyLanguagesRead()).toBe(true)
      expect(stoppedWith()).toContain('Stopped before any change: the local files are in "en-US"')
    })

    it('also with a file of another format (.yml under --format yaml), which the run would refuse after creating the language', async () => {
      fs.mkdirSync(path.join(tempDir, 'en-US'))
      fs.writeFileSync(path.join(tempDir, 'en-US', 'common.yml'), 'hello: Hello\n')
      const remote = project()

      await sync({ ...baseOpt(), format: 'yaml' })
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.onlyLanguagesRead()).toBe(true)
      expect(stoppedWith()).toContain('Stopped before any change: the local files are in "en-US"')
    })
  })

  describe('goes on as before', () => {
    it('when --language names a target language and the source files are there', async () => {
      writeFile('en/common.json')
      writeFile('en-US/common.json')
      const remote = project()

      await expect(sync({ ...baseOpt(), language: 'en-US' })).resolves.toBeUndefined()
      expect(exitSpy).not.toHaveBeenCalled()
      expect(remote.added).toEqual(['en-US'])
    })

    it('when --languages names only target languages and the source files are there', async () => {
      writeFile('en/common.json')
      writeFile('de/common.json')
      writeFile('it/common.json')
      const remote = project()

      await expect(sync({ ...baseOpt(), referenceLanguageOnly: false, languages: ['de', 'it'] })).resolves.toBeUndefined()
      expect(exitSpy).not.toHaveBeenCalled()
      expect(remote.added).toEqual(['it'])
    })

    it('with --clean true, whose run removes the local files first (its dry run too)', async () => {
      writeFile('en-US/common.json')
      const remote = project()

      await expect(sync({ ...baseOpt(), clean: true, dry: true })).resolves.toBeUndefined()
      expect(exitSpy).not.toHaveBeenCalled()
      expect(remote.added).toEqual([])
    })

    it('with an empty folder (a sync to download)', async () => {
      const remote = project()

      await expect(sync(baseOpt())).resolves.toBeUndefined()
      expect(exitSpy).not.toHaveBeenCalled()
      expect(remote.added).toEqual([])
    })

    it('with a language folder that holds no file', async () => {
      fs.mkdirSync(path.join(tempDir, 'en-US'))
      const remote = project()

      await expect(sync(baseOpt())).resolves.toBeUndefined()
      expect(exitSpy).not.toHaveBeenCalled()
      expect(remote.added).toEqual(['en-US'])
    })

    it('with target files of languages the project has', async () => {
      writeFile('de/common.json')
      const remote = project()

      await expect(sync(baseOpt())).resolves.toBeUndefined()
      expect(exitSpy).not.toHaveBeenCalled()
      expect(remote.added).toEqual([])
    })

    it('with target files of languages the project has, next to an empty folder of a new one', async () => {
      writeFile('de/common.json')
      fs.mkdirSync(path.join(tempDir, 'it'))
      const remote = project()

      await expect(sync(baseOpt())).resolves.toBeUndefined()
      expect(exitSpy).not.toHaveBeenCalled()
      expect(remote.added).toEqual(['it'])
    })

    it('when the source language is among the local languages', async () => {
      writeFile('en/common.json')
      writeFile('en-US/common.json')
      const remote = project({ en: { isReferenceLanguage: true } })

      await expect(sync(baseOpt())).resolves.toBeUndefined()
      expect(exitSpy).not.toHaveBeenCalled()
      expect(remote.added).toEqual(['en-US'])
    })

    it('with --reference-language-path-mask for a source file without a language code', async () => {
      writeFile('common.json')
      writeFile('de/common.json')
      writeFile('it/common.json')
      const remote = project()

      await expect(sync({ ...baseOpt(), referenceLanguagePathMask: '{{namespace}}', namespace: 'common' })).resolves.toBeUndefined()
      expect(exitSpy).not.toHaveBeenCalled()
      expect(remote.added).toEqual(['it'])
    })
  })

  // the server builds the languages file of a new project in the background: a run right after the project was
  // created reads it empty at first, and must not create the files' language before it knows the source language
  describe('a project created a moment ago, whose languages file is still empty', () => {
    const emptyAtFirst = (languages = { en: { isReferenceLanguage: true }, de: {} }) => {
      let reads = 0
      return () => (reads++ === 0 ? {} : languages)
    }

    it('files in en-US, project in en: waits for the file, then stops before any write', async () => {
      writeFile('en-US/common.json')
      const before = listLocal()
      const remote = project(emptyAtFirst())

      await sync(baseOpt())
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.added).toEqual([])
      expect(remote.writes).toEqual([])
      expect(remote.onlyLanguagesRead()).toBe(true)
      expect(listLocal()).toEqual(before)
      expect(stoppedWith()).toContain('Stopped before any change: the local files are in "en-US", not in this project\'s source language "en"')
    })

    it('also on a dry run, which before failed with "no languages yet"', async () => {
      writeFile('en-US/common.json')
      const remote = project(emptyAtFirst())

      await sync({ ...baseOpt(), dry: true })
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.added).toEqual([])
      expect(stoppedWith()).toContain('Stopped before any change')
      expect(stoppedWith()).not.toContain('no languages yet')
    })

    it('files in the source language: waits for the file, then syncs without creating a language', async () => {
      writeFile('en/common.json')
      const remote = project(emptyAtFirst())

      // the local files are read by path.sep (Windows)
      await expect(sync({ ...baseOpt(), pathMask: ['{{language}}', '{{namespace}}'].join(path.sep) })).resolves.toBeUndefined()
      expect(exitSpy).not.toHaveBeenCalled()
      expect(remote.added).toEqual([])
      expect(remote.writes.length).toBeGreaterThan(0)
    })

    it('a file that stays empty: read three more times, then the error as before (dry run, no language created)', async () => {
      writeFile('en-US/common.json')
      let reads = 0
      const remote = project(() => { reads++; return {} })

      await sync({ ...baseOpt(), dry: true })
      expect(reads).toBe(4)
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.added).toEqual([])
      expect(stoppedWith()).toContain('no languages yet')
    })

    it('another error while waiting is passed on at once', async () => {
      writeFile('en-US/common.json')
      let reads = 0
      const remote = project(() => (reads++ === 0 ? {} : { message: 'languages file unreadable' }))

      await sync(baseOpt())
      expect(reads).toBe(2)
      expect(exitSpy).toHaveBeenCalledWith(1)
      expect(remote.added).toEqual([])
      expect(stoppedWith()).toContain('languages file unreadable')
    })
  })
})
