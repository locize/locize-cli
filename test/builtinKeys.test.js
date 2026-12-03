import { describe, it, expect } from 'vitest'
import gettextConv from 'gettext-converter'
import asr from 'android-string-resource'
import { po2i18next, asr2js } from '../src/builtinKeys.js'

// gettext-converter leaves out a msgid named constructor or prototype, and android-string-resource throws on a <string>
// named like a property every object has (toString, constructor, valueOf, ...): src/builtinKeys.js keeps them
// (2026-12-03)
const builtinNames = Object.getOwnPropertyNames(Object.prototype).filter((name) => name !== '__proto__')

describe('po2i18next', () => {
  const options = { persistMsgIdPlural: true, ctxSeparator: '\u0004', fuzzy: true }
  const header = 'msgid ""\nmsgstr ""\n"Content-Type: text/plain; charset=UTF-8\\n"\n"Language: en\\n"\n"Plural-Forms: nplurals=2; plural=(n != 1);\\n"\n\n'
  const po = (...entries) => header + entries.join('\n\n') + '\n'
  const entry = (msgid, msgstr, before = '') => `${before}msgid "${msgid}"\nmsgstr "${msgstr}"`

  it('keeps a msgid named constructor or prototype, also as a segment of a nested one, in the order of the file', () => {
    const { resources, fuzzy } = po2i18next(po(entry('constructor', 'A'), entry('title', 'B'), entry('prototype', 'C'), entry('a##constructor##b', 'D'), entry('constructor2##prototype', 'E')), options)
    expect(Object.entries(resources)).toEqual([['constructor', 'A'], ['title', 'B'], ['prototype', 'C'], ['a.constructor.b', 'D'], ['constructor2.prototype', 'E']])
    expect(fuzzy).toEqual([])
    // own properties of a plain object
    expect(Object.hasOwn(resources, 'constructor')).toBe(true)
    expect(Object.getPrototypeOf(resources)).toBe(Object.prototype)
  })

  it('keeps the context, the plural forms and the fuzzy mark of such a msgid', () => {
    const { resources, fuzzy } = po2i18next(po(
      entry('constructor', 'in a menu', 'msgctxt "menu"\n'),
      'msgid "prototype"\nmsgid_plural "prototypes"\nmsgstr[0] "one prototype"\nmsgstr[1] "many prototypes"',
      entry('a##constructor', 'unsure', '#, fuzzy\n')
    ), options)
    expect(resources).toEqual({
      'constructor\u0004menu': 'in a menu',
      'prototype|#|prototypes': 'one prototype',
      'prototype|#|prototypes_plural': 'many prototypes',
      'a.constructor': 'unsure'
    })
    expect(fuzzy).toEqual(['a.constructor'])
  })

  it('keeps them for the i18next flavour of a .po file too', () => {
    const { resources } = po2i18next(po('msgid "constructor"\nmsgid_plural "constructors"\nmsgstr[0] "one"\nmsgstr[1] "many"', entry('prototype', 'p')), { compatibilityJSON: false, fuzzy: true })
    expect(resources).toEqual({ constructor: 'one', constructor_plural: 'many', prototype: 'p' })
  })

  it('leaves out __proto__, as the converter does, and writes nothing onto the built-ins', () => {
    const { resources } = po2i18next(po(entry('__proto__', 'x'), entry('a##__proto__', 'y'), entry('constructor##prototype##polluted', 'z'), entry('title', 'T')), options)
    expect(resources).toEqual({ 'constructor.prototype.polluted': 'z', title: 'T' })
    expect([({}).polluted, Object.polluted, Object.prototype.polluted, Object.keys(Object.prototype)]).toEqual([undefined, undefined, undefined, []])
  })

  it('answers what the converter answers where no msgid is renamed', () => {
    const text = po(entry('title', 'T'), entry('a##b', 'AB'), entry('toString', 'S', '#, fuzzy\n'), 'msgid "one"\nmsgid_plural "many"\nmsgstr[0] "1"\nmsgstr[1] "n"')
    expect(po2i18next(text, options)).toEqual(gettextConv.po2i18next(text, options))
  })

  it('does not mistake a msgid that holds the mark for a renamed one', () => {
    const { resources } = po2i18next(po(entry('constructor', 'A'), entry('__builtin__constructor', 'B'), entry('__builtin___constructor', 'C')), options)
    expect(resources).toEqual({ constructor: 'A', __builtin__constructor: 'B', __builtin___constructor: 'C' })
  })
})

describe('asr2js', () => {
  const resources = (...items) => `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${items.map((i) => `  ${i}`).join('\n')}\n</resources>\n`
  const string = (name, value) => `<string name="${name}">${value}</string>`
  const options = { comment: 'right', skipUntranslatable: false }

  it.each(builtinNames)('reads a string named %s', async (name) => {
    const res = await asr2js(resources(string('before', 'Before'), string(name, `text of ${name}`), string('after', 'After')), options)
    expect(Object.entries(res)).toEqual([['before', 'Before'], [name, `text of ${name}`], ['after', 'After']])
    expect(Object.hasOwn(res, name)).toBe(true)
  })

  it('reads them with their comments, quotes, line breaks and html, and the arrays and plurals beside them', async () => {
    const res = await asr2js(resources(
      `${string('toString', 'plain')} <!-- a comment -->`,
      '<string name=\'constructor\' formatted="false">single &amp; quoted</string>',
      '<string\n      name="valueOf"\n      comment="costs $&amp; $1 > 2">multi line</string>',
      string('hasOwnProperty', 'Hello <b>bold</b>'),
      '<string-array name="toLocaleString"><item>one</item><item>two</item></string-array>',
      '<plurals name="isPrototypeOf"><item quantity="one">a thing</item><item quantity="other">things</item></plurals>',
      string('title', 'Title')
    ), options)
    expect(res).toEqual({
      toString: { value: 'plain', comment: 'a comment' },
      constructor: 'single & quoted',
      valueOf: { value: 'multi line', comment: 'costs $& $1 > 2' },
      hasOwnProperty: 'Hello <b>bold</b>',
      title: 'Title',
      'toLocaleString.0': 'one',
      'toLocaleString.1': 'two',
      'isPrototypeOf.one': 'a thing',
      'isPrototypeOf.other': 'things'
    })
  })

  it('leaves what a comment or a CDATA section holds alone', async () => {
    const res = await asr2js(resources(
      '<!-- <string name="toString">in a comment</string> -->',
      '<string name="cdata"><![CDATA[<string name="constructor">in cdata</string>]]></string>',
      string('valueOf', 'real')
    ), options)
    expect(res).toEqual({ cdata: '<string name="constructor">in cdata</string>', valueOf: 'real' })
  })

  it('keeps a string marked translatable="false" out when it is asked to', async () => {
    const xml = resources('<string name="toString" translatable="false">Brand</string>', string('constructor', 'Text'))
    expect(await asr2js(xml, { ...options, skipUntranslatable: true })).toEqual({ constructor: 'Text' })
    expect(await asr2js(xml, options)).toEqual({ toString: 'Brand', constructor: 'Text' })
  })

  it('answers what the library answers where no string is renamed', async () => {
    const xml = resources(string('title', 'Title'), string('html', 'a <b>b</b>'), '<!-- <string name="toString">x</string> -->')
    expect(await asr2js(xml, options)).toEqual(await asr.asr2js(xml, options))
  })

  it('does not mistake a string whose name holds the mark for a renamed one', async () => {
    const res = await asr2js(resources(string('toString', 'A'), string('__builtin__toString', 'B'), string('__builtin___toString', 'C')), options)
    expect(res).toEqual({ toString: 'A', __builtin__toString: 'B', __builtin___toString: 'C' })
  })

  it('leaves out __proto__, as the library does, and writes nothing onto the built-ins', async () => {
    const res = await asr2js(resources(string('__proto__', 'x'), string('toString', 'y')), options)
    expect(res).toEqual({ toString: 'y' })
    expect([({}).value, Object.value, Object.keys(Object.prototype)]).toEqual([undefined, undefined, []])
  })
})
