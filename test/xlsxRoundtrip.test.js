import { describe, it, expect } from 'vitest'
import xlsx from '../src/vendor/xlsx/xlsx.mjs'
import convertToDesiredFormat from '../src/convertToDesiredFormat.js'
import convertToFlatFormat from '../src/convertToFlatFormat.js'

describe('xlsx format (vendored SheetJS)', () => {
  it('roundtrips flat resources through an xlsx workbook', async () => {
    const opt = {
      format: 'xlsx',
      referenceLanguage: 'en',
      getNamespace: async () => ({ result: { 'a.b': 'Hello', c: 'World' } })
    }
    const buf = await convertToDesiredFormat(opt, 'common', 'de', { 'a.b': 'Hallo', c: 'Welt' })
    expect(Buffer.isBuffer(buf)).toBe(true)
    const wb = xlsx.read(buf, { type: 'buffer' })
    expect(xlsx.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]])).toEqual([
      { key: 'a.b', en: 'Hello', de: 'Hallo' },
      { key: 'c', en: 'World', de: 'Welt' }
    ])

    const back = await convertToFlatFormat({ format: 'xlsx', referenceLanguage: 'en' }, buf, 'de')
    expect(back).toEqual({ 'a.b': 'Hallo', c: 'Welt' })
  })
})
