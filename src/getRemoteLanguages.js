import request from './request.js'

const getOtherApiEndpoint = (apiEndpoint) => {
  if (apiEndpoint.indexOf('.lite.locize.') > 0) {
    return apiEndpoint.replace('.lite.locize.', '.locize.')
  } else if (apiEndpoint.indexOf('.locize.') > 0) {
    return apiEndpoint.replace('.locize.', '.lite.locize.')
  }
}

const getRemoteLanguages = async (opt) => {
  const { res, obj } = await request(opt.apiEndpoint + '/languages/' + opt.projectId + '?ts=' + Date.now() + (opt.cdnType === 'standard' ? '&cache=no' : ''), { method: 'get' })
  if ((obj && (obj.errorMessage || obj.message))) {
    if (res && res.statusText && res.status) {
      throw new Error(res.statusText + ' (' + res.status + ') | ' + (obj.errorMessage || obj.message))
    }
    throw new Error((obj.errorMessage || obj.message))
  }
  if (res.status >= 300) throw new Error(res.statusText + ' (' + res.status + ')')

  if (Object.keys(obj).length === 0) {
    // An empty object is ambiguous: unknown project, a project without
    // languages, or a freshly created project whose languages file has not
    // been generated yet.
    let errMsg = 'Project with id "' + opt.projectId + '" not found — or it has no languages yet!'
    const otherEndpoint = getOtherApiEndpoint(opt.apiEndpoint)
    if (otherEndpoint) {
      const { res: res2, obj: obj2 } = await request(otherEndpoint + '/languages/' + opt.projectId + '?ts=' + Date.now() + (opt.cdnType === 'standard' ? '' : '&cache=no'), { method: 'get' })
      // obj2 is undefined for non-JSON responses (e.g. an HTML 404 page) —
      // only a real, non-empty JSON object indicates the other cdnType.
      if (res2.status === 200 && obj2 && typeof obj2 === 'object' && Object.keys(obj2).length > 0) {
        // the endpoint that answered tells the project's real cdnType; opt.cdnType can be the
        // default while the endpoint was set explicitly, so do not infer the hint from it
        const projectCdnType = otherEndpoint.indexOf('.lite.locize.') > 0 ? 'standard' : 'pro'
        errMsg += ` It seems you're using the wrong cdnType. Your Locize project is configured to use "${projectCdnType}" but here you've configured "${projectCdnType === 'standard' ? 'pro' : 'standard'}" (pass --cdn-type ${projectCdnType}).`
        const cdnErr = new Error(errMsg)
        cdnErr.code = 'WRONG_CDN_TYPE'
        throw cdnErr
      }
    }
    const err = new Error(errMsg)
    // lets callers (sync/migrate) bootstrap the languages instead of failing
    err.code = 'EMPTY_LANGUAGES'
    throw err
  }

  const lngs = Object.keys(obj)
  let foundRefLng = null
  lngs.forEach((l) => {
    if (obj[l].isReferenceLanguage) foundRefLng = l
  })
  if (!foundRefLng) {
    throw new Error('Reference language for project with id "' + opt.projectId + '" not found!')
  }
  opt.referenceLanguage = foundRefLng
  opt.projectReferenceLanguage = foundRefLng // stays when sync treats another language as reference

  // reflng first
  lngs.splice(lngs.indexOf(opt.referenceLanguage), 1)
  lngs.unshift(opt.referenceLanguage)

  return lngs
}

/**
 * Reads the languages file again, three times 5 seconds apart, while it is
 * empty: the server builds it in the background, for a project created a
 * moment ago and after languages were added. Throws the last EMPTY_LANGUAGES
 * error if it stays empty, and any other error at once.
 */
// what a run prints before it waits for the languages file of a project
export const noLanguagesYet = (opt) => `no languages for project "${opt.projectId}" yet (a new project gets them within seconds), checking again for up to 15 seconds...`

export const waitForRemoteLanguages = async (opt) => {
  let lastError
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5000))
    try {
      return await getRemoteLanguages(opt)
    } catch (err) {
      if (err.code !== 'EMPTY_LANGUAGES') throw err
      lastError = err
    }
  }
  throw lastError
}

export default getRemoteLanguages
