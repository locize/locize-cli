import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createFetchSimulator, jsonHandler } from './helpers/fetchSimulator.js'
import { createWorkspace, getWorkspaces, mergeWorkspace, deleteWorkspace, createBranch, download, sync } from '../src/index.js'

// the workspace names call the workspace paths and print "workspace"; the deprecated branch names call the same
// paths and keep their printed lines, as customers' CI may parse them
describe('workspaces', () => {
  let origFetch, log
  beforeEach(() => {
    origFetch = global.fetch
    log = vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => {
    global.fetch = origFetch
    log.mockRestore()
  })
  const printed = () => log.mock.calls.map((c) => c.join(' ')).join('\n')

  it('createWorkspace calls the workspace paths and prints "workspace"', async () => {
    global.fetch = createFetchSimulator([
      jsonHandler('/workspaces/pid', []),
      jsonHandler('/workspace/create/pid/latest', { name: 'feature', id: 'w1' })
    ])
    const ws = await createWorkspace({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', version: 'latest', workspace: 'feature' })
    expect(ws).toMatchObject({ id: 'w1' })
    expect(global.fetch.mock.calls.map(([url]) => url)).toEqual(['http://api/workspaces/pid', 'http://api/workspace/create/pid/latest'])
    expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toEqual({ name: 'feature' })
    expect(printed()).toContain('getting workspaces successful')
    expect(printed()).toContain('creating workspace "feature" (w1) successful')
  })

  it('createBranch keeps its printed lines', async () => {
    global.fetch = createFetchSimulator([
      jsonHandler('/workspaces/pid', []),
      jsonHandler('/workspace/create/pid/latest', { name: 'feature', id: 'b1' })
    ])
    await createBranch({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', version: 'latest', branch: 'feature' })
    expect(printed()).toContain('getting branches successful')
    expect(printed()).toContain('creating branch "feature" (b1) successful')
  })

  it('getWorkspaces lists the workspaces', async () => {
    global.fetch = createFetchSimulator([jsonHandler('/workspaces/pid', [{ id: 'w1', name: 'feature' }])])
    expect(await getWorkspaces({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid' })).toEqual([{ id: 'w1', name: 'feature' }])
  })

  it('mergeWorkspace names the workspace when it is missing', async () => {
    global.fetch = createFetchSimulator([jsonHandler('/workspaces/pid', [])])
    await expect(mergeWorkspace({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', workspace: 'nope' })).rejects.toThrow('Workspace nope not found!')
  })

  it('download takes opt.workspace like opt.branch, and prints "workspaces"', async () => {
    global.fetch = createFetchSimulator([jsonHandler('/workspaces/pid', [])])
    await expect(download({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', workspace: 'nope' })).rejects.toThrow('Workspace nope not found!')
    expect(printed()).toContain('getting workspaces successful')
    await expect(download({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', workspace: '' })).rejects.toThrow('The workspace name seems invalid!')
  })

  it('download and sync keep opt.branch when opt.workspace is null', async () => {
    global.fetch = createFetchSimulator([jsonHandler('/workspaces/pid', [])])
    await expect(download({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', branch: 'feature', workspace: null })).rejects.toThrow('Branch feature not found!')
    // sync reports a failure by exiting; the printed noun is what counts here
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(sync({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', path: '.', dry: true, workspace: 'nope' })).rejects.toThrow()
    expect(err.mock.calls.flat().join(' ')).toContain('Workspace nope not found!')
    err.mockRestore()
    expect(printed()).toContain('getting branches successful')
    expect(printed()).toContain('getting workspaces successful')
  })

  const jobPoll = (path) => {
    let calls = 0
    return { match: (url) => url.includes(path), response: async () => jsonHandler(path, ++calls === 1 ? { timeouted: false } : undefined).response() }
  }

  it('mergeWorkspace and deleteWorkspace print "workspace"', async () => {
    const origSetTimeout = global.setTimeout
    global.setTimeout = (fn) => { fn(); return 0 }
    try {
      global.fetch = createFetchSimulator([
        jsonHandler('/workspaces/pid', [{ id: 'w1', name: 'feature', version: 'latest' }]),
        jsonHandler('/workspace/merge/w1', { jobId: 'j1' }),
        jobPoll('/jobs/w1/j1')
      ])
      await mergeWorkspace({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', workspace: 'feature' })
      expect(printed()).toContain('merging workspace successful')
      global.fetch = createFetchSimulator([
        jsonHandler('/workspaces/pid', [{ id: 'w2', name: 'old', version: 'latest' }]),
        jsonHandler('/workspace/w2', { jobId: 'j2' }),
        jobPoll('/jobs/w2/j2')
      ])
      await deleteWorkspace({ apiEndpoint: 'http://api', apiKey: 'key', projectId: 'pid', workspace: 'old' })
      expect(printed()).toContain('deleting workspace "w2" succesfully requested')
    } finally {
      global.setTimeout = origSetTimeout
    }
  })
})
