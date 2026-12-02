import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// This module does not use fetch, but we test with a temp dir

describe('parseLocalLanguage (temp dir)', () => {
  let parseLocalLanguage, tempDir
  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-parseLocalLanguage-test-'))
    // Write a minimal local file
    const lngDir = path.join(tempDir, 'en')
    fs.mkdirSync(lngDir)
    fs.writeFileSync(path.join(lngDir, 'common.json'), JSON.stringify({ hello: 'world' }))
    const mod = await import('../src/parseLocalLanguage.js')
    parseLocalLanguage = mod.default
  })
  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true })
  })
  it('parses a local language directory and returns expected structure', async () => {
    const opt = {
      path: tempDir,
      pathMask: ['{{language}}', '{{namespace}}'].join(path.sep),
      pathMaskInterpolationPrefix: '{{',
      pathMaskInterpolationSuffix: '}}',
      format: 'json'
    }
    const result = await parseLocalLanguage(opt, 'en')
    expect(Array.isArray(result)).toBe(true)
    expect(result.length).toBe(1)
    expect(result[0].language).toBe('en')
    expect(result[0].namespace).toBe('common')
    expect(result[0].path).toContain(path.join('en', 'common.json'))
    expect(result[0].content).toEqual({ hello: 'world' })
  })
})

describe('parseLocalLanguage: file names, source mask, Android', () => {
  let parseLocalLanguage, tempDir
  const base = { pathMaskInterpolationPrefix: '{{', pathMaskInterpolationSuffix: '}}' }
  const write = (rel, content) => {
    fs.mkdirSync(path.dirname(path.join(tempDir, rel)), { recursive: true })
    fs.writeFileSync(path.join(tempDir, rel), content)
  }
  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'locize-parseLocalLanguage-names-'))
    parseLocalLanguage = (await import('../src/parseLocalLanguage.js')).default
  })
  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  it('reads es and a namespace that holds the code ({{namespace}}.{{language}})', async () => {
    write('home.es.yaml', 'title: Inicio\n')
    write('home.en.yaml', 'title: Home\n')
    write('devise.de.yml', 'title: Anmelden\n')
    const opt = { ...base, path: tempDir, pathMask: '{{namespace}}.{{language}}', format: 'yaml' }
    const es = await parseLocalLanguage(opt, 'es')
    expect(es.map((n) => n.namespace)).toEqual(['home'])
    expect(es[0].content).toEqual({ title: 'Inicio' })
    const de = await parseLocalLanguage({ ...opt, format: 'yml' }, 'de')
    expect(de.map((n) => n.namespace)).toEqual(['devise'])
  })

  it('reads an .xcstrings catalog', async () => {
    write('Localizable.xcstrings', JSON.stringify({
      sourceLanguage: 'en',
      version: '1.0',
      strings: { hello: { localizations: { en: { stringUnit: { state: 'translated', value: 'Hello' } }, de: { stringUnit: { state: 'translated', value: 'Hallo' } } } } }
    }))
    const res = await parseLocalLanguage({ ...base, path: tempDir, pathMask: '{{namespace}}', format: 'xcstrings' }, 'en')
    expect(res.find((n) => n.language === 'de').content).toEqual({ hello: { value: 'Hallo' } })
  })

  it('reads an .xcstrings catalog with the default mask', async () => {
    write('Localizable.xcstrings', JSON.stringify({
      sourceLanguage: 'en',
      version: '1.0',
      strings: { hello: { localizations: { en: { stringUnit: { state: 'translated', value: 'Hello' } } } } }
    }))
    const res = await parseLocalLanguage({ ...base, path: tempDir, pathMask: path.join('{{language}}', '{{namespace}}'), format: 'xcstrings', dry: true }, 'en')
    expect(res.find((n) => n.language === 'en').content).toEqual({ hello: { value: 'Hello' } })
  })

  it('reads the source file through --reference-language-path-mask, not the other languages beside it', async () => {
    write('messages.properties', 'title=Home\n')
    write('messages_de.properties', 'title=Start\n')
    const opt = { ...base, path: tempDir, pathMask: '{{namespace}}_{{language}}', referenceLanguagePathMask: '{{namespace}}', referenceLanguage: 'en', format: 'properties' }
    const en = await parseLocalLanguage(opt, 'en')
    expect(en.map((n) => n.namespace)).toEqual(['messages'])
    expect(en[0].content).toEqual({ title: 'Home' })
    const de = await parseLocalLanguage(opt, 'de')
    expect(de.map((n) => n.namespace)).toEqual(['messages'])
    expect(de[0].content).toEqual({ title: 'Start' })
  })

  it('takes no other language for a source namespace, wherever its name splits', async () => {
    write('messages.properties', 'title=Home\n')
    write('messages_pt_BR.properties', 'title=Início\n')
    write('error_messages.properties', 'title=Error\n')
    write('error_messages_de.properties', 'title=Fehler\n')
    write('error_messages_zh_Hant_TW.properties', 'title=錯誤\n')
    const opt = { ...base, path: tempDir, pathMask: '{{namespace}}_{{language}}', referenceLanguagePathMask: '{{namespace}}', referenceLanguage: 'en', format: 'properties' }
    const en = await parseLocalLanguage(opt, 'en')
    expect(en.map((n) => n.namespace).sort()).toEqual(['error_messages', 'messages'])
  })

  it('reads Android folders by their own codes and leaves translatable="false" out', async () => {
    write('values/strings.xml', '<resources><string name="app_name" translatable="false">App</string><string name="hello">Hello</string></resources>')
    write('values-pt-rBR/strings.xml', '<resources><string name="hello">Olá</string><string name="app_name">Aplicativo</string></resources>')
    write('values-b+sr+Latn/strings.xml', '<resources><string name="hello">Zdravo</string></resources>')
    const opt = { ...base, path: tempDir, pathMask: path.join('values-{{language}}', '{{namespace}}'), referenceLanguagePathMask: path.join('values', '{{namespace}}'), referenceLanguage: 'en', namespace: 'strings', format: 'android', dry: true }
    const en = await parseLocalLanguage(opt, 'en')
    expect(en[0].content).toEqual({ hello: { value: 'Hello' } })
    const pt = (await parseLocalLanguage(opt, 'pt-BR'))[0]
    expect(pt.language).toBe('pt-BR')
    expect(pt.content).toEqual({ hello: { value: 'Olá' } }) // app_name stays out of the target too
    expect((await parseLocalLanguage(opt, 'sr-Latn'))[0]).toMatchObject({ language: 'sr-Latn', content: { hello: { value: 'Zdravo' } } })
  })

  it('reads a named namespace whose name ends like a code', async () => {
    write('app_to_do.properties', 'a=A\n')
    write('app_to_do_de.properties', 'a=B\n')
    const opt = { ...base, path: tempDir, pathMask: '{{namespace}}_{{language}}', referenceLanguagePathMask: '{{namespace}}', referenceLanguage: 'en', namespace: 'app_to_do', format: 'properties' }
    expect((await parseLocalLanguage(opt, 'en')).map((n) => n.content)).toEqual([{ a: 'A' }])
    expect((await parseLocalLanguage(opt, 'de')).map((n) => n.content)).toEqual([{ a: 'B' }])
  })

  it('reads only the files the file name of a mask with a folder fits', async () => {
    write('res/messages.properties', 'title=Home\n')
    write('res/messages_de.properties', 'title=Start\n')
    write('res/application.properties', 'db.password=x\n')
    const opt = { ...base, path: tempDir, pathMask: path.join('res', '{{namespace}}_{{language}}'), referenceLanguagePathMask: path.join('res', '{{namespace}}'), referenceLanguage: 'en', namespace: 'messages', format: 'properties' }
    expect((await parseLocalLanguage(opt, 'de')).map((n) => n.content)).toEqual([{ title: 'Start' }])
    expect((await parseLocalLanguage(opt, 'en')).map((n) => n.content)).toEqual([{ title: 'Home' }])
  })
})
