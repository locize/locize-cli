import gettextConv from 'gettext-converter'
import csv from 'fast-csv'
import xlsx from './vendor/xlsx/xlsx.mjs'
import yaml from 'yaml'
import asr from 'android-string-resource'
import stringsFile from 'strings-file'
import xliff from 'xliff'
import resx from 'resx'
import fluentConv from 'fluent_conv'
import tmexchange from 'tmexchange'
import laravelphp from 'laravelphp'
import javaProperties from '@js.properties/properties'
import xcstrings from 'locize-xcstrings'
import flatten from 'flat'
import { prepareImport as prepareCombinedImport } from './combineSubkeyPreprocessor.js'
import { GETTEXT_CTX_SEPARATOR } from './formats.js'

// keys of "#, fuzzy" entries in a .po file, carried on the flat content as a
// non-enumerable Set so the flat object itself stays a plain key/value map
export const NEEDS_REVIEW_KEYS = Symbol('needsReviewKeys')
const withNeedsReviewKeys = ({ resources, fuzzy }) => {
  const flat = flatten(resources)
  if (fuzzy.length > 0) Object.defineProperty(flat, NEEDS_REVIEW_KEYS, { value: new Set(fuzzy), enumerable: false })
  return flat
}

// csv and xlsx hold a `key` column and a column per language: the reference language's and, next to it, the file's
// own. The texts of a file are in the column of its own language (lng), without lng in the reference column. A header
// without these columns stops the run: read as an empty namespace, sync would remove every key of it. No header and
// no row is an empty namespace, as the export writes it
const listed = (names) => names.map((name) => `"${name}"`).join(', ')
const columnToRead = (opt, lng, headers = [], rows) => {
  const column = lng || opt.referenceLanguage
  if (headers.length === 0 && rows.length === 0) return column
  ;['key', column].forEach((name) => {
    if (headers.indexOf(name) > -1) return
    throw new Error(`The file has no "${name}" column (its columns: ${listed(headers)}).`)
  })
  return column
}

// a cell typed as a number in a spreadsheet is a text like any other
const readColumn = (rows, column) => rows.reduce((mem, entry) => {
  const value = entry[column]
  if (entry.key && (typeof value === 'string' || typeof value === 'number')) {
    mem[entry.key] = String(value)
  }
  return mem
}, {})

// what the parser hands over for a <seg>: its text, or the parsed element when the segment carries inline elements
// (its text as `_`, its attributes as `$`, each child element as an array)
const isTmxSegment = (value) => {
  if (typeof value === 'string') return true
  if (!value || typeof value !== 'object') return false
  const has = (name) => Object.prototype.hasOwnProperty.call(value, name)
  return has('_') || has('$') || Object.keys(value).some((child) => Array.isArray(value[child]))
}

// the units of a tmx file, each a map of language to segment. The parser puts a unit with a `group` entry below its
// group (resources[group][key]) and one without directly into the resources (resources[key]). A file holds one
// namespace: the units of its first group and the units without a group. Where both have the same key, the later
// one in the parser's order is read
const tmxUnits = (resources) => {
  const units = {}
  let firstGroup
  Object.keys(resources || {}).forEach((name) => {
    const entry = resources[name]
    if (!entry || typeof entry !== 'object') return
    if (Object.keys(entry).some((l) => isTmxSegment(entry[l]))) {
      units[name] = entry
    } else if (firstGroup === undefined) {
      firstGroup = name
      Object.keys(entry).forEach((k) => { units[k] = entry[k] })
    }
  })
  return units
}

const convertToFlatFormat = async (opt, data, lng) => {
  if (lng && typeof lng !== 'string') lng = undefined
  if (opt.format === 'json' || opt.format === 'nested' || opt.format === 'flat') {
    const dataString = data.toString().trim()
    if (dataString[0] !== '{' && dataString[0] !== '[') {
      throw new Error(`Not a valid json file: Content starts with "${dataString[0]}" but should start with "{"`)
    }
    const jsonParsed = JSON.parse(dataString)
    return flatten(jsonParsed)
  }
  if (opt.format === 'po' || opt.format === 'gettext') {
    // msgid and msgctxt joined by U+0004 (GETTEXT_CTX_SEPARATOR): entries that differ only by
    // their context stay apart instead of merging into one key
    return withNeedsReviewKeys(gettextConv.po2i18next(data.toString(), {
      persistMsgIdPlural: true,
      ctxSeparator: GETTEXT_CTX_SEPARATOR,
      fuzzy: true
    }))
  }
  if (opt.format === 'po_i18next' || opt.format === 'gettext_i18next') {
    const potxt = data.toString()
    const compatibilityJSON = /msgctxt "(zero|one|two|few|many|other)"/.test(potxt) && 'v4'
    return withNeedsReviewKeys(gettextConv.po2i18next(potxt, { compatibilityJSON, fuzzy: true }))
  }
  if (opt.format === 'csv') {
    // CRLF => LF
    const text = data.toString().replace(/\r\n/g, '\n')
    // the parser is a stream: collect its header and its rows
    const { headers, rows } = await new Promise((resolve, reject) => {
      const parsed = { rows: [] }
      csv.parseString(text, { headers: true, ignoreEmpty: true })
        .on('error', reject)
        .on('headers', (names) => { parsed.headers = names })
        .on('data', (row) => parsed.rows.push(row))
        .on('end', () => resolve(parsed))
    })
    return readColumn(rows, columnToRead(opt, lng, headers, rows))
  }
  if (opt.format === 'xlsx') {
    const wb = xlsx.read(data, { type: 'buffer' })
    const sheet = wb.Sheets[wb.SheetNames[0]]
    const rows = xlsx.utils.sheet_to_json(sheet)
    const headers = (xlsx.utils.sheet_to_json(sheet, { header: 1 })[0] || []).map(String)
    return readColumn(rows, columnToRead(opt, lng, headers, rows))
  }
  if (
    opt.format === 'yaml' ||
    opt.format === 'yml'
  ) {
    const d = data.toString()
    if (!d || d === '' || d === '\n') return {}
    return flatten(yaml.parse(d))
  }
  if (
    opt.format === 'yaml-nested' ||
    opt.format === 'yml-nested'
  ) {
    const d = data.toString()
    if (!d || d === '' || d === '\n') return {}
    return flatten(yaml.parse(d))
  }
  if (
    opt.format === 'yaml-rails' ||
    opt.format === 'yml-rails'
  ) {
    const d = data.toString()
    if (!d || d.trim() === '') return {}
    const jsObj = yaml.parse(d)
    return flatten(jsObj[Object.keys(jsObj)[0]])
  }
  if (
    opt.format === 'yaml-rails-ns' ||
    opt.format === 'yml-rails-ns'
  ) {
    const dn = data.toString()
    if (!dn || dn.trim() === '') return {}
    const jsObjn = yaml.parse(dn)
    return flatten(jsObjn[Object.keys(jsObjn)[0]][Object.keys(jsObjn[Object.keys(jsObjn)[0]])[0]])
  }
  if (opt.format === 'android') {
    // skipUntranslatable: a sync never sends a translatable="false" string (sync.js keeps it in the source file)
    const res = await asr.asr2js(data.toString(), { comment: 'right', skipUntranslatable: !!opt.skipUntranslatable })
    Object.keys(res).forEach((k) => {
      if (res[k] !== 'string' && typeof res[k].comment === 'string') {
        res[k] = {
          value: res[k].value,
          context: {
            text: res[k].comment,
          },
        }
      } else {
        res[k] = { value: res[k].value || res[k] }
      }
    })
    return res
  }
  if (opt.format === 'strings') {
    // CRLF => LF
    return stringsFile.parse(data.toString().replace(/\r\n/g, '\n'), false)
  }
  if (['xliff2', 'xliff21', 'xliff22', 'xliff12', 'xlf2', 'xlf21', 'xlf22', 'xlf12'].indexOf(opt.format) > -1) {
    // xliff2js parses 2.0, 2.1 and 2.2
    const fn =
      opt.format === 'xliff12' || opt.format === 'xlf12'
        ? xliff.xliff12ToJs
        : xliff.xliff2js
    const res = await fn(data.toString(), { inlineAsString: true })
    res.resources = res.resources || {}
    const ns = Object.keys(res.resources)[0]
    const orgRes = res.resources[ns] || res.resources
    function checkForPostProcessing (nsRes) {
      Object.keys(nsRes).forEach((k) => {
        if (orgRes[k].note && (typeof nsRes[k] === 'string' || !nsRes[k])) {
          nsRes[k] = {
            value: nsRes[k],
            context: {
              text: orgRes[k].note,
            }
          }
        }
      })
      return prepareCombinedImport(nsRes)
    }
    if (!res.targetLanguage) {
      const ret = await xliff.sourceOfjs(res)
      return checkForPostProcessing(ret)
    } else {
      let ret = xliff.targetOfjs(res)
      if (lng !== opt.referenceLanguage) return checkForPostProcessing(ret)
      ret = ret || {}
      const keys = Object.keys(ret)
      if (keys.length === 0) return checkForPostProcessing(ret)
      const allEmpty = keys.filter((k) => ret[k] !== '').length === 0
      if (!allEmpty) return checkForPostProcessing(ret)
      ret = await xliff.sourceOfjs(res)
      return checkForPostProcessing(ret)
    }
  }
  if (opt.format === 'resx') {
    let res = await resx.resx2js(data.toString())
    res = Object.keys(res).reduce((mem, k) => {
      const value = res[k]
      if (typeof value === 'string') {
        mem[k] = value
      } else if (value.value) {
        mem[k] = {
          value: value.value,
          context: value.comment ? { text: value.comment } : null,
        }
      }
      return mem
    }, {})
    return res
  }
  if (opt.format === 'fluent') {
    const fluentJS = fluentConv.ftl2js(
      data
        .toString()
        .replace(
          new RegExp(String.fromCharCode(160), 'g'),
          String.fromCharCode(32)
        )
    )
    const comments = {}
    Object.keys(fluentJS).forEach((prop) => {
      if (fluentJS[prop] && fluentJS[prop].comment) {
        comments[prop] = fluentJS[prop].comment
        delete fluentJS[prop].comment
      }
    })
    const res = flatten(fluentJS)
    if (res && comments) {
      Object.keys(comments).forEach((prop) => {
        res[`${prop}.val`] = {
          value: res[`${prop}.val`],
          context: comments[prop] ? { text: comments[prop] } : null,
        }
      })
    }
    return res
  }
  if (opt.format === 'tmx') {
    const jsonData = await tmexchange.tmx2js(data.toString())
    const units = tmxUnits(jsonData.resources)
    // a unit holds a segment per language: the file's own (lng) is the one to read, as for csv and xlsx. Units of
    // which none has that segment stop the run, as a missing column does
    const segment = lng || opt.referenceLanguage
    const keys = Object.keys(units)
    const languages = keys.reduce((mem, k) => {
      Object.keys(units[k] || {}).forEach((l) => { if (mem.indexOf(l) < 0) mem.push(l) })
      return mem
    }, [])
    if (keys.length > 0 && languages.indexOf(segment) < 0) {
      throw new Error(`The file has no "${segment}" segments (its languages: ${listed(languages)}).`)
    }
    const res = {}
    keys.forEach((k) => {
      const text = (units[k] || {})[segment]
      // sent as it is, the parsed element would become the text of the key
      if (text && typeof text === 'object') {
        throw new Error(`The "${segment}" segment of the unit "${k}" has inline elements; only plain text is read.`)
      }
      res[k] = text
    })
    return res
  }
  if (opt.format === 'laravel') {
    const res = await laravelphp.laravel2js(data.toString())
    return flatten(res)
  }
  if (opt.format === 'properties') {
    return javaProperties.parseToProperties(data.toString())
  }
  if (opt.format === 'xcstrings') {
    return xcstrings.xcstrings2locize(data.toString())
  }
  throw new Error(`${opt.format} is not a valid format!`)
}

export default convertToFlatFormat
