import colors from 'colors'
import { mkdirp } from 'mkdirp'
import request from './request.js'
import fs from 'node:fs'
import path from 'node:path'
import flatten from 'flat'
import getRemoteNamespace from './getRemoteNamespace.js'
import getRemoteLanguages from './getRemoteLanguages.js'
import convertToDesiredFormat from './convertToDesiredFormat.js'
import * as formats from './formats.js'
import getProjectStats from './getProjectStats.js'
import xcstrings from 'locize-xcstrings'
import getBranches from './getBranches.js'
import isValidUuid from './isValidUuid.js'
import mapLimit from './mapLimit.js'
import cleanPath from './cleanPath.js'
import parseDownloadKey, { isWritableKey } from './parseDownloadKey.js'
import { fillPathMask, toLocalCode, useLocalSeparators } from './localPaths.js'
import { readUntranslatable } from './androidUntranslatable.js'

const reversedFileExtensionsMap = formats.reversedFileExtensionsMap

async function handleDownload (opt, url, err, res, downloads) {
  if (err || (downloads && (downloads.errorMessage || downloads.message))) {
    console.log(colors.red(`download failed for ${url} to ${opt.path}...`))
    if (err) {
      console.error(colors.red(err.message))
      throw err
    }
    if (downloads && (downloads.errorMessage || downloads.message)) {
      console.error(colors.red((downloads.errorMessage || downloads.message)))
      throw new Error((downloads.errorMessage || downloads.message))
    }
  }
  if (res.status >= 300) {
    console.error(colors.red(res.statusText + ' (' + res.status + ')'))
    throw new Error(res.statusText + ' (' + res.status + ')')
  }

  if (opt.format === 'xcstrings') {
    // no prototype: a namespace (or version) named constructor or toString is its own entry, not the built-in
    const downloadsByNamespace = Object.create(null)
    downloads.forEach((download) => {
      const { version, namespace } = parseDownloadKey(download.key)
      opt.isPrivate = download.isPrivate
      downloadsByNamespace[version] = downloadsByNamespace[version] || Object.create(null)
      downloadsByNamespace[version][namespace] = downloadsByNamespace[version][namespace] || []
      downloadsByNamespace[version][namespace].push(download)
    })
    for (const version of Object.keys(downloadsByNamespace)) {
      await mapLimit(Object.keys(downloadsByNamespace[version]), 20, async (ns) => {
        if (opt.namespace && opt.namespace !== ns) return
        if (opt.namespaces && opt.namespaces.length > 0 && opt.namespaces.indexOf(ns) < 0) return
        const locizeData = {
          sourceLng: opt.referenceLanguage,
          resources: {}
        }
        await mapLimit(downloadsByNamespace[version][ns], 20, async (download) => {
          const { language } = parseDownloadKey(download.key)
          const { result: nsData } = await getRemoteNamespace(opt, language, ns)
          if (opt.skipEmpty && Object.keys(flatten(nsData)).length === 0) {
            return
          }
          locizeData.resources[language] = nsData
        })
        try {
          const converted = xcstrings.locize2xcstrings(locizeData)
          const filledMask = opt.pathMask.replace(`${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}`, '').replace(`${opt.pathMaskInterpolationPrefix}namespace${opt.pathMaskInterpolationSuffix}`, ns) + reversedFileExtensionsMap[opt.format]
          const fileContent = (opt.format !== 'xlsx' && !converted.endsWith('\n')) ? (converted + '\n') : converted
          // each write makes its file's own folder: a namespace with '/' adds one, also where path.sep is '\\'
          if (!opt.version) {
            mkdirp.sync(path.dirname(path.join(opt.path, version, filledMask)))
            fs.writeFileSync(path.join(opt.path, version, filledMask), fileContent)
          } else {
            mkdirp.sync(path.dirname(path.join(opt.path, filledMask)))
            fs.writeFileSync(path.join(opt.path, filledMask), fileContent)
          }
          console.log(colors.green(`downloaded ${version}/${ns} to ${opt.path}...`))
        } catch (err) {
          err.message = 'Invalid content for "' + opt.format + '" format!\n' + (err.message || '')
          throw err
        }
      })
    }
  } else {
    if (opt.version) readUntranslatable(opt, [...new Set(downloads.map((d) => parseDownloadKey(d.key).namespace))])
    await mapLimit(downloads, 20, async (download) => {
      const { version, language, namespace } = parseDownloadKey(download.key)
      opt.isPrivate = download.isPrivate
      if (opt.namespace && opt.namespace !== namespace) return
      if (opt.namespaces && opt.namespaces.length > 0 && opt.namespaces.indexOf(namespace) < 0) return
      const { result: nsData, lastModified } = await getRemoteNamespace(opt, language, namespace)
      if (opt.skipEmpty && Object.keys(flatten(nsData)).length === 0) {
        return
      }
      let filledMask = fillPathMask(opt, language, namespace) + reversedFileExtensionsMap[opt.format]
      if (opt.version && opt.language && opt.languageFolderPrefix && filledMask.indexOf(path.sep) > 0) filledMask = filledMask.replace(opt.languageFolderPrefix + toLocalCode(opt, language), '')
      const file = opt.version ? path.join(opt.path, filledMask) : path.join(opt.path, version, filledMask)
      let converted
      try {
        converted = await convertToDesiredFormat(opt, namespace, language, nsData, lastModified, file)
      } catch (err) {
        err.message = 'Invalid content for "' + opt.format + '" format!\n' + (err.message || '')
        throw err
      }
      const fileContent = (opt.format !== 'xlsx' && !converted.endsWith('\n')) ? (converted + '\n') : converted
      mkdirp.sync(path.dirname(file))
      fs.writeFileSync(file, fileContent)
    })
    console.log(colors.green(`downloaded ${url} to ${opt.path}...`))
  }
}

async function handlePull (opt, toDownload) {
  // names from the project's stats: a legacy one with a '..' segment would write outside the target folder
  toDownload = toDownload.filter((d) => isWritableKey(`${opt.projectId}/${opt.version}/${d.language}/${d.namespace}`))
  const url = opt.apiEndpoint + '/pull/' + opt.projectId + '/' + opt.version

  if (opt.format === 'xcstrings') {
    const downloadsByNamespace = Object.create(null) // no prototype, as in handleDownload
    toDownload.forEach((download) => {
      const { namespace } = download
      downloadsByNamespace[namespace] = downloadsByNamespace[namespace] || []
      downloadsByNamespace[namespace].push(download)
    })
    await mapLimit(Object.keys(downloadsByNamespace), 5, async (namespace) => {
      if (opt.namespace && opt.namespace !== namespace) return
      if (opt.namespaces && opt.namespaces.length > 0 && opt.namespaces.indexOf(namespace) < 0) return
      const locizeData = {
        sourceLng: opt.referenceLanguage,
        resources: {}
      }
      await mapLimit(downloadsByNamespace[namespace], 5, async (download) => {
        const { language } = download
        opt.raw = true
        const { result: nsData } = await getRemoteNamespace(opt, language, namespace)
        if (opt.skipEmpty && Object.keys(flatten(nsData)).length === 0) {
          return
        }
        locizeData.resources[language] = nsData
      })
      try {
        // the catalog comes as text (locize-xcstrings 2.0.0 and later), written as is, as by handleDownload above and
        // sync.js (downloadAll)
        const converted = xcstrings.locize2xcstrings(locizeData)
        const filledMask = opt.pathMask.replace(`${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}`, '').replace(`${opt.pathMaskInterpolationPrefix}namespace${opt.pathMaskInterpolationSuffix}`, namespace) + reversedFileExtensionsMap[opt.format]
        const fileContent = (opt.format !== 'xlsx' && !converted.endsWith('\n')) ? (converted + '\n') : converted
        mkdirp.sync(path.dirname(path.join(opt.path, filledMask)))
        fs.writeFileSync(path.join(opt.path, filledMask), fileContent)
        console.log(colors.green(`downloaded ${opt.version}/${namespace} to ${opt.path}...`))
      } catch (err) {
        err.message = 'Invalid content for "' + opt.format + '" format!\n' + (err.message || '')
        throw err
      }
    })
  } else {
    readUntranslatable(opt, [...new Set(toDownload.map((d) => d.namespace))])
    await mapLimit(toDownload, 5, async (download) => {
      const lng = download.language
      const namespace = download.namespace
      if (opt.namespace && opt.namespace !== namespace) return
      if (opt.namespaces && opt.namespaces.length > 0 && opt.namespaces.indexOf(namespace) < 0) return
      const { result: nsData, lastModified } = await getRemoteNamespace(opt, lng, namespace)
      if (opt.skipEmpty && Object.keys(flatten(nsData)).length === 0) {
        return
      }
      const file = path.join(opt.path, fillPathMask(opt, lng, namespace) + reversedFileExtensionsMap[opt.format])
      let converted
      try {
        converted = await convertToDesiredFormat(opt, namespace, lng, nsData, lastModified, file)
      } catch (err) {
        err.message = 'Invalid content for "' + opt.format + '" format!\n' + (err.message || '')
        throw err
      }
      const fileContent = (opt.format !== 'xlsx' && !converted.endsWith('\n')) ? (converted + '\n') : converted
      mkdirp.sync(path.dirname(file))
      fs.writeFileSync(file, fileContent)
    })
    console.log(colors.green(`downloaded ${url} to ${opt.path}...`))
  }
}

// handleError removed (unused)

const filterDownloadsLanguages = (opt, downloads) => {
  if (opt.languages) {
    downloads = downloads.filter((d) => {
      const { language, namespace } = parseDownloadKey(d.key)
      return opt.languages.indexOf(language) > -1 && (!opt.namespace || opt.namespace === namespace)
    })
  }
  return downloads
}

const filterDownloads = (opt, downloads) => {
  downloads = downloads.filter((d) => isWritableKey(d.key))
  if (opt.skipEmpty) return filterDownloadsLanguages(opt, downloads.filter((d) => d.size > 2))
  if (downloads.length < 1) return downloads

  const allNamespaces = []
  // no prototype: a language lacks a namespace named constructor or toString unless it lists one, as any other
  const downloadMap = Object.create(null)
  downloads.forEach((d) => {
    const { projectId: p, version: v, language: l, namespace: n } = parseDownloadKey(d.key)
    downloadMap[p] = downloadMap[p] || Object.create(null)
    downloadMap[p][v] = downloadMap[p][v] || Object.create(null)
    downloadMap[p][v][l] = downloadMap[p][v][l] || Object.create(null)
    downloadMap[p][v][l][n] = d
    if (allNamespaces.indexOf(n) < 0) allNamespaces.push(n)
  })
  Object.keys(downloadMap).forEach((projectId) => {
    Object.keys(downloadMap[projectId]).forEach((version) => {
      Object.keys(downloadMap[projectId][version]).forEach((language) => {
        allNamespaces.forEach((namespace) => {
          if (!downloadMap[projectId][version][language][namespace]) {
            downloads.push({
              url: `${opt.apiEndpoint}/${projectId}/${version}/${language}/${namespace}`,
              key: `${projectId}/${version}/${language}/${namespace}`,
              lastModified: '1960-01-01T00:00:00.000Z',
              size: 0
            })
          }
        })
      })
    })
  })
  return filterDownloadsLanguages(opt, downloads)
}

async function continueToDownload (opt) {
  let url = opt.apiEndpoint + '/download/' + opt.projectId

  if (opt.namespace && opt.namespace.indexOf(',') > 0 && opt.namespace.indexOf(' ') < 0) {
    opt.namespaces = opt.namespace.split(',')
    delete opt.namespace
  }

  if (opt.version) {
    url += '/' + opt.version
    if (!opt.languages && opt.language) {
      url += '/' + encodeURIComponent(opt.language)
      if (opt.namespace) {
        url += '/' + encodeURIComponent(opt.namespace)
      }
    }
  }

  if (opt.clean) cleanPath(opt)
  mkdirp.sync(opt.path)
  console.log(colors.yellow(`downloading ${url} to ${opt.path}...`))
  await getRemoteLanguages(opt)
  if (!opt.unpublished) {
    let { res, obj, err } = await request(url, {
      method: 'get',
      headers: opt.apiKey
        ? {
            Authorization: opt.apiKey
          }
        : undefined
    })
    let downloadsObj = obj
    if (res && res.status === 401) {
      opt.apiKey = null
      const { res: res2, obj: obj2, err: err2 } = await request(url, {
        method: 'get',
      })
      downloadsObj = obj2
      res = res2
      err = err2
    }
    downloadsObj = filterDownloads(opt, downloadsObj || [])
    if (downloadsObj.length > 0) {
      await handleDownload(opt, url, err, res, downloadsObj)
      return
    }
    const stats = await getProjectStats(opt)
    if (!stats) throw new Error('Nothing found!')
    if (!stats[opt.version]) throw new Error(`Version "${opt.version}" not found!`)
    downloadsObj = filterDownloads(opt, downloadsObj || [])
    await handleDownload(opt, url, err, res, downloadsObj)
    return
  }
  const stats = await getProjectStats(opt)
  if (!stats) throw new Error('Nothing found!')
  if (!stats[opt.version]) throw new Error(`Version "${opt.version}" not found!`)
  const toDownload = []
  const lngsToCheck = opt.language ? [opt.language] : Object.keys(stats[opt.version])
  lngsToCheck.forEach((l) => {
    // the stats of a namespace as an own property: constructor or toString is no namespace of the project's just
    // because every object has one
    const statsOf = (n) => Object.hasOwn(stats[opt.version][l], n) ? stats[opt.version][l][n] : undefined
    if (opt.namespaces) {
      opt.namespaces.forEach((n) => {
        if (!statsOf(n)) return
        if (opt.skipEmpty && statsOf(n).segmentsTranslated === 0) return
        toDownload.push({ language: l, namespace: n })
      })
    } else if (opt.namespace) {
      if (!statsOf(opt.namespace)) return
      if (opt.skipEmpty && statsOf(opt.namespace).segmentsTranslated === 0) return
      toDownload.push({ language: l, namespace: opt.namespace })
    } else {
      Object.keys(stats[opt.version][l]).forEach((n) => {
        if (opt.skipEmpty && stats[opt.version][l][n].segmentsTranslated === 0) return
        toDownload.push({ language: l, namespace: n })
      })
    }
  })
  await handlePull(opt, toDownload)
}

async function download (opt) {
  opt.format = opt.format || 'json'
  if (!reversedFileExtensionsMap[opt.format]) {
    throw new Error(`${opt.format} is not a valid format!`)
  }
  if (opt.skipEmpty === undefined) opt.skipEmpty = true
  opt.apiEndpoint = opt.apiEndpoint || 'https://api.locize.app'
  opt.version = opt.version || 'latest'
  opt.languageFolderPrefix = opt.languageFolderPrefix || ''
  opt.path = opt.path || opt.target
  opt.pathMaskInterpolationPrefix = opt.pathMaskInterpolationPrefix || '{{'
  opt.pathMaskInterpolationSuffix = opt.pathMaskInterpolationSuffix || '}}'
  opt.pathMask = opt.pathMask || `${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}${path.sep}${opt.pathMaskInterpolationPrefix}namespace${opt.pathMaskInterpolationSuffix}`
  useLocalSeparators(opt)
  opt.pathMask = opt.pathMask.replace(`${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}`, `${opt.languageFolderPrefix}${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}`)
  if (opt.overriddenOnly) {
    opt.unpublished = true
  }
  if (opt.unpublished && !opt.apiKey) {
    throw new Error('Please provide also an api-key!')
  }
  // marked values leave a gettext file as "#, fuzzy": the unpublished rows are pulled raw for it
  if (opt.unpublished && formats.GETTEXT_FORMATS.indexOf(opt.format) > -1) opt.raw = true
  const term = opt.workspace != null ? 'workspace' : 'branch'
  opt.branch = opt.workspace ?? opt.branch
  opt.term = term
  if (opt.branch === '') {
    throw new Error(`The ${term} name seems invalid!`)
  }
  if (opt.branch) {
    const branches = await getBranches(opt)
    let b
    if (isValidUuid(opt.branch)) b = branches.find((br) => br.id === opt.branch)
    if (!b) b = branches.find((br) => br.name === opt.branch)
    if (!b) {
      throw new Error(`${term === 'workspace' ? 'Workspace' : 'Branch'} ${opt.branch} not found!`)
    }
    opt.projectId = b.id
    opt.version = b.version
    await continueToDownload(opt)
    return
  }
  await continueToDownload(opt)
}

export default download
