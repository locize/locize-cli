import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import yaml from 'yaml'
import colors from 'colors'
import xlsx from '../src/vendor/xlsx/xlsx.mjs'
import convertToDesiredFormat from '../src/convertToDesiredFormat.js'
import { createFetchSimulator, jsonHandler } from './helpers/fetchSimulator.js'

describe('convertToDesiredFormat', () => {
  it('converts flat JSON to pretty JSON string', async () => {
    const opt = { format: 'json' }
    const namespace = 'common'
    const lng = 'en'
    const data = { 'hello.world': 'test', foo: 'bar' }
    const result = await convertToDesiredFormat(opt, namespace, lng, data)
    expect(result).toBe(
      `{
  "hello": {
    "world": "test"
  },
  "foo": "bar"
}`
    )
  })

  const warnings = (warn) => warn.mock.calls.map(([message]) => colors.strip(message))

  it.each(['json', 'nested'])('warns about the keys %s loses, without changing the output', async (format) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const data = { button: 'Button', 'button.tooltip': 'Tooltip', 'Saved.': 'Saved', 'errors..required': 'Required', 'offset.-1': 'Offset', 'size.1e3': 'Size', 'menu.title': 'Title' }
      const result = await convertToDesiredFormat({ format }, 'common', 'en', data)
      expect(JSON.parse(result)).toEqual({ button: 'Button', Saved: [], errors: [], offset: [], size: [], menu: { title: 'Title' } })
      expect(warnings(warn)).toEqual([
        `Warning: the ${format} export of namespace "common" loses 5 keys: "button.tooltip" (below "button"), "Saved.", "errors..required", "offset.-1", "size.1e3". Use --format flat to keep them.`
      ])
    } finally {
      warn.mockRestore()
    }
  })

  it('keeps natural-language keys whole in json only', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const data = { 'Saved successfully.': 'Saved', 'Loading...please wait': 'Loading', 'step. 1': 'Step' }
      expect(JSON.parse(await convertToDesiredFormat({ format: 'json' }, 'common', 'en', data))).toEqual(data)
      expect(warn).not.toHaveBeenCalled()
      await convertToDesiredFormat({ format: 'nested' }, 'common', 'en', data)
      expect(warnings(warn)).toEqual([
        'Warning: the nested export of namespace "common" loses 3 keys: "Saved successfully.", "Loading...please wait", "step. 1". Use --format flat to keep them.'
      ])
    } finally {
      warn.mockRestore()
    }
  })

  it('does not warn when every value survives', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      // a trailing-dot key below a string value keeps its dot once the key has three segments
      const kept = await convertToDesiredFormat({ format: 'nested' }, 'common', 'en', { 'msg.Saved': 'Saved', 'msg.Saved.': 'Saved dot' })
      expect(JSON.parse(kept)).toEqual({ msg: { Saved: 'Saved', 'Saved.': 'Saved dot' } })
      // unflatten throws on this mix, so the namespace stays flat
      const flat = await convertToDesiredFormat({ format: 'nested' }, 'common', 'en', { a: 'A', 'a.b.c.d.': 'X' })
      expect(JSON.parse(flat)).toEqual({ a: 'A', 'a.b.c.d.': 'X' })
      await convertToDesiredFormat({ format: 'nested' }, 'common', 'en', { 'menu.title': 'T', 'menu.close': 'C', 'list.0': 'a', '.leading': 'L' })
      // `flat` keeps an empty object or array in the input as a value
      const empty = await convertToDesiredFormat({ format: 'nested' }, 'common', 'en', { group: {}, list: [], title: 'T' })
      expect(JSON.parse(empty)).toEqual({ group: {}, list: [], title: 'T' })
      await convertToDesiredFormat({ format: 'flat' }, 'common', 'en', { button: 'Button', 'button.tooltip': 'Tooltip', 'Saved.': 'Saved' })
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('reports a key once per namespace in one run, not again for every language', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const opt = { format: 'nested' }
      await convertToDesiredFormat(opt, 'common', 'en', { button: 'Button', 'button.tooltip': 'Tooltip' })
      await convertToDesiredFormat(opt, 'common', 'de', { button: 'Knopf', 'button.tooltip': 'Hinweis' })
      expect(warn).toHaveBeenCalledOnce()
      await convertToDesiredFormat(opt, 'common', 'fr', { button: 'Bouton', 'button.tooltip': 'Info', 'Saved.': 'Enregistré' })
      await convertToDesiredFormat(opt, 'other', 'en', { button: 'Button', 'button.tooltip': 'Tooltip' })
      expect(warnings(warn).slice(1)).toEqual([
        'Warning: the nested export of namespace "common" loses 1 key: "Saved.". Use --format flat to keep it.',
        'Warning: the nested export of namespace "other" loses 1 key: "button.tooltip" (below "button"). Use --format flat to keep it.'
      ])
      warn.mockClear()

      // a new run (another opt) reports again
      await convertToDesiredFormat({ format: 'nested' }, 'common', 'en', { button: 'Button', 'button.tooltip': 'Tooltip' })
      expect(warn).toHaveBeenCalledOnce()
    } finally {
      warn.mockRestore()
    }
  })

  it('lists at most ten keys in one warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const data = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`Step ${i + 1}.`, 'x']))
      await convertToDesiredFormat({ format: 'nested' }, 'common', 'en', data)
      expect(warnings(warn)[0]).toContain('loses 12 keys: "Step 1."')
      expect(warnings(warn)[0]).toContain('"Step 10.", and 2 more. Use --format flat')
      expect(warnings(warn)[0]).not.toContain('Step 11.')
    } finally {
      warn.mockRestore()
    }
  })

  it.each(['yaml-nested', 'yml-nested', 'yaml-rails', 'yml-rails', 'yaml-rails-ns', 'yml-rails-ns'])('warns about the keys %s loses and points to its flat format', async (format) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const unwrap = (result) => {
      const parsed = yaml.parse(result)
      if (format.endsWith('-rails-ns')) return parsed.en.common
      if (format.endsWith('-rails')) return parsed.en
      return parsed
    }
    try {
      // a direct parent keeps the namespace flat, nothing is lost
      const conflicting = { button: 'Button', 'button.tooltip': 'Tooltip', 'Saved.': 'Saved' }
      expect(unwrap(await convertToDesiredFormat({ format }, 'common', 'en', conflicting))).toEqual(conflicting)
      expect(warn).not.toHaveBeenCalled()

      const result = await convertToDesiredFormat({ format }, 'common', 'en', { a: 'Parent', 'a.b.c': 'Child', 'Saved.': 'Saved' })
      expect(unwrap(result)).toEqual({ a: 'Parent', Saved: [] })
      expect(warnings(warn)).toEqual([
        `Warning: the ${format} export of namespace "common" loses 2 keys: "a.b.c" (below "a"), "Saved.". Use --format ${format.split('-')[0]} to keep them.`
      ])
    } finally {
      warn.mockRestore()
    }
  })

  it.each(['yaml', 'yml'])('keeps problematic keys without warnings in flat %s', async (format) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const data = { a: 'Parent', 'a.b.c': 'Child', 'Saved.': 'Saved' }
      const result = await convertToDesiredFormat({ format }, 'common', 'en', data)
      expect(yaml.parse(result)).toEqual(data)
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('does not warn laravel about keys it writes as PHP array keys', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const result = await convertToDesiredFormat({ format: 'laravel' }, 'common', 'en', { 'offset.-1': 'Offset', 'Saved.': 'Saved' })
      expect(result).toContain("'-1' => 'Offset'")
      expect(result).toContain("'' => 'Saved'")
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it.each([['laravel', "'button' => 'Button'"], ['fluent', 'button = Button']])('warns about the keys %s loses and asks to rename them', async (format, kept) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const result = await convertToDesiredFormat({ format }, 'common', 'en', { button: 'Button', 'button.tooltip': 'Tooltip' })
      expect(result).toContain(kept)
      expect(result).not.toContain('Tooltip')
      expect(warnings(warn)).toEqual([
        `Warning: the ${format} export of namespace "common" loses 1 key: "button.tooltip" (below "button"). Rename it to keep it.`
      ])
    } finally {
      warn.mockRestore()
    }
  })

  it('restores inline-element tokens as real elements in xliff 1.2 exports', async () => {
    const opt = {
      format: 'xliff12',
      referenceLanguage: 'en',
      getNamespace: async () => ({ result: { welcome: 'Welcome (<x id="INTERPOLATION" equiv-text="{{ count }}"/>)' } })
    }
    const data = { welcome: 'Willkommen (<x id="INTERPOLATION" equiv-text="{{ count }}"/>)' }
    const result = await convertToDesiredFormat(opt, 'ng2.template', 'de', data)
    expect(result).toContain('<source>Welcome (')
    expect(result).toContain('<target>Willkommen (')
    expect(result.match(/<x id="INTERPOLATION" equiv-text="{{ count }}"\/>/g)).toHaveLength(2)
    expect(result).not.toContain('&lt;x')
  })

  it('exports xliff 2.1 and 2.2 with the matching version attribute', async () => {
    const opt = {
      referenceLanguage: 'en',
      getNamespace: async () => ({ result: { welcome: 'Welcome' } })
    }
    const data = { welcome: 'Willkommen' }
    const res21 = await convertToDesiredFormat({ ...opt, format: 'xliff21' }, 'ns', 'de', data)
    expect(res21).toContain('version="2.1"')
    expect(res21).toContain('<source>Welcome</source>')
    const res22 = await convertToDesiredFormat({ ...opt, format: 'xlf22' }, 'ns', 'de', data)
    expect(res22).toContain('version="2.2"')
    const res20 = await convertToDesiredFormat({ ...opt, format: 'xliff2' }, 'ns', 'de', data)
    expect(res20).toContain('version="2.0"')
  })

  // download and sync set no opt.getNamespace: the reference texts then come from getRemoteNamespace, which answers
  // { result, lastModified }, not the bare key/value map
  describe('reference texts pulled by getRemoteNamespace', () => {
    let origFetch
    beforeEach(() => {
      origFetch = global.fetch
      global.fetch = createFetchSimulator([jsonHandler('/pid/v1/en/common', { welcome: 'Welcome', nested: { bye: 'Goodbye' } })])
    })
    afterEach(() => {
      global.fetch = origFetch
    })

    const remoteOpt = (format, more) => ({ apiEndpoint: 'http://api', projectId: 'pid', version: 'v1', referenceLanguage: 'en', format, ...more })
    const data = { welcome: 'Willkommen', 'nested.bye': 'Tschüss' }

    it.each([['published', {}], ['unpublished', { unpublished: true, apiKey: 'key' }]])('fills the reference column of a csv export (%s)', async (name, more) => {
      const result = await convertToDesiredFormat(remoteOpt('csv', more), 'common', 'de', data)
      expect(result).toBe('\ufeff"key","en","de"\n"welcome","Welcome","Willkommen"\n"nested.bye","Goodbye","Tschüss"')
    })

    it('fills the reference column of an xlsx export', async () => {
      const buf = await convertToDesiredFormat(remoteOpt('xlsx'), 'common', 'de', data)
      const wb = xlsx.read(buf, { type: 'buffer' })
      expect(xlsx.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]])).toEqual([
        { key: 'welcome', en: 'Welcome', de: 'Willkommen' },
        { key: 'nested.bye', en: 'Goodbye', de: 'Tschüss' }
      ])
    })

    it.each(['xliff12', 'xliff2'])('writes the reference texts as the source of an %s export', async (format) => {
      const result = await convertToDesiredFormat(remoteOpt(format), 'common', 'de', data)
      expect(result).toContain('<source>Welcome</source>')
      expect(result).toContain('<source>Goodbye</source>')
      expect(result).toContain('<target>Tschüss</target>')
    })

    it('keeps the units of a tmx export', async () => {
      const result = await convertToDesiredFormat(remoteOpt('tmx'), 'common', 'de', data)
      expect(result).toContain('<seg>Welcome</seg>')
      expect(result).toContain('<seg>Willkommen</seg>')
      expect(result).toContain('<seg>Goodbye</seg>')
      expect(result).toContain('<seg>Tschüss</seg>')
    })
  })

  // a key named like a built-in object property has no reference text unless the reference really has that key
  describe('keys named like built-in object properties', () => {
    const data = { constructor: 'Konstruktor', toString: 'Als Text', title: 'Titel' }
    const builtinOpt = (format, ref) => ({ format, referenceLanguage: 'en', getNamespace: async () => ({ result: ref }) })

    it('get an empty reference cell in csv and xlsx when the reference lacks them', async () => {
      const csvText = await convertToDesiredFormat(builtinOpt('csv', { title: 'Title' }), 'common', 'de', data)
      expect(csvText).toBe('\ufeff"key","en","de"\n"constructor","","Konstruktor"\n"toString","","Als Text"\n"title","Title","Titel"')
      const wb = xlsx.read(await convertToDesiredFormat(builtinOpt('xlsx', { title: 'Title' }), 'common', 'de', data), { type: 'buffer' })
      expect(xlsx.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]])).toEqual([
        { key: 'constructor', en: '', de: 'Konstruktor' },
        { key: 'toString', en: '', de: 'Als Text' },
        { key: 'title', en: 'Title', de: 'Titel' }
      ])
    })

    it('are left out of a tmx export when the reference lacks them, as any key without a reference text', async () => {
      const result = await convertToDesiredFormat(builtinOpt('tmx', { title: 'Title' }), 'common', 'de', data)
      expect(result).toContain('<seg>Titel</seg>')
      expect(result).not.toContain('Konstruktor')
    })

    it.each(['xliff12', 'xliff2'])('get no source or target from the built-ins in an %s export', async (format) => {
      const missingInReference = await convertToDesiredFormat(builtinOpt(format, { title: 'Title' }), 'common', 'de', data)
      expect(missingInReference).toContain('<target>Konstruktor</target>')
      // a built-in taken for the text leaves an element with a line break and nothing else in it
      expect(missingInReference).not.toMatch(/<(source|target)>\s*\n/)
      const missingInTarget = await convertToDesiredFormat(builtinOpt(format, { constructor: 'Constructor', toString: 'As text', title: 'Title' }), 'common', 'de', { title: 'Titel' })
      expect(missingInTarget).toContain('<source>Constructor</source>')
      expect(missingInTarget).not.toMatch(/<(source|target)>\s*\n/)
    })

    it('keep their reference text when the reference has them', async () => {
      const ref = { constructor: 'Constructor', toString: 'As text', title: 'Title' }
      expect(await convertToDesiredFormat(builtinOpt('csv', ref), 'common', 'de', data))
        .toBe('\ufeff"key","en","de"\n"constructor","Constructor","Konstruktor"\n"toString","As text","Als Text"\n"title","Title","Titel"')
      const tmx = await convertToDesiredFormat(builtinOpt('tmx', ref), 'common', 'de', data)
      expect(tmx).toContain('<seg>Constructor</seg>')
      expect(tmx).toContain('<seg>Konstruktor</seg>')
    })
  })

  // --overridden-only pulls a language's own overrides: the reference text of such a key is wanted whether the
  // reference language overrides that key or not
  describe('reference texts with overriddenOnly', () => {
    let origFetch
    beforeEach(() => {
      origFetch = global.fetch
      global.fetch = createFetchSimulator([jsonHandler('/pull/pid/v1/en/common', {
        both: { value: 'Both', overrides: 'Both of the parent' },
        referenceOnly: { value: 'Reference only', overrides: 'NOT_EXISTING_ON_PARENT' },
        targetOnly: { value: 'Target only' },
        neither: { value: 'Neither' },
        nav: { home: { value: 'Home' }, back: { value: 'Back' } }
      })])
    })
    afterEach(() => {
      global.fetch = origFetch
    })

    const overriddenOpt = (format) => ({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', version: 'v1', referenceLanguage: 'en', unpublished: true, overriddenOnly: true, format })
    const data = { both: 'Beide', targetOnly: 'Nur Ziel', 'nav.home': 'Start' }

    it('fills the reference column of csv and xlsx for a key only the language overrides', async () => {
      expect(await convertToDesiredFormat(overriddenOpt('csv'), 'common', 'de', data))
        .toBe('\ufeff"key","en","de"\n"both","Both","Beide"\n"targetOnly","Target only","Nur Ziel"\n"nav.home","Home","Start"')
      const wb = xlsx.read(await convertToDesiredFormat(overriddenOpt('xlsx'), 'common', 'de', data), { type: 'buffer' })
      expect(xlsx.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]])).toEqual([
        { key: 'both', en: 'Both', de: 'Beide' },
        { key: 'targetOnly', en: 'Target only', de: 'Nur Ziel' },
        { key: 'nav.home', en: 'Home', de: 'Start' }
      ])
    })

    it('keeps the tmx unit of a key only the language overrides', async () => {
      const result = await convertToDesiredFormat(overriddenOpt('tmx'), 'common', 'de', data)
      expect(result).toContain('<seg>Target only</seg>')
      expect(result).toContain('<seg>Nur Ziel</seg>')
      expect(result).toContain('<seg>Home</seg>')
      expect(result).not.toContain('Neither')
      expect(result).not.toContain('Reference only')
      expect(result).not.toContain('Back')
    })

    it('writes the source of a key only the language overrides into xliff, next to the keys the reference overrides', async () => {
      const result = await convertToDesiredFormat(overriddenOpt('xliff2'), 'common', 'de', data)
      expect(result).toContain('<source>Target only</source>')
      expect(result).toContain('<target>Nur Ziel</target>')
      expect(result).toContain('<source>Reference only</source>')
      expect(result).toContain('<source>Home</source>')
      expect(result).not.toContain('Neither')
      expect(result).not.toContain('Back')
    })
  })

  it('leaves empty values out of a fluent export', async () => {
    const data = { title: 'Title', empty: '', missing: null }
    const result = await convertToDesiredFormat({ format: 'fluent' }, 'common', 'en', data)
    expect(result).toBe('title = Title\n\n')
  })

  it('exports a fluent message with attributes only', async () => {
    const data = { 'login-input.val': '', 'login-input.placeholder': 'email@example.com' }
    const result = await convertToDesiredFormat({ format: 'fluent' }, 'common', 'en', data)
    expect(result).toBe('login-input =\n  .placeholder = email@example.com\n\n')
  })

  it('writes a key with U+0004 back as msgctxt in .po', async () => {
    const result = await convertToDesiredFormat({ format: 'po' }, 'common', 'de', { Open: 'Öffnen (ohne)', 'Open\u0004menu': 'Öffnen' })
    expect(result).toContain('msgctxt "menu"\nmsgid "Open"\nmsgstr "Öffnen"')
    expect(result).toContain('msgid "Open"\nmsgstr "Öffnen (ohne)"')
    expect(result).not.toContain('\u0004')
  })
})
