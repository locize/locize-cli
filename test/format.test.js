import { describe, it, expect, vi, afterEach } from 'vitest'
import colors from 'colors'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import tmexchange from 'tmexchange'
import format from '../src/format.js'

const esc = String.fromCharCode(27)
const markers = { 31: '-', 32: '+', 90: ' ' }
const asDiffLine = (line) => {
  const reset = `${esc}[39m`
  if (!line.startsWith(`${esc}[`) || !line.endsWith(reset)) return line
  const open = line.indexOf('m')
  const marker = markers[line.slice(2, open)]
  if (!marker) return line
  return marker + line.slice(open + 1, -reset.length)
}

const writeFixture = (contents) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-format-'))
  fs.mkdirSync(path.join(dir, 'en'))
  fs.writeFileSync(path.join(dir, 'en', 'common.json'), contents)
  return dir
}

describe('format', () => {
  afterEach(() => vi.restoreAllMocks())
  it('throws if format is invalid', async () => {
    await expect(format({ format: 'not-a-real-format', fileOrDirectory: __filename })).rejects.toThrow('not-a-real-format is not a valid format!')
  })

  it('prints a line diff when reformatting a text file', async () => {
    const logs = []
    vi.spyOn(console, 'log').mockImplementation((...args) => logs.push(args.join(' ')))
    const dir = writeFixture('{\n    "a.key": "Ay"\n}\n')
    await expect(format({ format: 'json', referenceLanguage: 'en', fileOrDirectory: dir })).resolves.toBeUndefined()
    expect(logs.some((l) => l.includes('"a.key": "Ay"'))).toBe(true)
    expect(logs.some((l) => l.includes('"key": "Ay"'))).toBe(true)
    expect(logs.some((l) => l.includes('reformatting'))).toBe(true)
    expect(fs.readFileSync(path.join(dir, 'en', 'common.json'), 'utf8'))
      .toBe('{\n  "a": {\n    "key": "Ay"\n  }\n}\n')

    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('warns when formatting keys that cannot be represented in nested JSON', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dir = writeFixture('{"button":"Save","button.tooltip":"Save changes","Saved.":"Saved"}')
    try {
      await format({ format: 'json', referenceLanguage: 'en', fileOrDirectory: dir })
      expect(warn).toHaveBeenCalledOnce()
      expect(warn.mock.calls[0][0]).toContain('loses 2 keys: "Saved.", "button.tooltip" (below "button")')
      expect(JSON.parse(fs.readFileSync(path.join(dir, 'en', 'common.json'), 'utf8'))).toEqual({ Saved: [], button: 'Save' })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('renders the diff one line per change, red before green', async () => {
    const logs = []
    vi.spyOn(console, 'log').mockImplementation((...args) => logs.push(args.join(' ')))
    const wasEnabled = colors.enabled
    colors.enable()
    const dir = writeFixture('{\n    "a.key": "Ay",\n    "b.key": "Bee"\n}\n')
    try {
      await format({ format: 'json', referenceLanguage: 'en', fileOrDirectory: dir })
    } finally {
      if (!wasEnabled) colors.disable()
      fs.rmSync(dir, { recursive: true, force: true })
    }
    const rendered = logs.slice(0, logs.findIndex((l) => l.includes('reformatting')))
    expect(rendered.map(asDiffLine)).toEqual([
      ' {',
      '+  "a": {',
      '-    "a.key": "Ay",',
      '+    "key": "Ay"',
      '+  },',
      '+  "b": {',
      '-    "b.key": "Bee"',
      '+    "key": "Bee"',
      '+  }',
      ' }',
      ' '
    ])
  })

  it('reformats a csv file', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-format-'))
    fs.mkdirSync(path.join(dir, 'en'))
    const file = path.join(dir, 'en', 'common.csv')
    try {
      fs.writeFileSync(file, 'key,en\nwelcome,Welcome\nbye,"Good, bye"\n')
      await expect(format({ format: 'csv', referenceLanguage: 'en', fileOrDirectory: dir })).resolves.toBeUndefined()
      expect(fs.readFileSync(file, 'utf8')).toBe('\ufeff"key","en"\n"bye","Good, bye"\n"welcome","Welcome"\n')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('keeps the texts of a target-language csv file and takes the reference texts from the reference file', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-format-'))
    fs.mkdirSync(path.join(dir, 'en'))
    fs.mkdirSync(path.join(dir, 'de'))
    try {
      fs.writeFileSync(path.join(dir, 'en', 'common.csv'), 'key,en\nwelcome,Welcome\n')
      fs.writeFileSync(path.join(dir, 'de', 'common.csv'), 'key,en,de\nwelcome,,Willkommen\n')
      await expect(format({ format: 'csv', referenceLanguage: 'en', fileOrDirectory: dir })).resolves.toBeUndefined()
      expect(fs.readFileSync(path.join(dir, 'de', 'common.csv'), 'utf8')).toBe('\ufeff"key","en","de"\n"welcome","Welcome","Willkommen"\n')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  // the reference texts of a tmx come from the local reference file: a unit without one is left out
  it('keeps the units of a tmx file', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-format-'))
    fs.mkdirSync(path.join(dir, 'en'))
    const file = path.join(dir, 'en', 'common.tmx')
    try {
      fs.writeFileSync(file, await tmexchange.js2tmx({ resources: { common: { welcome: { en: 'Welcome' } } }, sourceLanguage: 'en' }))
      await expect(format({ format: 'tmx', referenceLanguage: 'en', fileOrDirectory: dir })).resolves.toBeUndefined()
      expect(fs.readFileSync(file, 'utf8')).toContain('<seg>Welcome</seg>')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('reads a tmx file whose units have no group entry and writes it with one', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-format-'))
    fs.mkdirSync(path.join(dir, 'en'))
    const file = path.join(dir, 'en', 'common.tmx')
    try {
      fs.writeFileSync(file, '<tmx version="1.4b"><header creationtool="other" adminlang="en" datatype="PlainText" segtype="sentence" o-tmf="unknown" srclang="en"/>' +
        '<body><tu tuid="welcome"><tuv xml:lang="en"><seg>Welcome</seg></tuv></tu></body></tmx>')
      await expect(format({ format: 'tmx', referenceLanguage: 'en', fileOrDirectory: dir })).resolves.toBeUndefined()
      const written = fs.readFileSync(file, 'utf8')
      expect(written).toContain('<tu tuid="welcome">')
      expect(written).toContain('<prop type="group">common</prop>')
      expect(written).toContain('<seg>Welcome</seg>')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('skips the diff for an already formatted file', async () => {
    const logs = []
    vi.spyOn(console, 'log').mockImplementation((...args) => logs.push(args.join(' ')))
    const dir = writeFixture('{\n  "a": {\n    "key": "Ay"\n  }\n}\n')
    await expect(format({ format: 'json', referenceLanguage: 'en', fileOrDirectory: dir })).resolves.toBeUndefined()
    expect(logs.some((l) => l.includes('unchanged'))).toBe(true)
    expect(logs.some((l) => l.includes('reformatting'))).toBe(false)
    fs.rmSync(dir, { recursive: true, force: true })
  })
})
