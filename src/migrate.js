import fs from 'node:fs'
import path from 'node:path'
import flatten from 'flat'
import colors from 'colors'
import request from './request.js'
import getRemoteLanguages, { waitForRemoteLanguages, noLanguagesYet } from './getRemoteLanguages.js'
import sourceLanguageStop from './sourceLanguageStop.js'
import addLanguage from './addLanguage.js'
import os from 'node:os'
import mapLimit from './mapLimit.js'
import download from './download.js'
import getRemoteNamespace from './getRemoteNamespace.js'

const getDirectories = (srcpath) => {
  return fs.readdirSync(srcpath).filter(function (file) {
    return fs.statSync(path.join(srcpath, file)).isDirectory()
  })
}

const getFiles = (srcpath) => {
  return fs.readdirSync(srcpath).filter(function (file) {
    return !fs.statSync(path.join(srcpath, file)).isDirectory()
  })
}

const load = async (namespaces) => {
  await Promise.all(namespaces.map(async (ns) => {
    try {
      const data = await fs.promises.readFile(ns.path, 'utf8')
      ns.value = flatten(JSON.parse(data))
      // remove all empty strings for migrate (i.e. used via i18next-cli)
      Object.keys(ns.value).forEach((k) => {
        if (ns.value[k] === '') delete ns.value[k]
      })
    } catch (err) {
      console.error(colors.red(err.stack))
      ns.value = {}
    }
  }))
  return namespaces
}

const parseLanguage = async (p) => {
  const dirs = getDirectories(p)
  const namespaces = []
  dirs.forEach((lng) => {
    const files = getFiles(path.join(p, lng))
    files.forEach((file) => {
      if (path.extname(file) !== '.json') return
      namespaces.push({
        language: lng,
        namespace: path.basename(file, '.json'),
        path: path.join(p, lng, file)
      })
    })
  })
  return await load(namespaces)
}

const transfer = async (opt, ns) => {
  let url = `${opt.apiEndpoint}/update/{{projectId}}/{{version}}/{{lng}}/{{ns}}`
    .replace('{{projectId}}', opt.projectId)
    .replace('{{ver}}', opt.version)
    .replace('{{version}}', opt.version)
    .replace('{{language}}', ns.language)
    .replace('{{lng}}', ns.language)
    .replace('{{ns}}', ns.namespace)
    .replace('{{namespace}}', ns.namespace)

  console.log(colors.yellow(`transfering ${opt.version}/${ns.language}/${ns.namespace}...`))

  if (!opt.replace) url = url.replace('/update/', '/missing/')

  let data = ns.value
  let keysToSend = Object.keys(data).length
  if (keysToSend === 0) return

  const payloadKeysLimit = 1000

  // The api's replace deletes every key missing from the current request, so
  // with replace on page 1 of n, pages 2..n would be deleted and re-created as
  // new keys (history, marks, proposals lost). Above one page, delete like sync
  // does instead: read the current (unpublished) keys and send the removed ones
  // as null after the local pages, without replace.
  let replace = opt.replace
  if (replace && keysToSend > payloadKeysLimit) {
    try {
      const { result: remote } = await getRemoteNamespace({ ...opt, unpublished: true }, ns.language, ns.namespace)
      data = { ...data }
      Object.keys(remote).forEach((k) => { if (!Object.hasOwn(data, k)) data[k] = null })
      keysToSend = Object.keys(data).length
      replace = false
    } catch (err) {
      // the current state comes over /pull, a private download a plan below Growth is refused (403)
      if (!/\(403\)/.test(err.message)) throw err
      console.log(colors.yellow(`could not read the current ${ns.language}/${ns.namespace} (${err.message}), replacing with the first page: keys beyond the first ${payloadKeysLimit} lose their history, marks and review proposals`))
    }
  }

  async function send (d, so, isFirst, isRetrying = false) {
    const queryParams = new URLSearchParams()
    if (so) {
      queryParams.append('omitstatsgeneration', 'true')
    }
    if (isFirst && replace) {
      queryParams.append('replace', 'true')
    }
    // the api reads autotranslatereview only when automatic translation runs, so every language may carry it
    if (typeof opt.autoTranslateReview === 'boolean') {
      queryParams.append('autotranslatereview', String(opt.autoTranslateReview))
    }
    const queryString = queryParams.size > 0 ? '?' + queryParams.toString() : ''
    try {
      const { res, obj } = await request(url + queryString, {
        method: 'post',
        body: d,
        headers: {
          Authorization: opt.apiKey
        }
      })
      if (url.indexOf('/missing/') > -1 && res.status === 412) {
        console.log(colors.green(`transfered ${Object.keys(d).length} keys ${opt.version}/${ns.language}/${ns.namespace} (but all keys already existed)...`))
        return
      }
      if (res.status === 504 && !isRetrying) {
        await new Promise(resolve => setTimeout(resolve, 3000))
        return send(d, so, isFirst, true)
      }
      if (res.status >= 300 && res.status !== 412) {
        if (obj && (obj.errorMessage || obj.message)) {
          throw new Error((obj.errorMessage || obj.message))
        }
        throw new Error(res.statusText + ' (' + res.status + ')')
      }
      console.log(colors.green(`transfered ${Object.keys(d).length} keys ${opt.version}/${ns.language}/${ns.namespace}...`))
    } catch (err) {
      console.log(colors.red(`transfer failed for ${Object.keys(d).length} keys ${opt.version}/${ns.language}/${ns.namespace}...`))
      throw err
    }
  }

  if (keysToSend > payloadKeysLimit) {
    const keysInObj = Object.keys(data)
    let isFirst = true
    while (keysInObj.length > payloadKeysLimit) {
      const pagedData = {}
      keysInObj.splice(0, payloadKeysLimit).forEach((k) => { pagedData[k] = data[k] })
      const hasMoreKeys = keysInObj.length > 0
      await send(pagedData, hasMoreKeys, isFirst)
      isFirst = false
    }
    if (keysInObj.length === 0) return
    const finalPagedData = {}
    keysInObj.splice(0, keysInObj.length).forEach((k) => { finalPagedData[k] = data[k] })
    await send(finalPagedData, false, isFirst)
    return
  }

  await send(data, false, true)
}

const upload = async (opt, nss) => {
  const concurrency = os.cpus().length
  if (!opt.referenceLanguage) {
    await mapLimit(nss, concurrency, async (ns) => transfer(opt, ns))
    return
  }

  const nssRefLng = nss.filter((n) => n.language === opt.referenceLanguage)
  const nssNonRefLng = nss.filter((n) => n.language !== opt.referenceLanguage)

  // Reference language first, then others, but each group in parallel
  await mapLimit(nssRefLng, concurrency, async (ns) => transfer(opt, ns))
  await mapLimit(nssNonRefLng, concurrency, async (ns) => transfer(opt, ns))
}

const downloadAfterMigrate = async (opt) => {
  console.log(colors.yellow('downloading translations after migration...'))
  await new Promise((resolve) => setTimeout(resolve, 15000))
  await download({
    apiKey: opt.apiKey,
    projectId: opt.projectId,
    apiEndpoint: opt.apiEndpoint,
    version: opt.version,
    path: opt.path,
    format: opt.format,
    cdnType: opt.cdnType
  })
}

const migrate = async (opt) => {
  if (opt.format !== 'json') {
    throw new Error(`Format ${opt.format} is not accepted!`)
  }

  opt.apiEndpoint = opt.apiEndpoint || 'https://api.locize.app'

  if (opt.language) {
    const files = getFiles(opt.path)
    const namespaces = files.map((file) => ({
      language: opt.language,
      namespace: path.basename(file, '.json'),
      path: path.join(opt.path, file)
    }))
    let nss
    try {
      nss = await load(namespaces)
    } catch (err) {
      console.error(colors.red(err.stack))
      process.exit(1)
    }
    try {
      await upload(opt, nss)
      if (opt.download) await downloadAfterMigrate(opt)
      console.log(colors.green('FINISHED'))
    } catch (err) {
      console.error(colors.red(err.stack))
      process.exit(1)
    }
    return
  }

  if (opt.parseLanguage) {
    let nss
    try {
      nss = await parseLanguage(opt.path)
    } catch (err) {
      console.error(colors.red(err.stack))
      process.exit(1)
    }
    let remoteLanguages
    try {
      remoteLanguages = await getRemoteLanguages(opt)
    } catch (err) {
      if (err.code !== 'EMPTY_LANGUAGES' || !opt.apiKey) {
        console.error(colors.red(err.stack))
        return process.exit(1)
      }
      // A project created a moment ago has no languages file yet: wait for it,
      // so the check below knows the project's source language (as sync does).
      // A project still without languages after that is fine for migrate:
      // every local language is created below via addLanguage before the
      // upload, without that check.
      console.log(colors.grey(noLanguagesYet(opt)))
      try {
        remoteLanguages = await waitForRemoteLanguages(opt)
      } catch (stillEmpty) {
        if (stillEmpty.code !== 'EMPTY_LANGUAGES') {
          console.error(colors.red(stillEmpty.stack))
          return process.exit(1)
        }
        remoteLanguages = []
      }
    }
    const localLanguages = []
    nss.forEach((n) => {
      if (localLanguages.indexOf(n.language) < 0) localLanguages.push(n.language)
    })
    const notExistingLanguages = localLanguages.filter((l) => remoteLanguages.indexOf(l) < 0)
    // No folder in the project's source language while one of the local
    // languages is missing in the project (folders in en-US, project in en):
    // migrate would add that language next to the source and upload the
    // source texts into it. Stop before any change, as sync does. A folder of
    // source files without a language code is migrated with --language.
    if (remoteLanguages.length > 0 && notExistingLanguages.length > 0 && localLanguages.indexOf(opt.referenceLanguage) < 0) {
      throw sourceLanguageStop({
        found: localLanguages,
        missing: notExistingLanguages,
        source: opt.referenceLanguage,
        command: 'migrate',
        run: 'migration',
        renameWhat: 'folder',
        withoutCode: `- or, if your source files are in a folder without a language code, migrate that folder alone with --language ${opt.referenceLanguage} --path <folder>, and the other folders from a path without it,`
      })
    }
    if (notExistingLanguages.length === 0) {
      try {
        await upload(opt, nss)
        if (opt.download) await downloadAfterMigrate(opt)
        console.log(colors.green('FINISHED'))
      } catch (err) {
        console.error(colors.red(err.stack))
        process.exit(1)
      }
      return
    }
    try {
      for (const l of notExistingLanguages) {
        await addLanguage(opt, l)
      }
      await new Promise(resolve => setTimeout(resolve, 5000))
      await upload(opt, nss)
      if (opt.download) await downloadAfterMigrate(opt)
      console.log(colors.green('FINISHED'))
    } catch (err) {
      console.error(colors.red(err.stack))
      process.exit(1)
    }
  }
}

export default migrate
