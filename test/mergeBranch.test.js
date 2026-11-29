import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import mergeBranch from '../src/mergeBranch.js'
import { createFetchSimulator, jsonHandler } from './helpers/fetchSimulator.js'

describe('mergeBranch (fetch-only mock)', () => {
  let origFetch, origSetTimeout
  beforeEach(() => {
    origFetch = global.fetch
    origSetTimeout = global.setTimeout
  })
  afterEach(() => {
    global.fetch = origFetch
    global.setTimeout = origSetTimeout
  })

  it('runs without error for minimal happy path', async () => {
    let jobCallCount = 0
    global.fetch = createFetchSimulator([
      // getBranches
      jsonHandler('/workspaces/', [{ id: 'bid', name: 'main', version: 'v1' }]),
      // merge
      jsonHandler('/workspace/merge/bid', { jobId: 'jid' }, 200),
      // getJob polling
      {
        match: (url) => url.includes('/jobs/bid/jid'),
        response: async () => {
          jobCallCount++
          if (jobCallCount === 1) return jsonHandler('/jobs/bid/jid', { timeouted: false }).response()
          return jsonHandler('/jobs/bid/jid', undefined).response()
        }
      }
    ])
    global.setTimeout = (fn) => { fn(); return 0 }
    const opt = { apiEndpoint: 'http://api', apiKey: 'key', branch: 'main' }
    await expect(mergeBranch(opt)).resolves.toBeUndefined()
  })

  // merge-branch --delete: the API refuses a poll on the deleted branch, done when the parent no longer lists it
  describe('when the job poll is refused', () => {
    const run = (listedAfterMerge) => {
      let branchCalls = 0
      global.fetch = createFetchSimulator([
        {
          match: (url) => url.includes('/workspaces/'),
          response: () => jsonHandler('/workspaces/', (++branchCalls === 1 || listedAfterMerge) ? [{ id: 'bid', name: 'main' }] : []).response()
        },
        jsonHandler('/workspace/merge/bid', { jobId: 'jid' }),
        jsonHandler('/jobs/bid/jid', { message: 'Unauthorized' }, 401)
      ])
      return mergeBranch({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'p', branch: 'main', delete: true })
    }

    it('resolves once the branch is gone', async () => {
      await expect(run(false)).resolves.toBeUndefined()
    })

    it('rejects while the branch is still listed', async () => {
      await expect(run(true)).rejects.toThrow('Unauthorized')
    })
  })
})
