import fs from 'node:fs'
import path from 'node:path'
import asr from 'android-string-resource'
import { reversedFileExtensionsMap } from './formats.js'
import { fillPathMask, isSourceLanguage } from './localPaths.js'

const readFile = (file) => {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (err) {
    return undefined // no such file (yet)
  }
  const found = asr.untranslatable(text)
  return found.resources.length > 0 ? found : undefined
}

/**
 * Android strings marked translatable="false" never go to Locize (see
 * convertToFlatFormat.js), so a file written from Locize lacks them. This
 * reads them from each namespace's local source file before anything is
 * written or deleted (--clean-local-files), for the run: the target
 * languages leave them out, and the source file gets them back.
 */
export const readUntranslatable = (opt, namespaces) => {
  if (opt.format !== 'android') return
  opt.androidUntranslatable = opt.androidUntranslatable || Object.create(null) // by namespace, which may be named constructor
  const sourceLng = opt.projectReferenceLanguage || opt.referenceLanguage
  namespaces.forEach((namespace) => {
    const found = readFile(path.join(opt.path, fillPathMask(opt, sourceLng, namespace) + reversedFileExtensionsMap[opt.format]))
    if (found) opt.androidUntranslatable[namespace] = found
  })
}

const isKept = (found, key) => {
  const of = (type) => found.resources.filter((r) => r.type === type).map((r) => r.name)
  if (of('string').indexOf(key) > -1) return true
  const dot = key.lastIndexOf('.')
  if (dot < 1) return false
  const base = key.substring(0, dot)
  const suffix = key.substring(dot + 1)
  if (/^(zero|one|two|few|many|other)$/.test(suffix)) return of('plurals').indexOf(base) > -1
  if (/^\d+$/.test(suffix)) return of('string-array').indexOf(base) > -1
  return false
}

/** A target language's keys without the ones the source file keeps untranslated. */
export const withoutUntranslatable = (opt, namespace, content) => {
  if (!opt.androidUntranslatable || !opt.androidUntranslatable[namespace]) readUntranslatable(opt, [namespace])
  const found = opt.androidUntranslatable[namespace]
  if (!found) return content
  Object.keys(content).forEach((key) => {
    if (isKept(found, key)) delete content[key]
  })
  return content
}

/**
 * The js2asr options that keep them. The source file is read again right
 * before it is overwritten (file: the exact path written), so what it holds
 * goes back even when it lies elsewhere than the mask says; left out of every
 * other language.
 */
export const untranslatableOptions = (opt, namespace, lng, file) => {
  if (opt.format !== 'android') return undefined
  const known = opt.androidUntranslatable && opt.androidUntranslatable[namespace]
  if (isSourceLanguage(opt, lng)) {
    const found = (file && readFile(file)) || known
    return found ? { untranslatable: found } : undefined
  }
  return known ? { drop: known.resources } : undefined
}
