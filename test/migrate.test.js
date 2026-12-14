import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createFetchSimulator, jsonHandler } from './helpers/fetchSimulator.js'

// Minimal happy path: migrate uploads a local file using fetch

describe('migrate (fetch-only mock, temp dir)', () => {
  let migrate, tempDir, origFetch, fetchSim
  beforeEach(async () => {
    origFetch = global.fetch
    fetchSim = createFetchSimulator([
      jsonHandler('/update/', {}, 200)
    ])
    global.fetch = fetchSim
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-migrate-test-'))
    // Write a minimal local file to migrate
    const lngDir = path.join(tempDir, 'en')
    fs.mkdirSync(lngDir)
    fs.writeFileSync(path.join(lngDir, 'common.json'), JSON.stringify({ hello: 'world' }))
    const mod = await import('../src/migrate.js')
    migrate = mod.default
  })
  afterEach(() => {
    global.fetch = origFetch
    fs.rmSync(tempDir, { recursive: true, force: true })
  })
  it('uploads a local file using only fetch mock', async () => {
    const opt = {
      apiEndpoint: 'http://api',
      apiKey: 'key',
      projectId: 'pid',
      version: 'v1',
      language: 'en',
      path: path.join(tempDir, 'en'),
      format: 'json',
      replace: true
    }
    await expect(migrate(opt)).resolves.toBeUndefined()
    // Check fetch was called for /update/
    expect(fetchSim.mock.calls.some(call => call[0].includes('/update/'))).toBe(true)
  })

  // 12.14.1: --auto-translate-review goes to the api as given
  it('sends autoTranslateReview as given: false, true or nothing', async () => {
    const opt = {
      apiEndpoint: 'http://api',
      apiKey: 'key',
      projectId: 'pid',
      version: 'v1',
      language: 'en',
      path: path.join(tempDir, 'en'),
      format: 'json',
      replace: true
    }
    await expect(migrate({ ...opt, autoTranslateReview: false })).resolves.toBeUndefined()
    await expect(migrate({ ...opt, autoTranslateReview: true })).resolves.toBeUndefined()
    await expect(migrate({ ...opt })).resolves.toBeUndefined()
    const updateUrls = fetchSim.mock.calls.filter(call => call[0].includes('/update/')).map(call => call[0])
    expect(updateUrls).toHaveLength(3)
    expect(updateUrls[0]).toContain('autotranslatereview=false')
    expect(updateUrls[1]).toContain('autotranslatereview=true')
    expect(updateUrls[2]).not.toContain('autotranslatereview')
  })
})

describe('migrate with download option', () => {
  let migrate, tempDir, origFetch, fetchSim
  beforeEach(async () => {
    origFetch = global.fetch
    fetchSim = createFetchSimulator([
      jsonHandler('/update/', {}, 200),
      jsonHandler('/languages/', { en: { isReferenceLanguage: true } }, 200),
      jsonHandler('/download/', [
        { key: 'pid/v1/en/common', size: 10, isPrivate: false }
      ], 200),
      jsonHandler('/pid/v1/en/common', { hello: 'world' }, 200)
    ])
    global.fetch = fetchSim
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-migrate-dl-test-'))
    const lngDir = path.join(tempDir, 'en')
    fs.mkdirSync(lngDir)
    fs.writeFileSync(path.join(lngDir, 'common.json'), JSON.stringify({ hello: 'world' }))
    const mod = await import('../src/migrate.js')
    migrate = mod.default
  })
  afterEach(() => {
    global.fetch = origFetch
    fs.rmSync(tempDir, { recursive: true, force: true })
  })
  it('uploads and then downloads translations when download option is true', async () => {
    const opt = {
      apiEndpoint: 'http://api',
      apiKey: 'key',
      projectId: 'pid',
      version: 'v1',
      language: 'en',
      path: path.join(tempDir, 'en'),
      format: 'json',
      replace: true,
      download: true
    }
    await expect(migrate(opt)).resolves.toBeUndefined()
    // Check fetch was called for /update/ (migrate) and /download/ (download)
    const calledUrls = fetchSim.mock.calls.map(call => call[0])
    expect(calledUrls.some(url => url.includes('/update/'))).toBe(true)
    expect(calledUrls.some(url => url.includes('/download/'))).toBe(true)
    // Check that downloaded file was written
    const filePath = path.join(tempDir, 'en', 'en', 'common.json')
    expect(fs.existsSync(filePath)).toBe(true)
    const fileContent = fs.readFileSync(filePath, 'utf8')
    expect(JSON.parse(fileContent)).toEqual({ hello: 'world' })
  }, 25000)
  it('does not download when download option is false', async () => {
    const opt = {
      apiEndpoint: 'http://api',
      apiKey: 'key',
      projectId: 'pid',
      version: 'v1',
      language: 'en',
      path: path.join(tempDir, 'en'),
      format: 'json',
      replace: true,
      download: false
    }
    await expect(migrate(opt)).resolves.toBeUndefined()
    const calledUrls = fetchSim.mock.calls.map(call => call[0])
    expect(calledUrls.some(url => url.includes('/update/'))).toBe(true)
    expect(calledUrls.some(url => url.includes('/download/'))).toBe(false)
  })
})

describe('migrate on a project without languages yet (bootstrap)', () => {
  let migrate, tempDir, origFetch, fetchSim
  const added = []
  beforeEach(async () => {
    origFetch = global.fetch
    added.length = 0
    fetchSim = createFetchSimulator([
      {
        match: (url, options) => url.includes('/language/') && (options.method || '').toLowerCase() === 'post',
        response: async (url) => {
          added.push(url.split('/').pop())
          return { status: 200, headers: { get: () => 'application/json' }, json: async () => ({}), statusText: 'OK' }
        }
      },
      jsonHandler('/languages/', {}, 200), // empty project
      jsonHandler('/missing/', {}, 200),
      jsonHandler('/update/', {}, 200)
    ])
    global.fetch = fetchSim
    // the wait for the languages file and the pause after creating the languages resolve at once
    vi.spyOn(global, 'setTimeout').mockImplementation((fn) => {
      fn()
      return 0
    })
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-migrate-empty-test-'))
    for (const lng of ['en', 'de']) {
      const lngDir = path.join(tempDir, lng)
      fs.mkdirSync(lngDir)
      fs.writeFileSync(path.join(lngDir, 'common.json'), JSON.stringify({ hello: 'world' }))
    }
    const mod = await import('../src/migrate.js')
    migrate = mod.default
  })
  afterEach(() => {
    global.fetch = origFetch
    fs.rmSync(tempDir, { recursive: true, force: true })
    vi.restoreAllMocks()
  })
  it('creates all local languages and uploads', async () => {
    const opt = {
      apiEndpoint: 'http://api',
      apiKey: 'key',
      projectId: 'pid',
      version: 'v1',
      parseLanguage: true,
      path: tempDir,
      format: 'json'
    }
    await expect(migrate(opt)).resolves.toBeUndefined()
    expect(added.sort()).toEqual(['de', 'en'])
    expect(fetchSim.mock.calls.some(call => call[0].includes('/missing/'))).toBe(true)
  })
})

describe('migrate with folders in none of the project\'s source language', () => {
  let migrate, tempDir, origFetch, added, reads
  const writeFolder = (lng) => {
    fs.mkdirSync(path.join(tempDir, lng), { recursive: true })
    fs.writeFileSync(path.join(tempDir, lng, 'common.json'), JSON.stringify({ hello: 'world' }))
  }
  // a project in en and de, or one whose languages file answers each read anew
  const project = (languages = { en: { isReferenceLanguage: true }, de: {} }) => {
    const fetchSim = createFetchSimulator([
      {
        match: (url, options) => url.includes('/language/') && (options.method || '').toLowerCase() === 'post',
        response: async (url) => {
          added.push(url.split('/').pop())
          return { status: 200, headers: { get: () => 'application/json' }, json: async () => ({}), statusText: 'OK' }
        }
      },
      {
        match: (url) => url.includes('/languages/'),
        response: async () => {
          reads++
          const body = typeof languages === 'function' ? languages() : languages
          return { status: 200, headers: { get: () => 'application/json' }, json: async () => body, statusText: 'OK' }
        }
      },
      jsonHandler('/missing/', {}, 200),
      jsonHandler('/update/', {}, 200)
    ])
    global.fetch = fetchSim
    return { uploads: () => fetchSim.mock.calls.filter(([url]) => url.includes('/missing/') || url.includes('/update/')) }
  }
  const opt = () => ({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', version: 'v1', parseLanguage: true, path: tempDir, format: 'json' })

  beforeEach(async () => {
    origFetch = global.fetch
    added = []
    reads = 0
    vi.spyOn(global, 'setTimeout').mockImplementation((fn) => {
      fn()
      return 0
    })
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-migrate-source-test-'))
    migrate = (await import('../src/migrate.js')).default
  })
  afterEach(() => {
    global.fetch = origFetch
    fs.rmSync(tempDir, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  it('folders in en-US, project in en: stops before any change', async () => {
    writeFolder('en-US')
    writeFolder('de')
    const remote = project()
    await expect(migrate(opt())).rejects.toThrow('none of them in this project\'s source language "en", and "en-US" is not in the project.')
    expect(added).toEqual([])
    expect(remote.uploads()).toEqual([])
  })

  it('names the ways out, the --language one for a folder without a code', async () => {
    writeFolder('en-US')
    project()
    const err = await migrate(opt()).catch((e) => e)
    expect(err.message).toContain('rename the folder of your source files to "en"')
    expect(err.message).toContain('A migration would try to add "en-US"')
    expect(err.message).toContain('migrate that folder alone with --language en --path <folder>, and the other folders from a path without it')
    expect(err.message).toContain('add it in the project settings first')
    expect(err.message).toContain('then migrate again.')
  })

  it('also for target folders only, when one of their languages is not in the project', async () => {
    writeFolder('it')
    const remote = project()
    await expect(migrate(opt())).rejects.toThrow('Stopped before any change')
    expect(added).toEqual([])
    expect(remote.uploads()).toEqual([])
  })

  it('also against a project created a moment ago: waits for its languages file first', async () => {
    writeFolder('en-US')
    const remote = project(() => (reads === 1 ? {} : { en: { isReferenceLanguage: true } }))
    await expect(migrate(opt())).rejects.toThrow('Stopped before any change')
    expect(reads).toBe(2)
    expect(added).toEqual([])
    expect(remote.uploads()).toEqual([])
  })

  it('goes on when the source folder is there: creates the missing language and uploads', async () => {
    writeFolder('en')
    writeFolder('it')
    const remote = project()
    await expect(migrate(opt())).resolves.toBeUndefined()
    expect(added).toEqual(['it'])
    expect(remote.uploads().length).toBeGreaterThan(0)
  })

  it('goes on with folders of languages the project has only', async () => {
    writeFolder('de')
    const remote = project()
    await expect(migrate(opt())).resolves.toBeUndefined()
    expect(added).toEqual([])
    expect(remote.uploads().length).toBeGreaterThan(0)
  })

  it('another error at the first read: exits at once, without waiting', async () => {
    writeFolder('en-US')
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    project({ message: 'languages file unreadable' })
    await migrate(opt())
    expect(exitSpy).toHaveBeenCalledWith(1)
    expect(reads).toBe(1)
    expect(added).toEqual([])
  })

  it('another error while waiting: exits at once', async () => {
    writeFolder('en-US')
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const remote = project(() => (reads === 1 ? {} : { message: 'languages file unreadable' }))
    await migrate(opt())
    expect(exitSpy).toHaveBeenCalledWith(1)
    expect(reads).toBe(2)
    expect(added).toEqual([])
    expect(remote.uploads()).toEqual([])
  })

  it('a project still without languages after the wait: every local language is created as before', async () => {
    writeFolder('en-US')
    project({})
    await expect(migrate(opt())).resolves.toBeUndefined()
    expect(reads).toBe(4)
    expect(added).toEqual(['en-US'])
  })
})

describe('migrate --replace with more than 1000 keys', () => {
  let migrate, tempDir, origFetch, fetchSim
  const local = {}
  for (let i = 0; i < 1500; i++) local[`k${i}`] = `v${i}`
  // remote: 1200 existing keys of the file plus one key the file no longer has
  const remote = { gone: 'old' }
  for (let i = 0; i < 1200; i++) remote[`k${i}`] = `old${i}`
  beforeEach(async () => {
    origFetch = global.fetch
    fetchSim = createFetchSimulator([
      jsonHandler('/pull/', remote, 200),
      jsonHandler('/update/', {}, 200)
    ])
    global.fetch = fetchSim
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-migrate-replace-test-'))
    fs.writeFileSync(path.join(tempDir, 'common.json'), JSON.stringify(local))
    migrate = (await import('../src/migrate.js')).default
  })
  afterEach(() => {
    global.fetch = origFetch
    fs.rmSync(tempDir, { recursive: true, force: true })
  })
  it('deletes only the removed keys, never with replace on a partial page', async () => {
    await migrate({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', version: 'v1', language: 'en', path: tempDir, format: 'json', replace: true })
    const updates = fetchSim.mock.calls.filter(([url]) => url.includes('/update/'))
    // replace=true on page 1 of 2 would delete k1000..k1199 and re-create them as new keys
    expect(updates.some(([url]) => url.includes('replace=true'))).toBe(false)
    const sent = Object.assign({}, ...updates.map(([, o]) => JSON.parse(o.body)))
    expect(Object.keys(sent)).toHaveLength(1501)
    expect(sent.gone).toBe(null)
    expect(sent.k1499).toBe('v1499')
  })
})
