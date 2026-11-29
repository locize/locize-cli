import add from './add.js'
import copyVersion from './copyVersion.js'
import get from './get.js'
import download from './download.js'
import migrate from './migrate.js'
import sync from './sync.js'
import publishVersion from './publishVersion.js'
import createBranch from './createBranch.js'
import deleteBranch from './deleteBranch.js'
import deleteNamespace from './deleteNamespace.js'
import format from './format.js'
import getBranches from './getBranches.js'
import getJob from './getJob.js'
import mergeBranch from './mergeBranch.js'
import missing from './missing.js'
import removeVersion from './removeVersion.js'

// the workspace names run the same code as the branch names (deprecated); only the printed noun differs
const asWorkspace = (fn) => (opt) => fn({ ...opt, branch: opt.workspace ?? opt.branch, term: 'workspace' })
const createWorkspace = asWorkspace(createBranch)
const deleteWorkspace = asWorkspace(deleteBranch)
const getWorkspaces = asWorkspace(getBranches)
const mergeWorkspace = asWorkspace(mergeBranch)

export {
  add,
  copyVersion,
  createBranch,
  createWorkspace,
  deleteBranch,
  deleteNamespace,
  deleteWorkspace,
  download,
  format,
  get,
  getBranches,
  getJob,
  getWorkspaces,
  mergeBranch,
  mergeWorkspace,
  migrate,
  missing,
  publishVersion,
  removeVersion,
  sync
}
