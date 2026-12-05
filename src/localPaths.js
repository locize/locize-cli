import path from 'node:path'

const token = (opt, name) => `${opt.pathMaskInterpolationPrefix || '{{'}${name}${opt.pathMaskInterpolationSuffix || '}}'}`

/**
 * A path mask with the separator the local paths are split by (path.sep).
 * On Windows a mask typed with / ({{language}}/{{namespace}}, as the docs
 * write it) would otherwise find no local file, and sync would write the
 * project's texts over the local files. On macOS and Linux the mask stays as
 * typed.
 */
export const toLocalSeparators = (mask, sep = path.sep) =>
  (mask && sep !== '/') ? mask.split('/').join(sep) : mask

/** --path-mask and --reference-language-path-mask with the local separator. */
export const useLocalSeparators = (opt) => {
  if (opt.pathMask) opt.pathMask = toLocalSeparators(opt.pathMask)
  if (opt.referenceLanguagePathMask) opt.referenceLanguagePathMask = toLocalSeparators(opt.referenceLanguagePathMask)
}

/**
 * The project's source language, as the Locize project has it. A sync with
 * --reference-language-only may treat another language as its reference
 * (--language), but the source files still lie where the source language's
 * mask says.
 */
const sourceLanguage = (opt) => opt.projectReferenceLanguage || opt.referenceLanguage

/**
 * The path mask of a language's files: --reference-language-path-mask for the
 * source language (a file without a language code, such as Android's
 * values/strings.xml, Java's messages.properties or .NET's Strings.resx),
 * --path-mask for every other language.
 */
export const pathMaskFor = (opt, lng) =>
  (opt.referenceLanguagePathMask && lng !== undefined && lng === sourceLanguage(opt))
    ? opt.referenceLanguagePathMask
    : opt.pathMask

export const isSourceLanguage = (opt, lng) => lng === sourceLanguage(opt)

/**
 * Android resource folders (values-{{language}}) write a region as
 * values-pt-rBR and a script or any longer tag as values-b+sr+Latn, where
 * Locize writes pt-BR and sr-Latn.
 */
export const usesAndroidCodes = (opt) => {
  if (opt.format !== 'android' || !opt.pathMask) return false
  return opt.pathMask.indexOf(`values-${token(opt, 'language')}`) > -1
}

export const toAndroidCode = (lng) => {
  const parts = lng.split(/[-_]/)
  if (parts.length === 1) return lng
  if (parts.length === 2 && /^[A-Za-z]{2}$/.test(parts[1])) return `${parts[0]}-r${parts[1]}`
  return `b+${parts.join('+')}`
}

export const fromAndroidCode = (code) => {
  if (code.indexOf('b+') === 0) return code.substring(2).split('+').join('-')
  const m = /^([A-Za-z]{2,3})-r([A-Za-z]{2})$/.exec(code)
  return m ? `${m[1]}-${m[2]}` : code
}

/** The code a language has in the local file and folder names. */
export const toLocalCode = (opt, lng) => usesAndroidCodes(opt) ? toAndroidCode(lng) : lng

/**
 * The Locize language of a code found in a local file or folder name; a
 * language the project already has keeps its own spelling (pt_BR, not pt-BR).
 */
export const fromLocalCode = (opt, code, knownLanguages) => {
  if (!usesAndroidCodes(opt)) return code
  const known = (knownLanguages || []).find((l) => toAndroidCode(l) === code)
  return known || fromAndroidCode(code)
}

/**
 * A source mask whose file name is the namespace alone (values/{{namespace}},
 * {{namespace}}) takes every file in its folder as a source file: Android's
 * colors.xml, a Spring application.properties with its secrets. So it needs
 * the namespaces named.
 */
export const checkReferenceLanguagePathMask = (opt) => {
  const mask = opt.referenceLanguagePathMask
  if (!mask || opt.namespace || (opt.namespaces && opt.namespaces.length > 0)) return
  const fileName = mask.split(/[\\/]/).pop()
  if (fileName !== token(opt, 'namespace')) return
  throw new Error(`--reference-language-path-mask "${mask}" would read every file in its folder as a source file. Name the namespaces with --namespace (for example --namespace strings, or --namespace messages,errors).`)
}

/** The path of a language's namespace file under --path, without the extension. */
export const fillPathMask = (opt, lng, namespace) =>
  pathMaskFor(opt, lng)
    .replace(token(opt, 'language'), toLocalCode(opt, lng))
    .replace(token(opt, 'namespace'), namespace)
