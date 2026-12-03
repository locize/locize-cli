import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createFetchSimulator, jsonHandler } from './helpers/fetchSimulator.js'

// download --format xcstrings writes one catalog per namespace, the same on the published path (/download, CDN) and on
// the unpublished one (/pull: --unpublished, --overridden-only). locize-xcstrings returns the catalog as text since
// 2.0.0; the /pull path still passed it through JSON.stringify and wrote a quoted string (2026-12-03)
const opt = (dir, more) => ({
  apiEndpoint: 'http://api',
  apiKey: 'key',
  projectId: 'pid',
  version: 'v1',
  path: dir,
  format: 'xcstrings',
  pathMask: `{{language}}${path.sep}{{namespace}}`,
  pathMaskInterpolationPrefix: '{{',
  pathMaskInterpolationSuffix: '}}',
  ...more
})
const unit = (value) => ({ stringUnit: { state: 'translated', value } })

describe('download --format xcstrings', () => {
  let dir, origFetch
  beforeEach(() => {
    origFetch = global.fetch
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-xcstrings-download-test-'))
  })
  afterEach(() => {
    global.fetch = origFetch
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const readCatalog = () => {
    const text = fs.readFileSync(path.join(dir, 'common.xcstrings'), 'utf8')
    expect(text.startsWith('{')).toBe(true)
    expect(text.endsWith('}\n')).toBe(true)
    // written as the library formats it, not parsed and stringified again
    expect(text).toContain('"sourceLanguage" : "en"')
    return JSON.parse(text)
  }

  it('writes the catalog as a JSON object on the published path', async () => {
    global.fetch = createFetchSimulator([
      jsonHandler('/languages/', { en: { isReferenceLanguage: true }, de: {} }),
      jsonHandler('/download/', [
        { key: 'pid/v1/en/common', size: 10 },
        { key: 'pid/v1/de/common', size: 10 }
      ]),
      jsonHandler(/\/\/api\/pid\/v1\/en\/common$/, { title: 'Title' }),
      jsonHandler(/\/\/api\/pid\/v1\/de\/common$/, { title: 'Titel' })
    ])
    const download = (await import('../src/download.js')).default
    await download(opt(dir))
    expect(readCatalog()).toEqual({
      sourceLanguage: 'en',
      strings: { title: { localizations: { de: unit('Titel'), en: unit('Title') } } },
      version: '1.0'
    })
  })

  it.each([
    ['--unpublished', { unpublished: true }],
    ['--overridden-only', { overriddenOnly: true }]
  ])('writes the catalog as a JSON object on the unpublished path (%s)', async (name, more) => {
    const fetchSim = createFetchSimulator([
      jsonHandler('/languages/', { en: { isReferenceLanguage: true }, de: {} }),
      jsonHandler('/stats/project/', { v1: { en: { common: { segmentsTranslated: 1 } }, de: { common: { segmentsTranslated: 1 } } } }),
      // raw: the /pull path asks for the comments too
      jsonHandler(/\/pull\/pid\/v1\/en\/common$/, { title: { value: 'Title', context: { text: 'The title' }, overrides: 'base' } }),
      jsonHandler(/\/pull\/pid\/v1\/de\/common$/, { title: { value: 'Titel', overrides: 'base' } })
    ])
    global.fetch = fetchSim
    const download = (await import('../src/download.js')).default
    await download(opt(dir, more))
    expect(fetchSim.mock.calls.some(([url]) => url.includes('/download/'))).toBe(false)
    expect(readCatalog()).toEqual({
      sourceLanguage: 'en',
      strings: { title: { comment: 'The title', localizations: { de: unit('Titel'), en: unit('Title') } } },
      version: '1.0'
    })
  })
})
