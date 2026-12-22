import fs from 'node:fs'
import path from 'node:path'
import { mkdirp } from 'mkdirp'
import colors from 'colors'
import request from './request.js'
import flatten from 'flat'
import cloneDeep from 'lodash.clonedeep'
import getRemoteNamespace from './getRemoteNamespace.js'
import getRemoteLanguages, { waitForRemoteLanguages, noLanguagesYet } from './getRemoteLanguages.js'
import sourceLanguageStop from './sourceLanguageStop.js'
import convertToDesiredFormat from './convertToDesiredFormat.js'
import parseLocalLanguages from './parseLocalLanguages.js'
import parseLocalReference from './parseLocalReference.js'
import * as formats from './formats.js'
import deleteNamespace from './deleteNamespace.js'
import getProjectStats from './getProjectStats.js'
import xcstrings from 'locize-xcstrings'
import getBranches from './getBranches.js'
import isValidUuid from './isValidUuid.js'
import addLanguage from './addLanguage.js'
import { resolveGitCompareRef, getChangedKeysByNamespace, filterComparedToChangedKeys } from './gitChangedKeys.js'
import os from 'node:os'
import lngCodes from './lngs.js'
import { fillPathMask, pathMaskFor, toLocalCode, fromLocalCode, checkReferenceLanguagePathMask, useLocalSeparators } from './localPaths.js'
import { readUntranslatable } from './androidUntranslatable.js'
import cleanPath, { esc, maskSegmentPattern } from './cleanPath.js'
import parseDownloadKey, { isWritableKey } from './parseDownloadKey.js'

const reversedFileExtensionsMap = formats.reversedFileExtensionsMap

// concurrency-limited map: returns array of results
async function pMapLimit (items, limit, iterator) {
  if (!Array.isArray(items)) items = Array.from(items || [])
  const results = new Array(items.length)
  let i = 0
  const workers = new Array(Math.min(limit || 1, items.length)).fill(0).map(async () => {
    while (true) {
      const idx = i++
      if (idx >= items.length) break
      results[idx] = await iterator(items[idx], idx)
    }
  })
  await Promise.all(workers)
  return results
}

// concurrency-limited each (ignore results)
async function pEachLimit (items, limit, iterator) {
  await pMapLimit(items, limit, async (item, idx) => {
    await iterator(item, idx)
    return null
  })
}

// run array of functions returning Promises in series
async function pSeries (tasks) {
  const results = []
  for (const t of tasks) {
    // t may be a function that accepts no args and returns a Promise
    results.push(await t())
  }
  return results
}

const getDirectories = (srcpath) => {
  return fs.readdirSync(srcpath).filter((file) => {
    return fs.statSync(path.join(srcpath, file)).isDirectory()
  })
}

// the other side's value is read as an own property only: a key toString or constructor that one side lacked read the
// inherited function, so a plain sync neither added nor removed it (2026-12-03; the copy in missing.js likewise)
const ownValue = (obj, k) => Object.hasOwn(obj, k) ? obj[k] : undefined

export const compareNamespace = (local, remote, lastModifiedLocal, lastModifiedRemote) => {
  const wasLastChangedRemote = lastModifiedLocal && lastModifiedRemote && lastModifiedLocal.getTime() < lastModifiedRemote.getTime()
  const diff = {
    toAdd: [],
    toAddLocally: [],
    toUpdate: [],
    toUpdateLocally: [],
    toRemove: [],
    toRemoveLocally: []
  }
  local = local || {}
  remote = remote || {}
  Object.keys(local).forEach((k) => {
    const l = local[k]
    const r = ownValue(remote, k)
    if (r === '' && l === '') return
    if (!r) {
      if (wasLastChangedRemote) {
        diff.toRemoveLocally.push(k) // will download later
      } else {
        diff.toAdd.push(k)
      }
    }
    if (
      r && (
        (typeof l === 'object' && l && l.value && r !== l.value) ||
        (typeof l !== 'object' && r !== l)
      )
    ) {
      if (wasLastChangedRemote) {
        diff.toUpdateLocally.push(k) // will download later
      } else {
        diff.toUpdate.push(k)
      }
    }
  })
  Object.keys(remote).forEach((k) => {
    const l = ownValue(local, k)
    if (l === '' && remote[k] === '') return
    if (!l) {
      if (wasLastChangedRemote) {
        diff.toAddLocally.push(k) // will download later
      } else {
        diff.toRemove.push(k)
      }
    }
  })
  return diff
}

const doesDirectoryExist = (p) => {
  let directoryExists = false
  try {
    directoryExists = fs.statSync(p).isDirectory()
  } catch (e) {}
  return directoryExists
}

const getNamespaceNamesAvailableInReference = (opt, downloads) => {
  const nsNames = []
  downloads.forEach((d) => {
    if (d.isPrivate) return // not filled, as before: a placeholder is fetched on the public path
    const { language, namespace } = parseDownloadKey(d.key)
    if (language === opt.referenceLanguage) {
      nsNames.push(namespace)
    }
  })
  return nsNames
}

const ensureAllNamespacesInLanguages = (opt, remoteLanguages, downloads) => {
  const namespaces = getNamespaceNamesAvailableInReference(opt, downloads)

  remoteLanguages.forEach((lng) => {
    namespaces.forEach((n) => {
      const found = downloads.find((d) => d.key === `${opt.projectId}/${opt.version}/${lng}/${n}`)
      if (!found && isWritableKey(`${opt.projectId}/${opt.version}/${lng}/${n}`)) { // a language name from /languages
        downloads.push({
          key: `${opt.projectId}/${opt.version}/${lng}/${n}`,
          lastModified: '1960-01-01T00:00:00.000Z',
          size: 0,
          url: `${opt.apiEndpoint}/${opt.projectId}/${opt.version}/${lng}/${n}`
        })
      }
    })
  })
}

const cleanupLanguages = (opt, remoteLanguages) => {
  if (opt.pathMask.lastIndexOf(path.sep) < 0) return
  const dirs = getDirectories(opt.path).filter((dir) => dir.indexOf('.') !== 0)
  if (!opt.language && (!opt.languages || opt.languages.length === 0) && !opt.namespace && !opt.namespaces) {
    dirs
      .filter((lng) => {
        const lMask = `${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}`
        const startLIndex = opt.pathMask.indexOf(lMask)
        const restLMask = lng.substring((startLIndex || 0) + lMask.length)
        lng = lng.substring(startLIndex || 0, lng.lastIndexOf(restLMask))

        return lng !== opt.referenceLanguage &&
            !!lngCodes.find((c) => lng === c || lng.indexOf(c + '-') === 0)
      })
      .forEach((lng) => {
        const filledLngMask = opt.pathMask.replace(`${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}`, lng)
        let lngPath
        if (filledLngMask.lastIndexOf(path.sep) > 0) {
          lngPath = filledLngMask.substring(0, filledLngMask.lastIndexOf(path.sep))
        }
        if (doesDirectoryExist(path.join(opt.path, lngPath, 'CVS'))) return // special hack for CVS
        fs.rmSync(path.join(opt.path, lngPath), { recursive: true, force: true })
      })
  }
  remoteLanguages.forEach((lng) => {
    if (opt.language && opt.language !== lng) return
    if (opt.languages && opt.languages.length > 0 && opt.languages.indexOf(lng) < 0) return
    const filledLngMask = pathMaskFor(opt, lng).replace(`${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}`, toLocalCode(opt, lng))
    let lngPath
    if (filledLngMask.lastIndexOf(path.sep) > 0) {
      lngPath = filledLngMask.substring(0, filledLngMask.lastIndexOf(path.sep))
    }
    if (lngPath && lngPath.indexOf(`${opt.pathMaskInterpolationPrefix}namespace${opt.pathMaskInterpolationSuffix}`) < 0) mkdirp.sync(path.join(opt.path, lngPath))
  })
}

const listKeys = (keys) => keys.length <= 50 ? keys.join(', ') : `${keys.slice(0, 50).join(', ')} ... and ${keys.length - 50} more`

// what downloadAll writes when languages or namespaces are given; the reference language always comes along
const isDownloaded = (opt, language, namespace) => {
  if (opt.language && opt.language !== language && language !== opt.referenceLanguage) return false
  if (opt.languages && opt.languages.length > 0 && opt.languages.indexOf(language) < 0 && language !== opt.referenceLanguage) return false
  if (opt.namespace && opt.namespace !== namespace) return false
  if (opt.namespaces && opt.namespaces.length > 0 && opt.namespaces.indexOf(namespace) < 0) return false
  return true
}

// The texts that differ and that this sync does not send as they are, so the download at the end puts the ones from
// Locize into the file. Which side changed is not known here, only with --compare-modification-time (toUpdateLocally).
// An empty local text counts as missing: its key is removed or skipped, and that has its own line.
const textsNotSent = (opt, ns, differing) => {
  if (!isDownloaded(opt, ns.language, ns.namespace)) return []
  // a review proposal leaves the text in Locize as it is until someone accepts it
  const isProposal = opt.review && ns.language !== opt.referenceLanguage
  const sent = new Set(opt.updateValues && !isProposal ? ns.diff.toUpdate : [])
  const removed = new Set(ns.diff.toRemove)
  return differing.filter((k) => !sent.has(k) && !removed.has(k))
}

const backupDeleted = (opt, ns, now) => {
  if (opt.dry || ns.diff.toRemove.length === 0) return
  let m = now.getMonth() + 1
  if (m < 10) m = `0${m}`
  let d = now.getDate()
  if (d < 10) d = `0${d}`
  let h = now.getHours()
  if (h < 10) h = `0${h}`
  let mi = now.getMinutes()
  if (mi < 10) mi = `0${mi}`
  let s = now.getSeconds()
  if (s < 10) s = `0${s}`
  const currentBackupPath = path.join(opt.backupDeletedPath, `${now.getFullYear()}${m}${d}-${h}${mi}${s}`)
  mkdirp.sync(currentBackupPath)
  const removingRemote = ns.diff.toRemove.reduce((prev, k) => {
    prev[k] = ns.remoteContent[k]
    return prev
  }, {})
  mkdirp.sync(path.join(currentBackupPath, ns.language))
  const content = JSON.stringify(removingRemote, null, 2)
  const fileContent = (opt.format !== 'xlsx' && !content.endsWith('\n')) ? (content + '\n') : content
  fs.writeFileSync(path.join(currentBackupPath, ns.language, `${ns.namespace}.json`), fileContent)
}

async function getDownloads (opt) {
  // replicates earlier behavior but returns a Promise that resolves to downloads array
  if (!opt.unpublished) {
    const url = opt.apiEndpoint + '/download/' + opt.projectId + '/' + opt.version
    const headers = opt.apiKey ? { Authorization: opt.apiKey } : undefined
    let { res, obj } = await request(url, { method: 'get', headers })
    if (res.status >= 300) {
      if (obj && (obj.errorMessage || obj.message)) {
        if (res.statusText && res.status) {
          throw new Error(res.statusText + ' (' + res.status + ') | ' + (obj.errorMessage || obj.message))
        }
        throw new Error((obj.errorMessage || obj.message))
      }
      throw new Error(res.statusText + ' (' + res.status + ')')
    }
    obj = obj.filter((d) => isWritableKey(d.key))
    if (obj.length > 0) {
      if (opt.skipEmpty) obj = obj.filter((d) => d.size > 2)
      return obj
    }

    const resStats = await getProjectStats(opt)
    const stats = resStats
    if (!stats) throw new Error('Nothing found!')
    if (!stats[opt.version]) throw new Error(`Version "${opt.version}" not found!`)
    return obj
  } else {
    const stats = await getProjectStats(opt)
    if (!stats) throw new Error('Nothing found!')
    if (!stats[opt.version]) throw new Error(`Version "${opt.version}" not found!`)

    const toDownload = []
    const lngsToCheck = opt.language ? [opt.language] : (opt.languages && opt.languages.length > 0) ? opt.languages : Object.keys(stats[opt.version])
    lngsToCheck.forEach((l) => {
      // the stats of a namespace as an own property: constructor or toString is no namespace of the project's just
      // because every object has one
      const statsOf = (n) => ownValue(stats[opt.version][l], n)
      if (opt.namespaces) {
        opt.namespaces.forEach((n) => {
          if (!statsOf(n)) return
          if (opt.skipEmpty && statsOf(n).segmentsTranslated === 0) return
          toDownload.push({
            url: `${opt.apiEndpoint}/${opt.projectId}/${opt.version}/${l}/${n}`,
            key: `${opt.projectId}/${opt.version}/${l}/${n}`,
            lastModified: '1960-01-01T00:00:00.000Z',
            size: 0
          })
        })
      } else if (opt.namespace) {
        if (!statsOf(opt.namespace)) return
        if (opt.skipEmpty && statsOf(opt.namespace).segmentsTranslated === 0) return
        toDownload.push({
          url: `${opt.apiEndpoint}/${opt.projectId}/${opt.version}/${l}/${opt.namespace}`,
          key: `${opt.projectId}/${opt.version}/${l}/${opt.namespace}`,
          lastModified: '1960-01-01T00:00:00.000Z',
          size: 0
        })
      } else {
        Object.keys(stats[opt.version][l]).forEach((n) => {
          if (opt.skipEmpty && stats[opt.version][l][n].segmentsTranslated === 0) return
          toDownload.push({
            url: `${opt.apiEndpoint}/${opt.projectId}/${opt.version}/${l}/${n}`,
            key: `${opt.projectId}/${opt.version}/${l}/${n}`,
            lastModified: '1960-01-01T00:00:00.000Z',
            size: 0
          })
        })
      }
    })
    return toDownload.filter((d) => isWritableKey(d.key)) // names from the stats, as the listing's keys above
  }
}

async function compareNamespaces (opt, localNamespaces) {
  // previously used async.mapLimit -> pMapLimit
  const limit = 20
  return pMapLimit(localNamespaces, limit, async (ns) => {
    const { result: remoteNamespace, lastModified } = await getRemoteNamespace(opt, ns.language, ns.namespace)
    const diff = compareNamespace(ns.content, remoteNamespace, opt.compareModificationTime ? ns.mtime : undefined, opt.compareModificationTime ? lastModified : undefined)
    ns.diff = diff
    ns.remoteContent = remoteNamespace
    return ns
  })
}

async function downloadAll (opt, remoteLanguages, omitRef = false, manipulate) {
  if (!opt.dry && opt.format !== 'xcstrings') cleanupLanguages(opt, remoteLanguages)

  let downloads = await getDownloads(opt)

  ensureAllNamespacesInLanguages(opt, remoteLanguages, downloads)

  if (omitRef) {
    downloads = downloads.filter((d) => parseDownloadKey(d.key).language !== opt.referenceLanguage)
  }

  if (opt.format === 'xcstrings') { // 1 file per namespace including all languages
    // no prototype: a namespace named constructor or toString is a namespace of its own, not the built-in
    const downloadsByNamespace = Object.create(null)
    downloads.forEach((download) => {
      const { namespace } = parseDownloadKey(download.key)
      downloadsByNamespace[namespace] = downloadsByNamespace[namespace] || []
      downloadsByNamespace[namespace].push(download)
    })

    const namespaceKeys = Object.keys(downloadsByNamespace)
    const concurrency = opt.unpublished ? 5 : 20

    await pEachLimit(namespaceKeys, concurrency, async (namespace) => {
      const locizeData = {
        sourceLng: opt.referenceLanguage,
        resources: {}
      }

      const entries = downloadsByNamespace[namespace]
      await pEachLimit(entries, opt.unpublished ? 5 : 20, async (download) => {
        const { language } = parseDownloadKey(download.key)
        opt.isPrivate = download.isPrivate

        if (!isDownloaded(opt, language, namespace)) return

        if (opt.unpublished) opt.raw = true
        const { result: ns } = await getRemoteNamespace(opt, language, namespace)

        if (opt.skipEmpty && Object.keys(flatten(ns)).length === 0) {
          return
        }

        if (manipulate && typeof manipulate === 'function') manipulate(language, namespace, ns)

        locizeData.resources[language] = ns
      })

      try {
        const converted = xcstrings.locize2xcstrings(locizeData)

        const filledMask = opt.pathMask.replace(`${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}`, '').replace(`${opt.pathMaskInterpolationPrefix}namespace${opt.pathMaskInterpolationSuffix}`, namespace) + reversedFileExtensionsMap[opt.format]
        if (opt.dry) return
        if (opt.pathMask.indexOf(`${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}`) > opt.pathMask.indexOf(`${opt.pathMaskInterpolationPrefix}namespace${opt.pathMaskInterpolationSuffix}`) && filledMask.lastIndexOf(path.sep) > 0) {
          mkdirp.sync(path.join(opt.path, filledMask.substring(0, filledMask.lastIndexOf(path.sep))))
        }
        const parentDir = path.dirname(path.join(opt.path, filledMask))
        mkdirp.sync(parentDir)
        const fileContent = (opt.format !== 'xlsx' && !converted.endsWith('\n')) ? (converted + '\n') : converted
        await fs.promises.writeFile(path.join(opt.path, filledMask), fileContent)
      } catch (e) {
        e.message = 'Invalid content for "' + opt.format + '" format!\n' + (e.message || '')
        throw e
      }
    })
  } else { // 1 file per namespace/lng
    const concurrency = opt.unpublished ? 5 : 20
    // marked values leave a gettext file as "#, fuzzy": the unpublished rows are pulled raw for it
    if (opt.unpublished && formats.GETTEXT_FORMATS.indexOf(opt.format) > -1) opt.raw = true
    if (!opt.dry) readUntranslatable(opt, [...new Set(downloads.map((d) => parseDownloadKey(d.key).namespace))])
    await pEachLimit(downloads, concurrency, async (download) => {
      const { language, namespace } = parseDownloadKey(download.key)
      opt.isPrivate = download.isPrivate

      if (!isDownloaded(opt, language, namespace)) return

      const { result: ns, lastModified } = await getRemoteNamespace(opt, language, namespace)

      if (opt.skipEmpty && Object.keys(flatten(ns)).length === 0) {
        return
      }

      if (manipulate && typeof manipulate === 'function') manipulate(language, namespace, ns)

      const filledMask = fillPathMask(opt, language, namespace) + reversedFileExtensionsMap[opt.format]
      const converted = await convertToDesiredFormat(opt, namespace, language, ns, lastModified, path.join(opt.path, filledMask))
      // convertToDesiredFormatP either resolves converted or throws
      let convertedText = converted
      if (Array.isArray(converted) && converted.length === 1) convertedText = converted[0]

      if (opt.dry) return
      const lngPathMask = pathMaskFor(opt, language)
      if (lngPathMask.indexOf(`${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}`) > lngPathMask.indexOf(`${opt.pathMaskInterpolationPrefix}namespace${opt.pathMaskInterpolationSuffix}`) && filledMask.lastIndexOf(path.sep) > 0) {
        mkdirp.sync(path.join(opt.path, filledMask.substring(0, filledMask.lastIndexOf(path.sep))))
      }
      const parentDir = path.dirname(path.join(opt.path, filledMask))
      mkdirp.sync(parentDir)
      const fileContent = (opt.format !== 'xlsx' && !convertedText.endsWith('\n')) ? (convertedText + '\n') : convertedText
      await fs.promises.writeFile(path.join(opt.path, filledMask), fileContent)
    })
  }
}

async function update (opt, lng, ns, shouldOmit = false) {
  const data = {}
  if (!opt.skipDelete) {
    ns.diff.toRemove.forEach((k) => { data[k] = null })
  }
  ns.diff.toAdd.forEach((k) => { data[k] = ns.content[k] })
  if (opt.updateValues) {
    ns.diff.toUpdate.forEach((k) => { data[k] = ns.content[k] })
  }

  /**
   * --needs-review: the values go live as usual, marked so the editor lists
   * them in the review queue until a reviewer confirms them. Target languages
   * only (like --review), and pointless on proposals (the api strips the mark).
   * @See https://www.locize.com/docs/review-workflow (Marking values as needing review)
   */
  if (opt.needsReview && !opt.review && lng !== opt.referenceLanguage) {
    Object.keys(data).forEach((k) => {
      if (typeof data[k] === 'string') data[k] = { value: data[k], needsReview: true }
    })
  }
  // "#, fuzzy" entries of a .po file arrive marked as needing review the same
  // way (target languages only; a proposal push carries no mark)
  if (ns.needsReviewKeys && ns.needsReviewKeys.size > 0 && !opt.review && lng !== opt.referenceLanguage) {
    ns.needsReviewKeys.forEach((k) => {
      if (typeof data[k] === 'string') data[k] = { value: data[k], needsReview: true }
    })
  }
  // a .po entry's msgctxt also becomes the key's context, so translators and the AI see it: only on
  // keys this sync adds, whose context is empty by definition (the comparison above read the remote
  // through /pull); an existing key keeps its context, and migrate, which reads nothing, sends none
  if (opt.format === 'po' || opt.format === 'gettext') {
    ns.diff.toAdd.forEach((k) => {
      const text = formats.gettextContextOf(k)
      if (!text || data[k] === undefined || data[k] === null) return
      data[k] = typeof data[k] === 'string' ? { value: data[k], context: { text } } : { ...data[k], context: { text } }
    })
  }

  const keysToSend = Object.keys(data).length
  if (keysToSend === 0) return

  if (opt.dry) return

  const payloadKeysLimit = 1000

  async function send (d, so) {
    const queryParams = new URLSearchParams()
    if (opt.autoTranslate === true && lng === opt.referenceLanguage) {
      /** @See https://www.locize.com/docs/integration/api/#update-or-remove-translations (Optional autotranslate) */
      queryParams.append('autotranslate', 'true')
    } else if (opt.autoTranslate === false && lng === opt.referenceLanguage) {
      queryParams.append('autotranslate', 'false')
    }
    if (typeof opt.autoTranslateReview === 'boolean' && lng === opt.referenceLanguage) {
      queryParams.append('autotranslatereview', String(opt.autoTranslateReview))
    }
    /**
     * Push target languages as review proposals instead of writing them:
     * the values only go live once someone accepts them in the editor.
     * @See https://www.locize.com/docs/integration/api/#update-or-remove-translations (Optional review)
     *
     * Never for the reference language: that is where new keys come from, and
     * the api refuses review for a language that has no review proposals anyway.
     */
    if (opt.review && lng !== opt.referenceLanguage) {
      queryParams.append('review', 'true')
    }
    if (opt.autoTranslateLanguages && opt.autoTranslateLanguages.length > 0 && lng === opt.referenceLanguage) {
      queryParams.append('autotranslatelanguages', opt.autoTranslateLanguages.join(','))
    }
    if (so) {
      queryParams.append('omitstatsgeneration', 'true')
    }

    const queryString = queryParams.size > 0 ? '?' + queryParams.toString() : ''

    // retry once on 504
    let isRetrying = false
    while (true) {
      const { res, obj } = await request(opt.apiEndpoint + '/update/' + opt.projectId + '/' + opt.version + '/' + lng + '/' + ns.namespace + queryString, {
        method: 'post',
        body: d,
        headers: {
          Authorization: opt.apiKey
        }
      })
      const cliInfo = res.headers.get('x-cli-info')
      if (cliInfo && cliInfo !== opt.lastShownCliInfo) {
        console.log(colors.yellow(cliInfo))
        opt.lastShownCliInfo = cliInfo
      }
      if (res.status === 504 && !isRetrying) {
        isRetrying = true
        await new Promise((resolve) => setTimeout(resolve, 3000))
        continue
      }
      if (res.status >= 300 && res.status !== 412) {
        if (obj && (obj.errorMessage || obj.message)) {
          throw new Error((obj.errorMessage || obj.message))
        }
        throw new Error(res.statusText + ' (' + res.status + ')')
      }
      await new Promise((resolve) => setTimeout(resolve, 1000))
      return
    }
  }

  if (keysToSend > payloadKeysLimit) {
    const tasks = []
    const keysInObj = Object.keys(data)

    while (keysInObj.length > payloadKeysLimit) {
      const pagedData = {}
      keysInObj.splice(0, payloadKeysLimit).forEach((k) => { pagedData[k] = data[k] })
      const hasMoreKeys = keysInObj.length > 0
      tasks.push(async () => send(pagedData, hasMoreKeys ? true : shouldOmit))
    }

    if (keysInObj.length === 0) return

    const finalPagedData = {}
    keysInObj.splice(0, keysInObj.length).forEach((k) => { finalPagedData[k] = data[k] })
    tasks.push(async () => send(finalPagedData, shouldOmit))

    // run tasks in series (as original async.series)
    await pSeries(tasks)
    return
  }

  await send(data, shouldOmit)
}

async function handleSync (opt, remoteLanguages, localNamespaces) {
  if (!localNamespaces || localNamespaces.length === 0) {
    await downloadAll(opt, remoteLanguages, false)
    return
  }

  const downloads = await getDownloads(opt)
  opt.isPrivate = downloads.length > 0 && downloads[0].isPrivate

  const localMissingNamespaces = checkForMissingLocalNamespaces(downloads, localNamespaces, opt)

  const compared = await compareNamespaces(opt, localNamespaces)
  // every text that differs, also those --changed-only leaves out below: the download writes them all
  const differing = new Map(compared.map((ns) => [ns, ns.diff.toUpdate]))

  if (opt.changedOnly) {
    // changed keys are computed from the reference-language (source) files only
    const referenceNamespaces = localNamespaces.filter((n) => n.language === opt.referenceLanguage)
    const changedKeysByNamespace = await getChangedKeysByNamespace(opt, referenceNamespaces)
    let totalChanged = 0
    changedKeysByNamespace.forEach((keys) => { totalChanged += keys.size })
    console.log(colors.grey(`restricting to ${totalChanged} key(s) changed compared to ${opt.gitBaseName}...`))
    filterComparedToChangedKeys(compared, changedKeysByNamespace)
  }

  const onlyToUpdate = compared.filter((ns) => ns.diff.toAdd.concat(opt.skipDelete ? [] : ns.diff.toRemove).concat(ns.diff.toUpdate).length > 0)

  const lngsInReqs = []
  const nsInReqs = []
  onlyToUpdate.forEach((n) => {
    if (lngsInReqs.indexOf(n.language) < 0) {
      lngsInReqs.push(n.language)
    }
    if (nsInReqs.indexOf(n.namespace) < 0) {
      nsInReqs.push(n.namespace)
    }
  })
  const shouldOmit = lngsInReqs.length > 5 || nsInReqs.length > 5

  let wasThereSomethingToUpdate = opt.autoTranslate || false
  let suggestBackupTip = false
  let suggestUpdateValuesTip = false

  async function updateComparedNamespaces () {
    const now = new Date()
    const concurrency = Math.max(1, Math.round(os.cpus().length / 2))
    await pEachLimit(compared, concurrency, async (ns) => {
      if (ns.diff.toRemove.length > 0) {
        if (opt.skipDelete) {
          console.log(colors.bgRed(`skipping the removal of ${ns.diff.toRemove.length} keys in ${ns.language}/${ns.namespace}...`))
          if (opt.dry) console.log(colors.bgRed(`skipped to remove ${ns.diff.toRemove.join(', ')} in ${ns.language}/${ns.namespace}...`))
        } else {
          console.log(colors.red(`${opt.dry ? 'would remove' : 'removing'} ${ns.diff.toRemove.length} keys in ${ns.language}/${ns.namespace}: ${listKeys(ns.diff.toRemove)}`))
          if (!opt.dry && opt.backupDeletedPath) backupDeleted(opt, ns, now)
          if (!opt.dry && !opt.backupDeletedPath) suggestBackupTip = true
        }
      }
      if (ns.diff.toRemoveLocally.length > 0) {
        console.log(colors.red(`${opt.dry ? 'would remove' : 'removing'} ${ns.diff.toRemoveLocally.length} keys in ${ns.language}/${ns.namespace} locally: ${listKeys(ns.diff.toRemoveLocally)}`))
      }
      if (ns.diff.toAdd.length > 0) {
        console.log(colors.green(`adding ${ns.diff.toAdd.length} keys in ${ns.language}/${ns.namespace}...`))
        if (opt.dry) console.log(colors.green(`would add ${ns.diff.toAdd.join(', ')} in ${ns.language}/${ns.namespace}...`))
      }
      if (ns.diff.toAddLocally.length > 0) {
        if (opt.skipDelete) {
          console.log(colors.bgGreen(`skipping the addition of ${ns.diff.toAddLocally.length} keys in ${ns.language}/${ns.namespace} locally...`))
          if (opt.dry) console.log(colors.bgGreen(`skipped the addition of ${ns.diff.toAddLocally.join(', ')} in ${ns.language}/${ns.namespace} locally...`))
        } else {
          console.log(colors.green(`adding ${ns.diff.toAddLocally.length} keys in ${ns.language}/${ns.namespace} locally...`))
          if (opt.dry) console.log(colors.green(`would add ${ns.diff.toAddLocally.join(', ')} in ${ns.language}/${ns.namespace} locally...`))
        }
      }
      if (opt.updateValues) {
        if (ns.diff.toUpdate.length > 0) {
          console.log(colors.yellow(`updating ${ns.diff.toUpdate.length} keys in ${ns.language}/${ns.namespace}${opt.autoTranslate ? ' with automatic translation' : ''}...`))
          if (opt.dry) console.log(colors.yellow(`would update ${ns.diff.toUpdate.join(', ')} in ${ns.language}/${ns.namespace}...`))
        }
      }
      // the download below writes these too, with or without --update-values
      if (ns.diff.toUpdateLocally.length > 0) {
        console.log(colors.yellow(`updating ${ns.diff.toUpdateLocally.length} keys in ${ns.language}/${ns.namespace} locally...`))
        if (opt.dry) console.log(colors.yellow(`would update ${ns.diff.toUpdateLocally.join(', ')} in ${ns.language}/${ns.namespace} locally...`))
      }
      const notSent = textsNotSent(opt, ns, differing.get(ns))
      if (notSent.length > 0) {
        console.log(colors.yellow(`${notSent.length} texts in ${ns.language}/${ns.namespace} differ from Locize, your file ${opt.dry ? 'would get' : 'gets'} the texts from Locize: ${listKeys(notSent)}`))
        // no tip where --update-values would not help: --clean and --clean-local-files remove the files before they are read
        if (!opt.updateValues && !opt.review && !opt.clean && !opt.cleanLocalFiles && notSent.some((k) => ns.diff.toUpdate.includes(k))) suggestUpdateValuesTip = true
      }
      // changed texts count too: without the longer wait below, the download fetched the text from before this update and
      // wrote it into the file, and the next sync sent that old text to Locize
      const somethingToUpdate = ns.diff.toAdd.concat(opt.skipDelete ? [] : ns.diff.toRemove).concat(opt.updateValues ? ns.diff.toUpdate : []).length > 0
      if (!somethingToUpdate) console.log(colors.grey(`nothing to update for ${ns.language}/${ns.namespace}`))
      if (!wasThereSomethingToUpdate && somethingToUpdate) wasThereSomethingToUpdate = true

      await update(opt, ns.language, ns, shouldOmit)
      if (ns.diff.toRemove.length === 0 || ns.language !== opt.referenceLanguage) return
      const nsOnlyRemove = cloneDeep(ns)
      nsOnlyRemove.diff.toAdd = []
      nsOnlyRemove.diff.toUpdate = []
      await pEachLimit(remoteLanguages, Math.max(1, Math.round(os.cpus().length / 2)), async (lng) => {
        await update(opt, lng, nsOnlyRemove, shouldOmit)
      })
    })

    if (suggestBackupTip) console.log(colors.yellow('tip: use -B <path> (--backup-deleted-path) to keep a local backup of removed segments'))
    if (suggestUpdateValuesTip) {
      console.log(colors.yellow(opt.dry
        ? 'tip: with --update-values true, sync sends your texts instead and replaces the ones in Locize'
        : 'tip: to send your texts instead and replace the ones in Locize, restore your files and run sync with --update-values true'))
    }

    console.log(colors.grey('syncing...'))

    async function down () {
      await new Promise((resolve) => setTimeout(resolve, wasThereSomethingToUpdate && !opt.dry ? (opt.autoTranslate ? 10000 : 5000) : 0))
      await downloadAll(opt, remoteLanguages, false,
        opt.skipDelete
          ? (lng, namespace, ns) => {
              const found = compared.find((n) => n.namespace === namespace && n.language === lng)
              if (found && found.diff) {
                if (found.diff.toAddLocally && found.diff.toAddLocally.length > 0) {
                  found.diff.toAddLocally.forEach((k) => {
                    delete ns[k]
                  })
                }
                if (found.diff.toRemove && found.diff.toRemove.length > 0) {
                  found.diff.toRemove.forEach((k) => {
                    delete ns[k]
                  })
                }
              }
            }
          : undefined
      )
    }

    if (!shouldOmit) return down()
    if (opt.dry) return down()

    // optimize stats generation...
    const url = opt.apiEndpoint + '/stats/project/regenerate/' + opt.projectId + '/' + opt.version + (lngsInReqs.length === 1 ? `/${lngsInReqs[0]}` : '') + (nsInReqs.length === 1 ? `?namespace=${nsInReqs[0]}` : '')
    const { res, obj } = await request(url, {
      method: 'post',
      body: {},
      headers: {
        Authorization: opt.apiKey
      }
    })
    if (res.status >= 300 && res.status !== 412) {
      if (obj && (obj.errorMessage || obj.message)) {
        throw new Error((obj.errorMessage || obj.message))
      }
      throw new Error(res.statusText + ' (' + res.status + ')')
    }
    return down()
  }

  if (opt.deleteRemoteNamespace && localMissingNamespaces.length > 0) {
    wasThereSomethingToUpdate = true
    await pEachLimit(localMissingNamespaces, 20, async (n) => {
      if (opt.dry) {
        console.log(colors.red(`would delete complete namespace ${n.namespace}...`))
        return
      }
      console.log(colors.red(`deleting complete namespace ${n.namespace}...`))
      await deleteNamespace({
        apiEndpoint: opt.apiEndpoint,
        apiKey: opt.apiKey,
        projectId: opt.projectId,
        version: opt.version,
        namespace: n.namespace
      })
    })
    return updateComparedNamespaces()
  }
  return updateComparedNamespaces()
}

const checkForMissingLocalNamespaces = (downloads, localNamespaces, opt) => {
  const localMissingNamespaces = []
  downloads.forEach((d) => {
    // the key, not the URL: the URL carries the namespace encoded ('my%20ns'), which no local name matches, and
    // --delete-remote-namespace then deleted 'my ns'
    const { language, namespace } = parseDownloadKey(d.key)
    // the local reader lists one folder level, so it never finds a namespace with '/': never report one as missing
    if (namespace.includes('/')) return
    if (language === opt.referenceLanguage) {
      const foundLocalNamespace = localNamespaces.find((n) => n.namespace === namespace && n.language === language)
      if (!foundLocalNamespace) {
        localMissingNamespaces.push({
          language,
          namespace
        })
      }
    }
  })
  return localMissingNamespaces
}

// A folder name shaped like a language tag: 1-3 letters plus optional subtags
// (en, pt_br, zh-Hant-HK, x-pseudo). `node_modules`, `dist` or `.git` never match.
const LANGUAGE_TAG = /^[a-z]{1,3}(?:[_-][a-z0-9]{2,8})*$/i
const isKnownLanguage = (lng) => {
  const l = lng.toLowerCase()
  return !!lngCodes.find((c) => l === c || l.indexOf(c + '-') === 0 || l.indexOf(c + '_') === 0)
}
const listEntries = (dir) => {
  try {
    return fs.readdirSync(dir)
  } catch (err) {
    return []
  }
}

/**
 * Discovers which languages the local files intend, independent of the remote
 * state: explicit --language/--languages win; otherwise the language folders
 * under opt.path (only when the path mask starts with the language segment —
 * the default `{{language}}/{{namespace}}` layout).
 */
const discoverLocalLanguages = (opt, remoteLanguages) => {
  if (opt.languages && opt.languages.length > 0) return [...opt.languages]
  if (opt.language) return [opt.language]
  const languageToken = `${opt.pathMaskInterpolationPrefix || '{{'}language${opt.pathMaskInterpolationSuffix || '}}'}`
  const pathMask = opt.pathMask || `${languageToken}${path.sep}{{namespace}}`
  if (!pathMask.startsWith(`${opt.languageFolderPrefix || ''}${languageToken}`)) return []
  let dirs
  try {
    dirs = fs.readdirSync(opt.path)
      .filter((file) => fs.statSync(path.join(opt.path, file)).isDirectory())
      .map((dir) => ({ dir, lng: fromLocalCode(opt, opt.languageFolderPrefix ? dir.replace(opt.languageFolderPrefix, '') : dir, remoteLanguages) }))
  } catch (err) {
    return []
  }
  // Only folders that are languages become languages (this gates the creation
  // of languages missing remotely, existing remote languages are synced as
  // before): a known code always qualifies, a custom code (kh, x-pseudo)
  // qualifies when it holds an entry that a known language folder also has
  // (kh/translation.json next to en/translation.json). Everything else (src,
  // public, .git, node_modules when the sync runs from a repository root) is
  // skipped with a warning; --languages still forces any folder through.
  const known = dirs.filter(({ lng }) => LANGUAGE_TAG.test(lng) && isKnownLanguage(lng))
  const knownEntries = new Set(known.flatMap(({ dir }) => listEntries(path.join(opt.path, dir))))
  const custom = dirs.filter(({ dir, lng }) => LANGUAGE_TAG.test(lng) && !isKnownLanguage(lng) &&
    listEntries(path.join(opt.path, dir)).some((f) => knownEntries.has(f)))
  const accepted = dirs.filter((d) => known.includes(d) || custom.includes(d))
  const skipped = dirs.filter((d) => !accepted.includes(d)).map(({ dir }) => dir)
  if (skipped.length > 0 && !opt.skippedFoldersWarned) {
    opt.skippedFoldersWarned = true
    console.log(colors.yellow(`skipping folder(s) that do not look like a language: ${skipped.join(', ')} (use --languages to force)`))
  }
  return accepted.map(({ lng }) => lng)
}

/**
 * The languages of which a file lies where --path-mask puts it. Read only:
 * parseLocalLanguage creates the language folders while it looks. Leading
 * static folders of the mask are entered; every other segment is matched as
 * cleanPath.js matches it (any case), with the language's local code, and the
 * last one with one of the given extensions (by default any the CLI lists).
 */
const languagesWithLocalFiles = (opt, lngs, extensions = formats.acceptedFileExtensions) => {
  const L = `${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}`
  const N = `${opt.pathMaskInterpolationPrefix}namespace${opt.pathMaskInterpolationSuffix}`
  // xcstrings holds all languages in one file per namespace: the writer drops {{language}}
  const mask = opt.format === 'xcstrings' ? opt.pathMask.replace(L, '') : opt.pathMask
  const segments = mask.split(/[\\/]/).filter(Boolean)
  const extensionPattern = `(?:${extensions.map(esc).join('|')})`
  const isStatic = (segment) => !segment.includes(L) && !segment.includes(N)
  return lngs.filter((lng) => {
    const code = esc(toLocalCode(opt, lng))
    const patterns = segments.map((segment, i) => {
      const extension = i === segments.length - 1 ? extensionPattern : ''
      return new RegExp(`^${maskSegmentPattern(segment, L, N, code)}${extension}$`, 'i')
    })
    const found = (dir, i) => {
      const last = i === segments.length - 1
      if (!last && isStatic(segments[i])) {
        const next = path.join(dir, segments[i])
        return doesDirectoryExist(next) && found(next, i + 1)
      }
      return listEntries(dir).some((entry) => {
        if (entry.startsWith('.') || !patterns[i].test(entry)) return false
        const full = path.join(dir, entry)
        return last ? !doesDirectoryExist(full) : doesDirectoryExist(full) && found(full, i + 1)
      })
    }
    return found(opt.path, 0)
  })
}

/**
 * Stops a sync, before anything is written, whose local files hold none of
 * the project's source language while a language of them is missing in the
 * project (files in en-US, project in en): it would create that language
 * and, finding no local source file, download everything instead of sending
 * the local files. A source file without a language code is named with
 * --reference-language-path-mask, so such a run goes on. An empty folder (a
 * sync to download), target files of languages the project has and a run
 * with --clean (which removes the local files first) go on too.
 */
const checkSourceLanguageIsLocal = (opt, localLanguages, missingRemotely) => {
  if (missingRemotely.length === 0 || opt.referenceLanguagePathMask || opt.clean) return
  const source = opt.referenceLanguage
  const withFiles = languagesWithLocalFiles(opt, localLanguages)
  const missing = withFiles.filter((l) => missingRemotely.indexOf(l) > -1)
  if (missing.length === 0) return
  // the source counts by its own files, also when --language or --languages names only target languages, and in
  // the format's own extension, as the reader refuses another format's file; one .xcstrings file holds every
  // language, so there the source counts as one of the local languages only
  const sourceIsLocal = opt.format === 'xcstrings'
    ? withFiles.indexOf(source) > -1
    : languagesWithLocalFiles(opt, [source], [reversedFileExtensionsMap[opt.format]]).length > 0
  if (sourceIsLocal) return
  // a source folder may still hold another format's file: it is not named as a language of the local files
  const found = withFiles.filter((l) => l !== source)
  throw sourceLanguageStop({
    found,
    missing,
    source,
    command: 'sync',
    run: 'sync',
    renameWhat: 'folder or file',
    withoutCode: '- or, if your source files have no language code (such as values/strings.xml or messages.properties), name them with --reference-language-path-mask,'
  })
}

/**
 * Bootstraps the remote languages of a project that has none yet by creating
 * the locally intended languages (the server authorizes: admin keys always;
 * any write-capable key while the project is still empty), then waits for the
 * asynchronously regenerated languages file.
 */
const bootstrapRemoteLanguages = async (opt) => {
  const noLanguagesHelp = `Project with id "${opt.projectId}" has no languages yet`
  const localLanguages = discoverLocalLanguages(opt)
  if (localLanguages.length === 0) {
    throw new Error(`${noLanguagesHelp} and no local languages were found to create — add languages in the project settings (or push initial content via "locize migrate"), then retry.`)
  }

  console.log(colors.yellow(`project has no languages yet — creating ${localLanguages.join(', ')}...`))
  try {
    for (const l of localLanguages) {
      await addLanguage(opt, l)
    }
  } catch (err) {
    if (err.status === 401) {
      throw new Error(`${noLanguagesHelp} and this api-key may not create them — use an admin-scoped api-key (or any write-capable key while the project is still empty), or add the languages in the project settings, then retry.`)
    }
    throw err
  }

  // the languages file is regenerated asynchronously
  return waitForRemoteLanguages(opt)
}

async function continueToSync (opt) {
  console.log(colors.grey('checking remote (Locize)...'))
  let remoteLanguages
  try {
    remoteLanguages = await getRemoteLanguages(opt)
  } catch (err) {
    if (err.code !== 'EMPTY_LANGUAGES') throw err
    // A project created a moment ago has no languages file yet. Waiting for it
    // lets the run go the normal way, through checkSourceLanguageIsLocal, which
    // needs the project's source language. Only a project still without
    // languages after that is bootstrapped on the fly (unless this is a dry run
    // or we have no key to create them with).
    console.log(colors.grey(noLanguagesYet(opt)))
    try {
      remoteLanguages = await waitForRemoteLanguages(opt)
    } catch (stillEmpty) {
      if (stillEmpty.code !== 'EMPTY_LANGUAGES' || !opt.apiKey || opt.dry) throw stillEmpty
      remoteLanguages = await bootstrapRemoteLanguages(opt)
    }
  }

  // Languages that exist locally but not remotely are created too — the
  // server decides whether the key may (admin always; write-capable keys
  // while the project is empty). On rejection we warn instead of silently
  // ignoring the local files (the pre-existing behavior).
  const localLanguages = discoverLocalLanguages(opt, remoteLanguages)
  const missingRemotely = localLanguages.filter((l) => remoteLanguages.indexOf(l) < 0)
  checkSourceLanguageIsLocal(opt, localLanguages, missingRemotely)
  if (missingRemotely.length > 0) {
    if (opt.apiKey && !opt.dry) {
      const created = []
      for (const l of missingRemotely) {
        try {
          await addLanguage(opt, l)
          created.push(l)
        } catch (err) {
          console.log(colors.yellow(`language "${l}" exists locally but not in your locize project and this api-key may not create it (${err.message}) — add it in the project settings or use an admin api-key.`))
        }
      }
      // the regenerated languages file lags behind — continue with the
      // created languages included so this run already syncs them
      created.forEach((l) => remoteLanguages.push(l))
    } else {
      missingRemotely.forEach((l) => console.log(colors.yellow(`language "${l}" exists locally but not in your locize project${opt.dry ? ' (dry run: not creating it)' : ' (no api-key: cannot create it)'}.`)))
    }
  }

  if (opt.referenceLanguageOnly && opt.language && opt.referenceLanguage !== opt.language) {
    opt.referenceLanguage = opt.language
  }
  if (opt.referenceLanguageOnly && !opt.language && opt.languages && opt.languages.length > 0 && opt.languages.indexOf(opt.referenceLanguage) < 0) {
    opt.referenceLanguage = opt.languages[0]
  }

  if (opt.referenceLanguageOnly) {
    console.log(colors.grey(`checking local${opt.path !== process.cwd() ? ` (${opt.path})` : ''} only reference language...`))
    let localNamespaces = await parseLocalReference(opt)
    if (!opt.dry && opt.cleanLocalFiles) {
      readUntranslatable(opt, [...new Set(localNamespaces.map((ln) => ln.namespace))])
      localNamespaces.forEach((ln) => fs.unlinkSync(ln.path))
      localNamespaces = []
    }

    console.log(colors.grey('calculate diffs...'))
    await handleSync(opt, remoteLanguages, localNamespaces)
    return
  }

  console.log(colors.grey(`checking local${opt.path !== process.cwd() ? ` (${opt.path})` : ''}...`))
  let localNamespaces = await parseLocalLanguages(opt, remoteLanguages)
  if (!opt.dry && opt.cleanLocalFiles) {
    readUntranslatable(opt, [...new Set(localNamespaces.map((ln) => ln.namespace))])
    localNamespaces.forEach((ln) => fs.unlinkSync(ln.path))
    localNamespaces = []
  }

  console.log(colors.grey('calculate diffs...'))
  await handleSync(opt, remoteLanguages, localNamespaces)
}

async function syncInternal (opt) {
  opt.format = opt.format || 'json'
  if (!reversedFileExtensionsMap[opt.format]) {
    throw new Error(`${opt.format} is not a valid format!`)
  }

  if (opt.autoTranslate && !opt.referenceLanguageOnly) {
    console.log(colors.yellow('Using the "--auto-translate true" option together with the "--source-language-only false" option might result in inconsistent target language translations (automatic translation vs. what is sent directly to Locize).'))
  }

  // --proposal (old name --review) only ever applies to target languages, and
  // by default sync looks at the reference language alone: without this the
  // option would silently do nothing on the very command someone reaches for
  // first. The messages name the options as --help does since 12.14.0
  if (opt.review && opt.referenceLanguageOnly) {
    console.log(colors.yellow('The "--proposal" option (old name "--review") only applies to target languages. Add "--source-language-only false" to actually send them, otherwise only your source language is synced and nothing goes to review.'))
  }
  if (opt.needsReview && opt.referenceLanguageOnly) {
    console.log(colors.yellow('The "--needs-review" option only applies to target languages. Add "--source-language-only false" to actually send them, otherwise only your source language is synced and nothing gets marked.'))
  }

  opt.version = opt.version || 'latest'
  opt.apiEndpoint = opt.apiEndpoint || 'https://api.locize.app'

  if (opt.changedOnly) {
    // fail fast (before any remote request) when git/base ref is unusable
    const { base, compareRef } = resolveGitCompareRef(opt)
    opt.gitBaseName = base
    opt.gitCompareRef = compareRef
    console.log(colors.grey(`--changed-only: comparing against ${base}${compareRef !== base ? ` (merge-base ${compareRef.substring(0, 7)})` : ''}...`))
    if (!opt.skipDelete) {
      // deletions are out of scope for changed-only syncs: local files on a
      // branch don't see keys added remotely (or by sibling branches) in the
      // meantime, so removals here would delete other people's keys
      opt.skipDelete = true
      console.log(colors.yellow('--changed-only: skipping deletions (only changed keys are created/updated)'))
    }
  }

  if (opt.autoCreatePath === false) {
    if (!doesDirectoryExist(opt.path)) {
      throw new Error(`${opt.path} does not exist!`)
    }
  }
  if (opt.namespace && opt.namespace.indexOf(',') > 0 && opt.namespace.indexOf(' ') < 0) {
    opt.namespaces = opt.namespace.split(',')
    delete opt.namespace
  }
  checkReferenceLanguagePathMask(opt)

  if (!opt.dry) mkdirp.sync(opt.path)

  opt.pathMaskInterpolationPrefix = opt.pathMaskInterpolationPrefix || '{{'
  opt.pathMaskInterpolationSuffix = opt.pathMaskInterpolationSuffix || '}}'
  opt.pathMask = opt.pathMask || `${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}${path.sep}${opt.pathMaskInterpolationPrefix}namespace${opt.pathMaskInterpolationSuffix}`
  useLocalSeparators(opt)
  opt.languageFolderPrefix = opt.languageFolderPrefix || ''
  opt.pathMask = opt.pathMask.replace(`${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}`, `${opt.languageFolderPrefix}${opt.pathMaskInterpolationPrefix}language${opt.pathMaskInterpolationSuffix}`)
  if (!opt.dry && opt.clean) cleanPath(opt)
  if (opt.overriddenOnly) {
    opt.unpublished = true
  }
  if (opt.unpublished && !opt.apiKey) {
    throw new Error('Please provide also an api-key!')
  }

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

    return continueToSync(opt)
  }

  return continueToSync(opt)
}

async function sync (opt) {
  opt = opt || {}

  try {
    await syncInternal(opt)
    console.log(colors.green('FINISHED'))
  } catch (err) {
    console.error(colors.red(err.stack))
    process.exit(1)
  }
}

export default sync
