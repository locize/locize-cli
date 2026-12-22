import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// the command line as cli.js reads it, without the network: every command function is a mock that records the options
// cli.js hands it, and no .locize file is read (the one in the home folder points at a real project)
const m = vi.hoisted(() => ({
  migrate: vi.fn(),
  add: vi.fn(),
  download: vi.fn(),
  get: vi.fn(),
  sync: vi.fn(),
  missing: vi.fn(),
  copyVersion: vi.fn(),
  removeVersion: vi.fn(),
  publishVersion: vi.fn(),
  deleteNamespace: vi.fn(),
  format: vi.fn(),
  createBranch: vi.fn(),
  mergeBranch: vi.fn(),
  deleteBranch: vi.fn()
}))

vi.mock('../src/migrate.js', () => ({ default: m.migrate }))
vi.mock('../src/add.js', () => ({ default: m.add }))
vi.mock('../src/download.js', () => ({ default: m.download }))
vi.mock('../src/get.js', () => ({ default: m.get }))
vi.mock('../src/sync.js', () => ({ default: m.sync }))
vi.mock('../src/missing.js', () => ({ default: m.missing }))
vi.mock('../src/copyVersion.js', () => ({ default: m.copyVersion }))
vi.mock('../src/removeVersion.js', () => ({ default: m.removeVersion }))
vi.mock('../src/publishVersion.js', () => ({ default: m.publishVersion }))
vi.mock('../src/deleteNamespace.js', () => ({ default: m.deleteNamespace }))
vi.mock('../src/format.js', () => ({ default: m.format }))
vi.mock('../src/createBranch.js', () => ({ default: m.createBranch }))
vi.mock('../src/mergeBranch.js', () => ({ default: m.mergeBranch }))
vi.mock('../src/deleteBranch.js', () => ({ default: m.deleteBranch }))
vi.mock('../src/login.js', () => ({ default: vi.fn(), logout: vi.fn(), readConfig: () => undefined, loginTokenOf: () => ({}) }))
vi.mock('dotenv/config', () => ({}))

// eslint-disable-next-line no-control-regex
const plain = (s) => s.replace(/\u001b\[\d+m/g, '')
const KEY = ['-k', 'test-key', '-i', 'test-project']

let out, err, exitCode, argv, listeners

beforeEach(() => {
  Object.values(m).forEach((fn) => fn.mockReset())
  out = ''
  err = ''
  exitCode = undefined
  argv = process.argv
  listeners = process.listeners('unhandledRejection')
  // the settings a developer's shell may hold; '' counts as not set
  for (const name of ['VERSION', 'VER', 'CDN_TYPE', 'API_ENDPOINT', 'API_KEY', 'KEY', 'PROJECTID', 'PID', 'LANGUAGE', 'LANG', 'LNG', 'LANGUAGES', 'LANGS', 'LNGS']) vi.stubEnv(`LOCIZE_${name}`, '')
  vi.spyOn(console, 'log').mockImplementation((...a) => { out += a.join(' ') + '\n' })
  vi.spyOn(console, 'warn').mockImplementation((...a) => { err += a.join(' ') + '\n' })
  vi.spyOn(console, 'error').mockImplementation((...a) => { err += a.join(' ') + '\n' })
  vi.spyOn(process.stdout, 'write').mockImplementation((s) => { out += s; return true })
  vi.spyOn(process.stderr, 'write').mockImplementation((s) => { err += s; return true })
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    exitCode = code
    throw new Error(`exit ${code}`)
  })
})

afterEach(() => {
  process.argv = argv
  // cli.js adds a listener per import
  process.listeners('unhandledRejection').filter((l) => !listeners.includes(l)).forEach((l) => process.off('unhandledRejection', l))
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const run = async (...args) => {
  process.argv = ['node', 'locize', ...args]
  vi.resetModules()
  try {
    await import('../src/cli.js')
  } catch (e) {
    if (!/^exit /.test(e.message)) throw e
  }
  out = plain(out)
  err = plain(err)
}

const opt = (fn) => {
  expect(fn).toHaveBeenCalledTimes(1)
  return fn.mock.calls[0][0]
}

describe('cli: a [true|false] option given without a value means true', () => {
  const syncSwitches = {
    '-A': 'autoCreatePath',
    '-s': 'skipEmpty',
    '-c': 'clean',
    '--cf': 'cleanLocalFiles',
    '-u': 'updateValues',
    '--auto-translate': 'autoTranslate',
    '--auto-translate-review': 'autoTranslateReview',
    '--proposal': 'review',
    '--review': 'review',
    '--needs-review': 'needsReview',
    '-S': 'skipDelete',
    '-D': 'deleteRemoteNamespace',
    '-d': 'dry',
    '-R': 'referenceLanguageOnly',
    '--source-language-only': 'referenceLanguageOnly',
    '--reference-language-only': 'referenceLanguageOnly',
    '--changed-only': 'changedOnly',
    '-t': 'compareModificationTime',
    '--up': 'unpublished',
    '--oo': 'overriddenOnly'
  }

  for (const [flag, key] of Object.entries(syncSwitches)) {
    it(`sync ${flag}`, async () => {
      // the option last on the line, and in front of another option
      await run('sync', ...KEY, flag)
      expect(opt(m.sync)[key]).toBe(true)
      m.sync.mockReset()
      await run('sync', ...KEY, flag, '--path', 'locales')
      expect(opt(m.sync)[key]).toBe(true)
      expect(opt(m.sync).path).toMatch(/locales$/)
    })
  }

  it('the long names of sync, and = forms', async () => {
    await run('sync', ...KEY, '--dry', '--skip-delete', '--update-values', '--clean-local-files', '--auto-create-path', '--delete-remote-namespace', '--compare-modification-time', '--unpublished', '--overridden-only', '--skip-empty', '--clean')
    const o = opt(m.sync)
    for (const key of ['dry', 'skipDelete', 'updateValues', 'cleanLocalFiles', 'autoCreatePath', 'deleteRemoteNamespace', 'compareModificationTime', 'unpublished', 'overriddenOnly', 'skipEmpty', 'clean']) expect(o[key]).toBe(true)
  })

  it('migrate, download, save-missing, copy-version, publish-version, format and the merge commands', async () => {
    await run('migrate', ...KEY, '-L', '-r', '-d')
    expect(opt(m.migrate)).toMatchObject({ parseLanguage: true, replace: true, download: true })

    await run('download', ...KEY, '-s', '-c', '--up', '--oo')
    expect(opt(m.download)).toMatchObject({ skipEmpty: true, clean: true, unpublished: true, overriddenOnly: true })

    await run('save-missing', ...KEY, '-d', '-R')
    expect(opt(m.missing)).toMatchObject({ dry: true, referenceLanguageOnly: true })

    await run('copy-version', 'latest', ...KEY, '--iv')
    expect(opt(m.copyVersion)).toMatchObject({ fromVersion: 'latest', ignoreIfVersionExists: true })

    await run('publish-version', ...KEY, '-t')
    expect(opt(m.publishVersion)).toMatchObject({ tenants: true })

    await run('format', 'locales', '--dry')
    expect(opt(m.format)).toMatchObject({ dry: true })
    expect(opt(m.format).fileOrDirectory).toMatch(/locales$/)

    await run('merge-workspace', 'featureX', ...KEY, '--delete')
    expect(opt(m.mergeBranch)).toMatchObject({ delete: true, branch: 'featureX', term: 'workspace' })

    m.mergeBranch.mockReset()
    await run('merge-branch', 'featureX', ...KEY, '-d')
    expect(opt(m.mergeBranch)).toMatchObject({ delete: true, branch: 'featureX', term: 'branch' })
  })
})

describe('cli: true and false work as before', () => {
  it('sync without any switch keeps the defaults', async () => {
    await run('sync', ...KEY)
    expect(opt(m.sync)).toMatchObject({
      dry: false,
      autoCreatePath: true,
      referenceLanguageOnly: true,
      review: false,
      needsReview: false,
      skipDelete: false,
      updateValues: false,
      autoTranslate: undefined,
      autoTranslateReview: undefined,
      version: 'latest'
    })
    expect(err).toBe('')
  })

  it('download without a switch keeps --skip-empty true', async () => {
    await run('download', ...KEY)
    expect(opt(m.download)).toMatchObject({ skipEmpty: true, clean: false, unpublished: false })
  })

  it('a value true or false, after a space, with = or joined to a short flag', async () => {
    await run('sync', ...KEY, '--dry', 'true', '-R', 'false', '--auto-translate', 'false', '-A', 'false', '--update-values=true')
    expect(opt(m.sync)).toMatchObject({ dry: true, referenceLanguageOnly: false, autoTranslate: false, autoCreatePath: false, updateValues: true })
    m.sync.mockReset()
    await run('sync', ...KEY, '-Rfalse', '-dtrue')
    expect(opt(m.sync)).toMatchObject({ dry: true, referenceLanguageOnly: false })
    m.sync.mockReset()
    await run('sync', ...KEY, '--dry', 'false', '--auto-translate', 'true')
    expect(opt(m.sync)).toMatchObject({ dry: false, autoTranslate: true })
  })

  it('a value other than true or false is refused before the command runs', async () => {
    for (const args of [['--dry', 'yes'], ['--dry=1'], ['-R', 'no'], ['-RTrue'], ['--auto-translate', 'TRUE']]) {
      await run('sync', ...KEY, ...args)
      expect(m.sync).not.toHaveBeenCalled()
      expect(exitCode).toBe(1)
      expect(err).toMatch(/argument '.*' is invalid\. Use true or false\. Given without a value it means true, but only at the end of the command line or before another option\./)
    }
    // a value-less switch in front of a command's argument would take it as its value
    await run('format', '--dry', 'locales')
    expect(m.format).not.toHaveBeenCalled()
    expect(err).toContain("argument 'locales' is invalid")
  })
})

describe('cli: --auto-translate-review, sent as given on the four commands that add keys', () => {
  // the option reaches sync, missing, add and migrate as true, false or undefined; undefined sends
  // nothing, so the api's default applies
  const commands = [
    ['sync', [], m.sync],
    ['save-missing', [], m.missing],
    ['add', ['common', 'title', 'a value', '-l', 'en'], m.add],
    ['migrate', [], m.migrate]
  ]

  for (const [command, args, fn] of commands) {
    it(`${command}: left out undefined, false false, true and without a value true`, async () => {
      await run(command, ...args, ...KEY)
      expect(opt(fn).autoTranslateReview).toBeUndefined()
      fn.mockReset()

      await run(command, ...args, ...KEY, '--auto-translate-review', 'false')
      expect(opt(fn).autoTranslateReview).toBe(false)
      fn.mockReset()

      await run(command, ...args, ...KEY, '--auto-translate-review', 'true')
      expect(opt(fn).autoTranslateReview).toBe(true)
      fn.mockReset()

      await run(command, ...args, ...KEY, '--auto-translate-review')
      expect(opt(fn).autoTranslateReview).toBe(true)
      fn.mockReset()
    })
  }
})

describe('cli: --proposal and --source-language-only, the old names keep working', () => {
  it('the new names', async () => {
    await run('sync', ...KEY, '--proposal', '--source-language-only', 'false')
    expect(opt(m.sync)).toMatchObject({ review: true, referenceLanguageOnly: false })
    m.sync.mockReset()
    await run('sync', ...KEY, '--proposal', 'false', '-R', 'false')
    expect(opt(m.sync)).toMatchObject({ review: false, referenceLanguageOnly: false })
  })

  it('the old names alone', async () => {
    await run('sync', ...KEY, '--review', 'true', '--reference-language-only', 'false')
    expect(opt(m.sync)).toMatchObject({ review: true, referenceLanguageOnly: false })
    m.sync.mockReset()
    await run('sync', ...KEY, '--review', 'false', '--reference-language-only', 'true')
    expect(opt(m.sync)).toMatchObject({ review: false, referenceLanguageOnly: true })
    await run('save-missing', ...KEY, '--reference-language-only', 'false')
    expect(opt(m.missing)).toMatchObject({ referenceLanguageOnly: false })
  })

  it('an old and a new name that agree', async () => {
    await run('sync', ...KEY, '--review', '--proposal', 'true', '-R', 'false', '--reference-language-only', 'false')
    expect(opt(m.sync)).toMatchObject({ review: true, referenceLanguageOnly: false })
    expect(err).toBe('')
  })

  it('an old and a new name that contradict each other are refused', async () => {
    await run('sync', ...KEY, '--proposal', '--review', 'false')
    expect(m.sync).not.toHaveBeenCalled()
    expect(exitCode).toBe(1)
    expect(err).toContain('error: --proposal true and --review false contradict each other: --review is the old name of --proposal, so give only --proposal')

    await run('save-missing', ...KEY, '-R', 'true', '--reference-language-only', 'false')
    expect(m.missing).not.toHaveBeenCalled()
    expect(err).toContain('error: --source-language-only true and --reference-language-only false contradict each other: --reference-language-only is the old name of --source-language-only, so give only --source-language-only')
  })

  it('--help names the new options and marks the old ones', async () => {
    await run('sync', '--help')
    expect(out).toMatch(/--proposal \[true\|false\] +Send target languages as review proposals instead of writing them directly; needs --source-language-only false/)
    expect(out).toMatch(/--review \[true\|false\] +Send target languages as review proposals \(deprecated: use --proposal\)/)
    expect(out).toMatch(/-R, --source-language-only \[true\|false\] +Check for changes in the source language only; the files of the other languages are always written from Locize\. \(default: true\)\n/)
    expect(out).toMatch(/--reference-language-only \[true\|false\] +Check for changes in reference language only \(deprecated: use --source-language-only\)/)
    expect(out).toMatch(/-d, --dry \[true\|false\] +Dry run \(default: false\)\n/)
    expect(out).toContain('An option of [true|false] given without a value means true: --dry is the same as --dry true.')
    expect(out).not.toContain('preset')
    out = ''
    await run('save-missing', '--help')
    expect(out).toMatch(/-R, --source-language-only \[true\|false\]/)
    // a command without --dry names its own first switch (in migrate, -d is --download)
    for (const [command, example] of [['migrate', '--parse-language'], ['download', '--skip-empty'], ['copy-version', '--ignore-if-version-exists'], ['merge-workspace', '--delete'], ['format', '--dry']]) {
      out = ''
      await run(command, '--help')
      expect(out).toContain(`An option of [true|false] given without a value means true: ${example} is the same as ${example} true.`)
    }
    out = ''
    await run('get', '--help')
    expect(out).not.toContain('given without a value')
  })
})

describe('cli: --ver next to --workspace has no effect, and says so', () => {
  const warning = (v, term) => `warning: --ver ${v} has no effect together with --${term}, which always uses the ${term}'s own version.`

  it('sync and download warn and run as before', async () => {
    await run('sync', ...KEY, '--ver', 'production', '--workspace', 'featureX')
    expect(opt(m.sync)).toMatchObject({ version: 'production', workspace: 'featureX' })
    expect(err).toContain(warning('production', 'workspace'))

    err = ''
    await run('download', ...KEY, '-v', 'production', '--ws', 'featureX')
    expect(opt(m.download)).toMatchObject({ version: 'production', workspace: 'featureX' })
    expect(err).toContain(warning('production', 'workspace'))

    err = ''
    m.sync.mockReset()
    await run('sync', ...KEY, '--ver', 'production', '--branch', 'featureX')
    expect(opt(m.sync)).toMatchObject({ version: 'production', branch: 'featureX' })
    expect(err).toContain(warning('production', 'branch'))
  })

  it('no warning without a workspace, without --ver, or with --ver latest', async () => {
    await run('sync', ...KEY, '--ver', 'production')
    await run('sync', ...KEY, '--workspace', 'featureX')
    await run('sync', ...KEY, '--ver', 'latest', '--workspace', 'featureX')
    await run('download', ...KEY, '--ver', 'latest', '--workspace', 'featureX')
    expect(m.sync).toHaveBeenCalledTimes(3)
    expect(m.download).toHaveBeenCalledTimes(1)
    expect(err).toBe('')
  })
})
