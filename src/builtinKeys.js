import gettextConv from 'gettext-converter'
import asr from 'android-string-resource'
import flatten from 'flat'

// Two converters cannot hold every key name (gettext-converter 1.4.1, android-string-resource 2.5.0). The names they
// fail on are renamed for the conversion and named again after it; a file without such a name goes to the converter
// untouched. Drop the wrapper once the converter itself keeps these names (2026-12-03)

// a prefix that the text does not contain, so that no other name starts with it
const markFor = (text) => {
  let mark = '__builtin__'
  while (text.includes(mark)) mark += '_'
  return mark
}

// gettext-converter leaves out a msgid named __proto__, constructor or prototype, and one with such a segment
// (`a##constructor`), against prototype pollution. constructor and prototype are plain keys once renamed; __proto__
// stays out, as nested downloads leave it out
const GETTEXT_RENAMED = ['constructor', 'prototype']
const GETTEXT_KEY_SEPARATOR = '##' // the converter's own, which the CLI does not change

/**
 * gettext-converter's po2i18next with fuzzy: true, which answers { resources, fuzzy } (see convertToFlatFormat.js),
 * keeping the msgids named constructor or prototype.
 */
export const po2i18next = (text, options) => {
  const js = gettextConv.po2js(text, options)
  const mark = markFor(text)
  const hide = (msgid) => msgid.split(GETTEXT_KEY_SEPARATOR).map((segment) => GETTEXT_RENAMED.includes(segment) ? mark + segment : segment).join(GETTEXT_KEY_SEPARATOR)
  let renamed = false
  Object.keys(js.translations).forEach((context) => {
    const entries = js.translations[context]
    const msgids = Object.keys(entries)
    if (msgids.every((msgid) => hide(msgid) === msgid)) return
    renamed = true
    js.translations[context] = Object.fromEntries(msgids.map((msgid) => [hide(msgid), entries[msgid]]))
  })
  const converted = gettextConv.js2i18next(js, options)
  if (!renamed) return converted
  const show = (key) => key.split(mark).join('')
  return {
    resources: Object.fromEntries(Object.entries(flatten(converted.resources)).map(([key, value]) => [show(key), value])),
    fuzzy: converted.fuzzy.map(show)
  }
}

// android-string-resource reads a <string> through plain objects of its own: a name that every object has (toString,
// constructor, valueOf, ...) finds a function there, and the read throws. A <string-array> and <plurals> are not
// affected. __proto__ is left out by the parser and stays out
const ANDROID_RENAMED = new Set(Object.getOwnPropertyNames(Object.prototype).filter((name) => name !== '__proto__'))
// comments and CDATA sections are matched to be skipped; the rest is the start tag of a <string> and its attributes
const ANDROID_STRING_TAG = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<string((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*\/?>/g
const ANDROID_ATTRIBUTE = /(\s+)([^\s=>/]+)(\s*=\s*)("[^"]*"|'[^']*')/g

/** android-string-resource's asr2js, keeping the strings named like a property every object has. */
export const asr2js = async (text, options) => {
  const mark = markFor(text)
  const renamed = text.replace(ANDROID_STRING_TAG, (tag, attributes) => {
    if (attributes === undefined) return tag
    const hidden = attributes.replace(ANDROID_ATTRIBUTE, (attribute, space, name, equals, quoted) => (
      name === 'name' && ANDROID_RENAMED.has(quoted.slice(1, -1)) ? `${space}${name}${equals}${quoted[0]}${mark}${quoted.slice(1)}` : attribute
    ))
    return `<string${hidden}${tag.slice('<string'.length + attributes.length)}`
  })
  const res = await asr.asr2js(renamed, options)
  if (renamed === text) return res
  return Object.fromEntries(Object.entries(res).map(([key, value]) => [key.startsWith(mark) ? key.slice(mark.length) : key, value]))
}
