import { describe, it, expect } from 'vitest'
import convertToFlatFormat, { NEEDS_REVIEW_KEYS } from '../src/convertToFlatFormat.js'
import convertToDesiredFormat from '../src/convertToDesiredFormat.js'
import tmexchange from 'tmexchange'
import xlsx from '../src/vendor/xlsx/xlsx.mjs'

const jsonOpt = { format: 'json' }

describe('convertToFlatFormat', () => {
  it('should flatten a simple JSON object', async () => {
    const data = Buffer.from('{"a": {"b": 1}}')
    const result = await convertToFlatFormat(jsonOpt, data)
    expect(result).toEqual({ 'a.b': 1 })
  })

  it('should throw on invalid JSON', async () => {
    const data = Buffer.from('not json')
    await expect(convertToFlatFormat(jsonOpt, data)).rejects.toThrow()
  })

  describe('csv', () => {
    const csvOpt = { format: 'csv', referenceLanguage: 'en' }

    it('reads the reference column of a csv file', async () => {
      const text = '"key","en","de"\n"title","Hello","Hallo"\n"nested.bye","Goodbye","Tschüss"\n'
      expect(await convertToFlatFormat(csvOpt, Buffer.from(text))).toEqual({ title: 'Hello', 'nested.bye': 'Goodbye' })
    })

    it('reads a file with a byte order mark, CRLF line ends, quotes and a line break in a value', async () => {
      const text = '\ufeff"key","en"\r\n"title","Say ""hello"", world"\r\n"text","first line\nsecond line"\r\n"empty",""\r\n'
      expect(await convertToFlatFormat(csvOpt, Buffer.from(text))).toEqual({
        title: 'Say "hello", world',
        text: 'first line\nsecond line',
        empty: ''
      })
    })

    it('reads the column of the file\'s own language, and the reference column when the language is not known', async () => {
      const text = '"key","en","de"\n"title","Hello","Hallo"\n'
      expect(await convertToFlatFormat(csvOpt, Buffer.from(text), 'de')).toEqual({ title: 'Hallo' })
      expect(await convertToFlatFormat(csvOpt, Buffer.from(text), 'en')).toEqual({ title: 'Hello' })
      expect(await convertToFlatFormat(csvOpt, Buffer.from(text))).toEqual({ title: 'Hello' })
    })

    // 12.0.0 to 12.12.0 wrote the reference column empty
    it('reads the translation next to an empty reference column', async () => {
      const text = '\ufeff"key","en","de"\n"title","","Hallo"\n'
      expect(await convertToFlatFormat(csvOpt, Buffer.from(text), 'de')).toEqual({ title: 'Hallo' })
    })

    // read as an empty namespace, sync would remove every key of it
    it('rejects a file without the key column or without the column of its language', async () => {
      await expect(convertToFlatFormat(csvOpt, Buffer.from('key;en\ntitle;Hello\n'), 'en')).rejects.toThrow('The file has no "key" column (its columns: "key;en").')
      await expect(convertToFlatFormat(csvOpt, Buffer.from('"key","en"\n"title","Hello"\n'), 'de')).rejects.toThrow('The file has no "de" column (its columns: "key", "en").')
      await expect(convertToFlatFormat(csvOpt, Buffer.from('"key","de"\n"title","Hallo"\n'))).rejects.toThrow('The file has no "en" column (its columns: "key", "de").')
    })

    // an empty namespace leaves the export without a header
    it('reads an empty file and a file with its header only as an empty namespace', async () => {
      expect(await convertToFlatFormat(csvOpt, Buffer.from(''), 'de')).toEqual({})
      expect(await convertToFlatFormat(csvOpt, Buffer.from(await convertToDesiredFormat({ ...csvOpt, getNamespace: async () => ({ result: {} }) }, 'common', 'de', {})), 'de')).toEqual({})
      expect(await convertToFlatFormat(csvOpt, Buffer.from('"key","en","de"\n'), 'de')).toEqual({})
    })

    it('leaves out a row without a key', async () => {
      expect(await convertToFlatFormat(csvOpt, Buffer.from('"key","en"\n"","No key"\n"title","Hello"\n'))).toEqual({ title: 'Hello' })
    })

    it('rejects a file whose rows do not match its header', async () => {
      await expect(convertToFlatFormat(csvOpt, Buffer.from('"key","en"\n"title","Hello","one too many"\n'))).rejects.toThrow(/column header mismatch/)
    })

    it('reads back what the csv export writes', async () => {
      const data = { title: 'Hello', 'nested.bye': 'Good, "bye"\nfor now' }
      const exported = await convertToDesiredFormat({ ...csvOpt, getNamespace: async () => ({ result: data }) }, 'common', 'en', data)
      expect(await convertToFlatFormat(csvOpt, Buffer.from(exported))).toEqual(data)
      const german = { title: 'Hallo', 'nested.bye': 'Tschüss' }
      const exportedGerman = await convertToDesiredFormat({ ...csvOpt, getNamespace: async () => ({ result: data }) }, 'common', 'de', german)
      expect(await convertToFlatFormat(csvOpt, Buffer.from(exportedGerman), 'de')).toEqual(german)
    })
  })

  describe('xlsx', () => {
    const xlsxOpt = { format: 'xlsx', referenceLanguage: 'en' }
    const workbook = (rows) => {
      const wb = xlsx.utils.book_new()
      xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet(rows), 'common')
      return xlsx.write(wb, { type: 'buffer' })
    }

    it('reads the column of the file\'s own language, and the reference column when the language is not known', async () => {
      const buf = workbook([{ key: 'title', en: 'Hello', de: 'Hallo' }, { key: 'bye', en: '', de: 'Tschüss' }])
      expect(await convertToFlatFormat(xlsxOpt, buf, 'de')).toEqual({ title: 'Hallo', bye: 'Tschüss' })
      expect(await convertToFlatFormat(xlsxOpt, buf, 'en')).toEqual({ title: 'Hello', bye: '' })
      expect(await convertToFlatFormat(xlsxOpt, buf)).toEqual({ title: 'Hello', bye: '' })
    })

    it('rejects a workbook without the key column or without the column of its language', async () => {
      await expect(convertToFlatFormat(xlsxOpt, workbook([{ id: 'title', en: 'Hello' }]), 'en')).rejects.toThrow('The file has no "key" column (its columns: "id", "en").')
      await expect(convertToFlatFormat(xlsxOpt, workbook([{ key: 'title', en: 'Hello' }]), 'de')).rejects.toThrow('The file has no "de" column (its columns: "key", "en").')
    })

    it('reads an empty sheet as an empty namespace', async () => {
      expect(await convertToFlatFormat(xlsxOpt, workbook([]), 'de')).toEqual({})
    })

    it('rejects a sheet whose first row is not the header', async () => {
      const wb = xlsx.utils.book_new()
      xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet([[], ['key', 'en', 'de'], ['title', 'Hello', 'Hallo']]), 'common')
      await expect(convertToFlatFormat(xlsxOpt, xlsx.write(wb, { type: 'buffer' }), 'de')).rejects.toThrow('The file has no "key" column')
    })

    it('reads a cell typed as a number as its text', async () => {
      expect(await convertToFlatFormat(xlsxOpt, workbook([{ key: 'answer', en: 'forty-two', de: 42 }]), 'de')).toEqual({ answer: '42' })
    })
  })

  it('reads the segments of the file\'s own language from a tmx file', async () => {
    const tmxOpt = { format: 'tmx', referenceLanguage: 'en' }
    const tmx = Buffer.from(await tmexchange.js2tmx({ resources: { common: { title: { en: 'Hello', de: 'Hallo' } } }, sourceLanguage: 'en' }))
    expect(await convertToFlatFormat(tmxOpt, tmx, 'de')).toEqual({ title: 'Hallo' })
    expect(await convertToFlatFormat(tmxOpt, tmx, 'en')).toEqual({ title: 'Hello' })
    expect(await convertToFlatFormat(tmxOpt, tmx)).toEqual({ title: 'Hello' })
  })

  describe('tmx units without a group entry, as other tools write them', () => {
    const tmxOpt = { format: 'tmx', referenceLanguage: 'en' }
    const header = '<header creationtool="other" adminlang="en" datatype="PlainText" segtype="sentence" o-tmf="unknown" srclang="en"/>'
    const tu = (attributes, group, segments) => `<tu${attributes}>${group ? `<prop type="group">${group}</prop>` : ''}${
      Object.keys(segments).map((l) => `<tuv xml:lang="${l}"><seg>${segments[l]}</seg></tuv>`).join('')}</tu>`
    const tmx = (...units) => Buffer.from(`<tmx version="1.4b">${header}<body>${units.join('')}</body></tmx>`)

    it('are read by their tuid', async () => {
      const file = tmx(tu(' tuid="welcome"', null, { en: 'Welcome', de: 'Willkommen' }), tu(' tuid="bye"', null, { en: 'Goodbye', de: 'Tschüss' }))
      expect(await convertToFlatFormat(tmxOpt, file, 'en')).toEqual({ welcome: 'Welcome', bye: 'Goodbye' })
      expect(await convertToFlatFormat(tmxOpt, file, 'de')).toEqual({ welcome: 'Willkommen', bye: 'Tschüss' })
      expect(await convertToFlatFormat(tmxOpt, file)).toEqual({ welcome: 'Welcome', bye: 'Goodbye' })
    })

    it('are read by their source text when they have no tuid', async () => {
      const file = tmx(tu('', null, { en: 'Welcome', de: 'Willkommen' }))
      expect(await convertToFlatFormat(tmxOpt, file, 'de')).toEqual({ Welcome: 'Willkommen' })
    })

    it('are read next to the units of the first group', async () => {
      const file = tmx(tu(' tuid="welcome"', 'common', { en: 'Welcome' }), tu(' tuid="bye"', null, { en: 'Goodbye' }), tu(' tuid="other"', 'second', { en: 'Other' }))
      expect(await convertToFlatFormat(tmxOpt, file, 'en')).toEqual({ welcome: 'Welcome', bye: 'Goodbye' })
    })

    it('are rejected with the languages they have when none has a segment of the file\'s language', async () => {
      const file = tmx(tu(' tuid="welcome"', null, { en: 'Welcome', fr: 'Bienvenue' }))
      await expect(convertToFlatFormat(tmxOpt, file, 'de')).rejects.toThrow('The file has no "de" segments (its languages: "en", "fr").')
    })

    // the parser hands over a segment with inline elements as an object, not as its text
    it('stay units when their segments carry inline elements, and the units of a group after them are read', async () => {
      const file = tmx(
        tu(' tuid="marked"', null, { en: 'Plain', de: 'Mit <ph x="1"/> Platzhalter' }),
        tu(' tuid="allMarked"', null, { fr: '<bpt i="1"/>Gras<ept i="1"/>', de: 'Fett <ph x="2"/>' }),
        tu(' tuid="welcome"', 'common', { en: 'Welcome', de: 'Willkommen' })
      )
      expect(await convertToFlatFormat(tmxOpt, file, 'en')).toEqual({ marked: 'Plain', allMarked: undefined, welcome: 'Welcome' })
    })
  })

  // tmexchange 2.0.7: unit ids and group names from the file never reach the built-ins
  it('reads a tmx unit named constructor and leaves out one named __proto__, writing nothing onto the built-ins', async () => {
    const header = '<header creationtool="other" adminlang="en" datatype="PlainText" segtype="sentence" o-tmf="unknown" srclang="en"/>'
    const unit = (tuid, group) => `<tu tuid="${tuid}"><prop type="group">${group}</prop><tuv xml:lang="en"><seg>${tuid} en</seg></tuv><tuv xml:lang="de"><seg>${tuid} de</seg></tuv></tu>`
    const file = Buffer.from(`<tmx version="1.4b">${header}<body>${unit('__proto__', 'common')}${unit('constructor', 'common')}${unit('title', 'common')}</body></tmx>`)
    expect(await convertToFlatFormat({ format: 'tmx', referenceLanguage: 'en' }, file, 'de')).toEqual({ constructor: 'constructor de', title: 'title de' })
    expect([({}).en, ({}).de, Object.en, Object.de]).toEqual([undefined, undefined, undefined, undefined])
  })

  // sent as it is, the object the parser hands over would become the text of the key
  it('rejects a tmx segment with inline elements in the language it reads, with or without a group entry', async () => {
    const tmxOpt = { format: 'tmx', referenceLanguage: 'en' }
    const header = '<header creationtool="other" adminlang="en" datatype="PlainText" segtype="sentence" o-tmf="unknown" srclang="en"/>'
    const unit = (group) => `<tu tuid="marked">${group}<tuv xml:lang="en"><seg>Plain</seg></tuv><tuv xml:lang="de"><seg>Mit <ph x="1"/> Platzhalter</seg></tuv></tu>`
    for (const group of ['', '<prop type="group">common</prop>']) {
      const file = Buffer.from(`<tmx version="1.4b">${header}<body>${unit(group)}</body></tmx>`)
      expect(await convertToFlatFormat(tmxOpt, file, 'en')).toEqual({ marked: 'Plain' })
      await expect(convertToFlatFormat(tmxOpt, file, 'de')).rejects.toThrow('The "de" segment of the unit "marked" has inline elements; only plain text is read.')
    }
  })

  // read as a namespace without texts, sync would remove every key of it
  it('rejects a tmx file that has units but none with a segment of its language', async () => {
    const tmxOpt = { format: 'tmx', referenceLanguage: 'en' }
    const tmx = Buffer.from(await tmexchange.js2tmx({ resources: { common: { title: { en: 'Hello', 'de-DE': 'Hallo' } } }, sourceLanguage: 'en' }))
    await expect(convertToFlatFormat(tmxOpt, tmx, 'de')).rejects.toThrow('The file has no "de" segments (its languages: "en", "de-DE").')
    const empty = Buffer.from(await tmexchange.js2tmx({ resources: { common: {} }, sourceLanguage: 'en' }))
    expect(await convertToFlatFormat(tmxOpt, empty, 'de')).toEqual({})
  })

  it('should flatten xliff 1.2 inline elements (Angular) to token strings', async () => {
    const xlf = `<xliff xmlns="urn:oasis:names:tc:xliff:document:1.2" version="1.2">
  <file original="ng2.template" datatype="html" source-language="en" target-language="de">
    <body>
      <trans-unit id="welcome" datatype="html">
        <source>Welcome (<x id="INTERPOLATION" equiv-text="{{ count }}"/>)</source>
        <target>Willkommen (<x id="INTERPOLATION" equiv-text="{{ count }}"/>)</target>
      </trans-unit>
    </body>
  </file>
</xliff>`
    const result = await convertToFlatFormat({ format: 'xliff12', referenceLanguage: 'en' }, Buffer.from(xlf), 'de')
    expect(result).toEqual({ welcome: 'Willkommen (<x id="INTERPOLATION" equiv-text="{{ count }}"/>)' })
  })

  it('should parse xliff 2.2 files via the xliff22 format', async () => {
    const xlf = `<xliff xmlns="urn:oasis:names:tc:xliff:document:2.2" version="2.2" srcLang="en" trgLang="de">
  <file id="translations">
    <unit id="welcome">
      <segment>
        <source>Welcome <ph id="INTERPOLATION" equiv-text="{{ count }}"/></source>
        <target>Willkommen <ph id="INTERPOLATION" equiv-text="{{ count }}"/></target>
      </segment>
    </unit>
  </file>
</xliff>`
    const result = await convertToFlatFormat({ format: 'xliff22', referenceLanguage: 'en' }, Buffer.from(xlf), 'de')
    expect(result).toEqual({ welcome: 'Willkommen <ph id="INTERPOLATION" equiv-text="{{ count }}"/>' })
  })

  it('should parse fluent messages with attributes only and term arguments', async () => {
    const ftl = [
      'login-input =',
      '    .placeholder = email@example.com',
      'hint = Type { login-input.placeholder } into { -brand(case: "accusative") }',
      'answer = { NUMBER(42, minimumFractionDigits: 2) }',
      ''
    ].join('\n')
    const result = await convertToFlatFormat({ format: 'fluent' }, Buffer.from(ftl), 'en')
    expect(result).toEqual({
      'login-input.placeholder': 'email@example.com',
      hint: 'Type { login-input.placeholder } into { -brand(case: "accusative") }',
      answer: '{ NUMBER(42, minimumFractionDigits: 2) }'
    })
  })

  // gettext tells entries apart by (msgctxt, msgid): the key joins both with U+0004, so
  // "Open" in a menu and "Open" for a door no longer merge into one key
  it('keeps .po entries that differ only by their msgctxt apart, as plain values', async () => {
    const po = Buffer.from([
      'msgid ""', 'msgstr ""', '"Content-Type: text/plain; charset=UTF-8\\n"', '',
      'msgctxt "menu"', 'msgid "Open"', 'msgstr "Öffnen"', '',
      'msgid "Open"', 'msgstr "Öffnen (ohne)"', '',
      'msgctxt "door state"', 'msgid "Open"', 'msgstr "Offen"', ''
    ].join('\n'))
    const result = await convertToFlatFormat({ format: 'po' }, po)
    // plain strings: only sync adds the msgctxt as context (to keys it creates), migrate sends none
    expect(result).toEqual({ Open: 'Öffnen (ohne)', 'Open\u0004menu': 'Öffnen', 'Open\u0004door state': 'Offen' })
  })

  // gettext-converter 1.4.1 left out a msgid named constructor or prototype, 1.4.2 keeps it (2026-12-03): a sync that
  // does not read it removes the key from the project
  it('reads .po entries named constructor or prototype, with their fuzzy mark, and still leaves out __proto__', async () => {
    const po = Buffer.from([
      'msgid ""', 'msgstr ""', '"Content-Type: text/plain; charset=UTF-8\\n"', '',
      'msgid "constructor"', 'msgstr "Konstruktor"', '',
      '#, fuzzy', 'msgid "prototype"', 'msgstr "Prototyp"', '',
      'msgid "__proto__"', 'msgstr "never"', '',
      'msgid "title"', 'msgstr "Titel"', ''
    ].join('\n'))
    for (const format of ['po', 'po_i18next']) {
      const result = await convertToFlatFormat({ format }, po, 'de')
      expect(result).toEqual({ constructor: 'Konstruktor', prototype: 'Prototyp', title: 'Titel' })
      expect(result[NEEDS_REVIEW_KEYS]).toEqual(new Set(['prototype']))
    }
    expect(({}).never).toBeUndefined()
  })

  // android-string-resource 2.5.0 threw on a <string> named like a property every object has, 2.5.1 reads it
  // (2026-12-03): "valueOf.indexOf is not a function"
  it('reads android strings named toString, constructor or valueOf', async () => {
    const xml = '<resources>\n  <string name="toString">Text</string> <!-- the comment -->\n  <string name="constructor">Konstruktor</string>\n  <string name="valueOf" translatable="false">Wert</string>\n  <string name="title">Titel</string>\n</resources>\n'
    expect(await convertToFlatFormat({ format: 'android' }, Buffer.from(xml), 'de')).toEqual({
      toString: { value: 'Text', context: { text: 'the comment' } },
      constructor: { value: 'Konstruktor' },
      valueOf: { value: 'Wert' },
      title: { value: 'Titel' }
    })
    // what a sync reads: the strings marked translatable="false" stay out of the project
    expect(await convertToFlatFormat({ format: 'android', skipUntranslatable: true }, Buffer.from(xml), 'de')).toEqual({
      toString: { value: 'Text', context: { text: 'the comment' } },
      constructor: { value: 'Konstruktor' },
      title: { value: 'Titel' }
    })
  })

  // android-string-resource up to 2.5.1 read a plural item up to its first tag, and wrote an unescaped apostrophe
  // next to a placeholder tag, which aapt2 refuses (2026-12-27)
  it('reads and writes android texts with tags whole', async () => {
    const xml = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<resources xmlns:xliff="urn:oasis:names:tc:xliff:document:1.2">',
      '  <string name="open">Can\\\'t open <xliff:g id="n">%1$s</xliff:g>, été</string>',
      '  <plurals name="del">',
      '    <item quantity="one">Delete <xliff:g id="n">%1$d</xliff:g> message?</item>',
      '    <item quantity="other"><b>%1$d</b> messages</item>',
      '  </plurals>',
      '</resources>'
    ].join('\n')
    const flat = await convertToFlatFormat({ format: 'android' }, Buffer.from(xml), 'en')
    expect(flat).toEqual({
      open: { value: 'Can\'t open <xliff:g id="n">%1$s</xliff:g>, été' },
      'del.one': { value: 'Delete <xliff:g id="n">%1$d</xliff:g> message?' },
      'del.other': { value: '<b>%1$d</b> messages' }
    })
    const values = Object.fromEntries(Object.entries(flat).map(([key, { value }]) => [key, value]))
    expect(await convertToDesiredFormat({ format: 'android' }, 'ns', 'en', values)).toBe(xml)
  })
})
