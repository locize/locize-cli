import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { toAndroidCode, fromAndroidCode, toLocalCode, fromLocalCode, pathMaskFor, fillPathMask, checkReferenceLanguagePathMask, toLocalSeparators, useLocalSeparators } from '../src/localPaths.js'
import { readUntranslatable, untranslatableOptions, withoutUntranslatable } from '../src/androidUntranslatable.js'

describe('localPaths', () => {
  it('maps Locize codes to Android resource qualifiers and back', () => {
    const pairs = [['de', 'de'], ['pt-BR', 'pt-rBR'], ['sr-Latn', 'b+sr+Latn'], ['zh-Hant-TW', 'b+zh+Hant+TW'], ['es-419', 'b+es+419']]
    pairs.forEach(([lng, code]) => {
      expect(toAndroidCode(lng)).toBe(code)
      expect(fromAndroidCode(code)).toBe(lng)
    })
  })

  it('uses Android codes only for android files in values-{{language}} folders', () => {
    const android = { format: 'android', pathMask: path.join('values-{{language}}', '{{namespace}}') }
    expect(toLocalCode(android, 'pt-BR')).toBe('pt-rBR')
    expect(fromLocalCode(android, 'pt-rBR')).toBe('pt-BR')
    const other = { format: 'android', pathMask: path.join('{{language}}', '{{namespace}}') }
    expect(toLocalCode(other, 'pt-BR')).toBe('pt-BR')
    expect(toLocalCode({ format: 'json', pathMask: 'values-{{language}}' }, 'pt-BR')).toBe('pt-BR')
  })

  it('fills the source language through its own mask', () => {
    const opt = { format: 'android', pathMask: path.join('values-{{language}}', '{{namespace}}'), referenceLanguagePathMask: path.join('values', '{{namespace}}'), referenceLanguage: 'en' }
    expect(fillPathMask(opt, 'en', 'strings')).toBe(path.join('values', 'strings'))
    expect(fillPathMask(opt, 'pt-BR', 'strings')).toBe(path.join('values-pt-rBR', 'strings'))
    // a sync that treats another language as reference keeps the project's source mask
    expect(pathMaskFor({ ...opt, referenceLanguage: 'de', projectReferenceLanguage: 'en' }, 'de')).toBe(opt.pathMask)
  })

  it('keeps the spelling of a language the project already has', () => {
    const android = { format: 'android', pathMask: path.join('values-{{language}}', '{{namespace}}') }
    expect(toLocalCode(android, 'pt_BR')).toBe('pt-rBR')
    expect(fromLocalCode(android, 'pt-rBR', ['en', 'pt_BR'])).toBe('pt_BR')
    expect(fromLocalCode(android, 'pt-rBR', ['en'])).toBe('pt-BR')
  })

  it('wants the namespaces named for a source mask that is the namespace alone', () => {
    const opt = { pathMask: path.join('values-{{language}}', '{{namespace}}'), referenceLanguagePathMask: path.join('values', '{{namespace}}') }
    expect(() => checkReferenceLanguagePathMask(opt)).toThrow(/--namespace/)
    expect(() => checkReferenceLanguagePathMask({ ...opt, referenceLanguagePathMask: '{{namespace}}' })).toThrow(/--namespace/)
    expect(() => checkReferenceLanguagePathMask({ ...opt, namespace: 'strings' })).not.toThrow()
    expect(() => checkReferenceLanguagePathMask({ ...opt, namespaces: ['strings', 'errors'] })).not.toThrow()
    expect(() => checkReferenceLanguagePathMask({ ...opt, referenceLanguagePathMask: 'app-{{namespace}}' })).not.toThrow()
    expect(() => checkReferenceLanguagePathMask({ pathMask: '{{namespace}}_{{language}}' })).not.toThrow()
  })

  it('splits a mask typed with / by the local separator, so Windows finds the files', () => {
    expect(toLocalSeparators('{{language}}/{{namespace}}', '\\')).toBe('{{language}}\\{{namespace}}')
    expect(toLocalSeparators('locales/values-{{language}}/{{namespace}}', '\\')).toBe('locales\\values-{{language}}\\{{namespace}}')
    // a \ is part of a name on macOS and Linux, a mask there stays as typed
    expect(toLocalSeparators('{{language}}/{{namespace}}', '/')).toBe('{{language}}/{{namespace}}')
    expect(toLocalSeparators('a\\{{namespace}}', '/')).toBe('a\\{{namespace}}')
    expect(toLocalSeparators(undefined, '\\')).toBeUndefined()

    const opt = { pathMask: '{{language}}/{{namespace}}', referenceLanguagePathMask: 'values/{{namespace}}' }
    useLocalSeparators(opt)
    expect(opt).toEqual({ pathMask: ['{{language}}', '{{namespace}}'].join(path.sep), referenceLanguagePathMask: ['values', '{{namespace}}'].join(path.sep) })
    const noReference = { pathMask: '{{namespace}}' }
    useLocalSeparators(noReference)
    expect(noReference).toEqual({ pathMask: '{{namespace}}' })
  })
})

describe('androidUntranslatable', () => {
  const xml = '<resources>\n  <string name="hello">Hello</string>\n  <string name="app_name" translatable="false">My App</string>\n</resources>\n'

  it('reads the source file where it is written, and keeps what it read before a clean deleted it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-untranslatable-'))
    try {
      const opt = { format: 'android', path: dir, pathMask: path.join('values-{{language}}', '{{namespace}}'), referenceLanguagePathMask: path.join('values', '{{namespace}}'), referenceLanguage: 'en' }
      // written somewhere else than the mask says (download --language with a folder prefix)
      const elsewhere = path.join(dir, 'strings.xml')
      fs.writeFileSync(elsewhere, xml)
      expect(untranslatableOptions(opt, 'strings', 'en', elsewhere).untranslatable.resources.map((r) => r.name)).toEqual(['app_name'])
      expect(untranslatableOptions(opt, 'strings', 'de', elsewhere)).toBe(undefined)

      // read before --clean-local-files deletes it
      const source = path.join(dir, 'values', 'strings.xml')
      fs.mkdirSync(path.dirname(source))
      fs.writeFileSync(source, xml)
      readUntranslatable(opt, ['strings'])
      fs.unlinkSync(source)
      readUntranslatable(opt, ['strings']) // a later read finds no file and keeps the first
      expect(untranslatableOptions(opt, 'strings', 'en', source).untranslatable.resources.map((r) => r.name)).toEqual(['app_name'])
      expect(untranslatableOptions(opt, 'strings', 'de', path.join(dir, 'values-de', 'strings.xml')).drop.map((r) => r.name)).toEqual(['app_name'])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  // the namespaces are kept by name: constructor or toString is a namespace of its own, with no source file of it
  // unless there is one (it was Object, and `found.resources` of it crashed sync and download)
  it('keeps the untranslatable strings of a namespace named like a built-in property apart', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-untranslatable-'))
    try {
      const opt = { format: 'android', path: dir, pathMask: path.join('values-{{language}}', '{{namespace}}'), referenceLanguagePathMask: path.join('values', '{{namespace}}'), referenceLanguage: 'en' }
      fs.mkdirSync(path.join(dir, 'values'))
      fs.writeFileSync(path.join(dir, 'values', 'constructor.xml'), xml)
      readUntranslatable(opt, ['constructor', 'toString'])
      const content = () => ({ hello: { value: 'Hallo' }, app_name: { value: 'Meine App' } })
      expect(Object.keys(withoutUntranslatable(opt, 'constructor', content()))).toEqual(['hello'])
      expect(Object.keys(withoutUntranslatable(opt, 'toString', content()))).toEqual(['hello', 'app_name'])
      expect(untranslatableOptions(opt, 'toString', 'de', path.join(dir, 'values-de', 'toString.xml'))).toBe(undefined)
      expect(untranslatableOptions(opt, 'valueOf', 'de', path.join(dir, 'values-de', 'valueOf.xml'))).toBe(undefined)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
