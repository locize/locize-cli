import colors from 'colors'
import request from './request.js'

// calls the workspace path (the branch path is deprecated); prints the noun of the command that called it,
// as CI may parse the old "getting branches successful"
const getBranches = async (opt) => {
  const terms = opt.term === 'workspace' ? 'workspaces' : 'branches'
  const { res, obj, err } = await request(opt.apiEndpoint + '/workspaces/' + opt.projectId, {
    method: 'get',
    headers: {
      Authorization: opt.apiKey
    }
  })

  if (err || (obj && (obj.errorMessage || obj.message))) {
    console.log(colors.red('getting ' + terms + ' failed...'))
    if (err) {
      console.error(colors.red(err.message))
      throw err
    }
    if (obj && (obj.errorMessage || obj.message)) {
      console.error(colors.red((obj.errorMessage || obj.message)))
      throw new Error((obj.errorMessage || obj.message))
    }
  }
  if (res.status === 404) {
    console.error(colors.yellow(res.statusText + ' (' + res.status + ')'))
    return null
  }
  if (res.status >= 300) {
    console.error(colors.red(res.statusText + ' (' + res.status + ')'))
    throw new Error(res.statusText + ' (' + res.status + ')')
  }
  console.log(colors.green('getting ' + terms + ' successful'))
  return obj
}

export default getBranches
