#!/usr/bin/env node

import { Command, Help, InvalidArgumentError, Option } from 'commander'
import colors from 'colors'
import path from 'node:path'
import os from 'node:os'
import migrate from './migrate.js'
import add from './add.js'
import download from './download.js'
import get from './get.js'
import sync from './sync.js'
import missing from './missing.js'
import copyVersion from './copyVersion.js'
import removeVersion from './removeVersion.js'
import publishVersion from './publishVersion.js'
import deleteNamespace from './deleteNamespace.js'
import formatFn from './format.js'
import createBranch from './createBranch.js'
import mergeBranch from './mergeBranch.js'
import deleteBranch from './deleteBranch.js'
import login, { logout, readConfig, loginTokenOf } from './login.js'
import 'dotenv/config'

// the commands are async and not awaited: show a failure as one red line
// instead of Node's unhandled-rejection crash with code frame and stack
process.on('unhandledRejection', (err) => {
  console.error(colors.red(`  error: ${(err && err.message) || err}`))
  process.exit(1)
})

const configInHome = path.join(os.homedir(), '.locize')
const configInWorkingDirectory = path.join(process.cwd(), '.locize')
const defaultCdnType = 'standard'

const fixApiPath = (p, cdnType) => {
  if (p.indexOf('.locize.app') < 0) return p
  if (p.indexOf('.lite.locize.app') > 0) {
    return p.replace('.lite.locize.app', `${(cdnType || defaultCdnType) === 'standard' ? '.lite' : ''}.locize.app`)
  } else {
    return p.replace('.locize.app', `${(cdnType || defaultCdnType) === 'standard' ? '.lite' : ''}.locize.app`)
  }
}
const defaultApiEndpoint = fixApiPath('https://api.locize.app', defaultCdnType)

// an explicitly given endpoint decides the cdnType when none was configured
const cdnTypeOfEndpoint = (p) => {
  if (p.indexOf('.lite.locize.app') > 0) return 'standard'
  if (p.indexOf('.locize.app') > 0) return 'pro'
  return defaultCdnType
}

let config = readConfig(configInWorkingDirectory) || readConfig(configInHome) || {}
// `locize login` keeps its token in ~/.locize as loginToken: the last fallback, after --api-key, a config's
// apiKey and LOCIZE_API_KEY, like gh's GH_TOKEN before its stored login; an expired one is not used
const { token: loginToken, expired: loginExpired } = loginTokenOf(readConfig(configInHome))

const missingApiKey = () => console.error(colors.red(loginExpired
  ? `  error: missing required argument \`apiKey\` (your locize login expired on ${loginExpired}: run \`locize login\` again, or pass --api-key)`
  : '  error: missing required argument `apiKey` (pass --api-key, or sign in once with `locize login`)'))

// a switch, an option of the value true or false, also works without a value, which means true (12.14.0): `--dry` is
// `--dry true`, and `--dry true` and `--dry false` work as before. Any other value is refused: it counted as false
// before (`--dry yes` ran for real), and a switch given without a value in front of a command's argument
// (`format --dry ./locales`) takes that argument as its value, which must not pass silently
const switchValue = (value) => {
  if (value === 'true' || value === 'false') return value
  throw new InvalidArgumentError('Use true or false. Given without a value it means true, but only at the end of the command line or before another option.')
}

const switches = new WeakSet()

// a switch states its default in its own text: the help adds no "(default: "false", preset: "true")" to it, and says
// once below the examples what a switch without a value means, with --dry or else the command's first switch
class LocizeHelp extends Help {
  optionDescription (option) {
    return switches.has(option) ? option.description : super.optionDescription(option)
  }
}

class LocizeCommand extends Command {
  createCommand (name) {
    return new LocizeCommand(name)
  }

  createHelp () {
    return Object.assign(new LocizeHelp(), this.configureHelp())
  }

  createOption (flags, description) {
    const option = super.createOption(flags, description)
    if (!flags.endsWith(' [true|false]')) return option
    if (!this.options.some((o) => switches.has(o))) {
      this.addHelpText('after', () => {
        const own = this.options.filter((o) => switches.has(o)).map((o) => o.long)
        const example = own.includes('--dry') ? '--dry' : own[0]
        return `  An option of [true|false] given without a value means true: ${example} is the same as ${example} true.\n`
      })
    }
    switches.add(option)
    return option.preset('true').argParser(switchValue)
  }
}

// the new names of 12.14.0 and the old ones they replace, which keep working until locize-cli 13: an old name given
// alone counts as the new one; both given must agree
const renamedOptions = [
  { name: 'proposal', flag: '--proposal', oldName: 'review', oldFlag: '--review' },
  { name: 'sourceLanguageOnly', flag: '--source-language-only', oldName: 'referenceLanguageOnly', oldFlag: '--reference-language-only' }
]

const takeOverOldNames = (cmd) => {
  const options = cmd.opts()
  for (const { name, flag, oldName, oldFlag } of renamedOptions) {
    if (options[oldName] === undefined) continue
    if (cmd.getOptionValueSource(name) === 'cli' && options[name] !== options[oldName]) {
      console.error(colors.red(`  error: ${flag} ${options[name]} and ${oldFlag} ${options[oldName]} contradict each other: ${oldFlag} is the old name of ${flag}, so give only ${flag}`))
      process.exit(1)
      return
    }
    cmd.setOptionValueWithSource(name, options[oldName], 'cli')
  }
}

// sync and download use the workspace's own version, so --ver has no effect next to --workspace or --branch (the
// command still runs). --ver latest, the default, is left out: the GitHub Actions locize/sync and locize/download pass
// it on every run, also when nobody set a version
const warnVerWithoutEffect = (options) => {
  const term = options.workspace != null ? 'workspace' : options.branch != null ? 'branch' : undefined
  if (!term || options.ver === undefined || options.ver === 'latest') return
  console.warn(colors.yellow(`  warning: --ver ${options.ver} has no effect together with --${term}, which always uses the ${term}'s own version.`))
}

// the four commands that add keys carry the same --auto-translate-review text: the option goes to the api as given,
// and left out the api's default applies. The text names no date, as it stays in every installed CLI long after the
// api's default changes
const autoTranslateReviewHelp = 'When auto-translating, true sends the results as review proposals for languages that have review proposals enabled, false does not. Without it, the Locize API\'s default applies.'

const program = new LocizeCommand()

program
  .hook('preAction', (_, actionCommand) => takeOverOldNames(actionCommand))

program
  .description('The official Locize CLI.')
  .version('__packageVersion__') // This string is replaced with the actual version at build time by rollup
// .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
// .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`);

program
  .command('migrate')
  .alias('m')
  .description('migration of existing translation files')
  .option('-k, --api-key <apiKey>', 'The api-key that should be used')
  .option('-i, --project-id <projectId>', 'The project-id that should be used')
  .option('-l, --language <lng>', 'Found namespaces will be matched to this language')
  .option('-v, --ver <version>', 'Found namespaces will be matched to this version (default: latest)')
  .option('-p, --path <path>', `Specify the path that should be used (default: ${process.cwd()})`, process.cwd())
  .option('-L, --parse-language [true|false]', 'Parse folders as language (default: true)', 'true')
  .option('-f, --format <json>', 'File format of namespaces (default: json)', 'json')
  .option('-r, --replace [true|false]', 'This will empty the optionally existing namespace before saving the new translations. (default: false)', 'false')
  .option('-d, --download [true|false]', 'Download all translations after migration. (default: false)', 'false')
  .option('--auto-translate-review [true|false]', autoTranslateReviewHelp)
  .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
  .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
  .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
  .action((options) => {
    if (options.configPath) config = readConfig(options.configPath) || config

    const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

    let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint
    if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

    const apiKey = options.apiKey || config.apiKey || process.env.LOCIZE_API_KEY || process.env.LOCIZE_KEY || loginToken
    if (!apiKey) {
      missingApiKey()
      process.exit(1)
      return
    }

    const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
    if (!projectId) {
      console.error(colors.red('  error: missing required argument `projectId`'))
      process.exit(1)
      return
    }

    const version = options.ver || config.ver || config.version || process.env.LOCIZE_VERSION || process.env.LOCIZE_VER || 'latest'

    if (!path.isAbsolute(options.path)) {
      options.path = path.join(process.cwd(), options.path)
    }

    const autoTranslateReview = options.autoTranslateReview === 'true' ? true : options.autoTranslateReview === 'false' ? false : undefined

    migrate({
      cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
      apiKey,
      projectId,
      apiEndpoint,
      path: options.path,
      language: options.language || config.language || config.lng || process.env.LOCIZE_LANGUAGE || process.env.LOCIZE_LANG || process.env.LOCIZE_LNG,
      version,
      parseLanguage: options.parseLanguage === 'true',
      format: options.format,
      replace: options.replace === 'true',
      download: options.download === 'true',
      autoTranslateReview
    })
  })
  .on('--help', () => {
    console.log('  Examples:')
    console.log()
    console.log('    $ locize migrate')
    console.log('    $ locize migrate --path ./en --language en')
    console.log('    $ locize migrate --api-key <apiKey> --project-id <projectId> --path ./en --language en')
    console.log()
  })

program
  .command('add <namespace> <key> <value>')
  .alias('a')
  .description('add a new key')
  .option('-k, --api-key <apiKey>', 'The api-key that should be used')
  .option('-i, --project-id <projectId>', 'The project-id that should be used')
  .option('-l, --language <lng>', 'The language that should be targeted')
  .option('-v, --ver <version>', 'The version that should be targeted (default: latest)')
  .option('--auto-translate-review [true|false]', autoTranslateReviewHelp)
  .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
  .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
  .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
  .action((namespace, key, value, options) => {
    if (options.configPath) config = readConfig(options.configPath) || config

    const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

    let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint
    if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

    const apiKey = options.apiKey || config.apiKey || process.env.LOCIZE_API_KEY || process.env.LOCIZE_KEY || loginToken
    if (!apiKey) {
      missingApiKey()
      process.exit(1)
      return
    }

    const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
    if (!projectId) {
      console.error(colors.red('  error: missing required argument `projectId`'))
      process.exit(1)
      return
    }

    const language = options.language || config.language || config.lng || process.env.LOCIZE_LANGUAGE || process.env.LOCIZE_LANG || process.env.LOCIZE_LNG
    if (!language) {
      console.error(colors.red('  error: missing required argument `language`'))
      process.exit(1)
      return
    }

    const version = options.ver || config.ver || config.version || process.env.LOCIZE_VERSION || process.env.LOCIZE_VER || 'latest'

    const autoTranslateReview = options.autoTranslateReview === 'true' ? true : options.autoTranslateReview === 'false' ? false : undefined

    add({
      cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
      apiKey,
      projectId,
      apiEndpoint,
      language,
      version,
      namespace,
      key,
      value,
      autoTranslateReview
    })
  })
  .on('--help', () => {
    console.log('  Examples:')
    console.log()
    console.log('    $ locize add common title "the title of my cool app"')
    console.log('    $ locize add common title "the title of my cool app" --language en')
    console.log('    $ locize add common title "the title of my cool app" --api-key <apiKey> --project-id <projectId> --language en')
    console.log()
  })

program
  .command('remove <namespace> <key...>')
  .alias('rm')
  .description('remove one or more keys')
  .option('-k, --api-key <apiKey>', 'The api-key that should be used')
  .option('-i, --project-id <projectId>', 'The project-id that should be used')
  .option('-l, --language <lng>', 'The language that should be targeted (omitting this attribute will result in removing the key from all languages)')
  .option('-v, --ver <version>', 'The version that should be targeted (default: latest)')
  .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
  .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
  .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
  .action((namespace, keys, options) => {
    if (options.configPath) config = readConfig(options.configPath) || config

    const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

    let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint
    if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

    const apiKey = options.apiKey || config.apiKey || process.env.LOCIZE_API_KEY || process.env.LOCIZE_KEY || loginToken
    if (!apiKey) {
      missingApiKey()
      process.exit(1)
      return
    }

    const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
    if (!projectId) {
      console.error(colors.red('  error: missing required argument `projectId`'))
      process.exit(1)
      return
    }

    const language = options.language || config.language || config.lng || process.env.LOCIZE_LANGUAGE || process.env.LOCIZE_LANG || process.env.LOCIZE_LNG
    // if (!language) {
    //   console.error(colors.red('  error: missing required argument `language`');
    //   process.exit(1);
    //   return;
    // }

    const version = options.ver || config.ver || config.version || process.env.LOCIZE_VERSION || process.env.LOCIZE_VER || 'latest'

    add({
      cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
      apiKey,
      projectId,
      apiEndpoint,
      language,
      version,
      namespace,
      key: keys.length === 1 ? keys[0] : undefined,
      // multiple keys are batched into one update request per language
      data: keys.length > 1 ? keys.reduce((m, k) => { m[k] = null; return m }, {}) : undefined
    })
  })
  .on('--help', () => {
    console.log('  Examples:')
    console.log()
    console.log('    $ locize remove common title')
    console.log('    $ locize remove common title subtitle description')
    console.log('    $ locize remove common title --language en')
    console.log('    $ locize remove common title --api-key <apiKey> --project-id <projectId> --language en')
    console.log()
  })

program
  .command('download')
  .alias('dl')
  .description('download namespaces')
  .option('-i, --project-id <projectId>', 'The project-id that should be used')
  .option('-v, --ver <version>', 'The version that should be targeted (default: latest)')
  .option('-l, --language <lng>', 'The language that should be targeted')
  .option('--ls, --languages <lng1,lng2>', 'The languages that should be targeted')
  .option('-n, --namespace <ns>', 'The namespace that should be targeted')
  .option('-p, --path <path>', `Specify the path that should be used (default: ${process.cwd()})`, process.cwd())
  .option('-k, --api-key <apiKey>', 'The api-key that should be used')
  .option('-f, --format <json>', 'File format of namespaces (default: json; [nested, flat, xliff2, xliff21, xliff22, xliff12, xlf2, xlf21, xlf22, xlf12, android, yaml, yaml-rails, yaml-rails-ns, yaml-nested, yml, yml-rails, yml-rails-ns, yml-nested, csv, xlsx, po, po_i18next, gettext, gettext_i18next, strings, resx, fluent, tmx, laravel, properties, xcstrings])', 'json')
  .option('-s, --skip-empty [true|false]', 'Skips to download empty files (default: true)', 'true')
  .option('-P, --language-folder-prefix <prefix>', 'This will be added as a local folder name prefix in front of the language.', '')
  .option('-m, --path-mask <mask>', 'This will define the folder and file structure; do not add a file extension (default: {{language}}/{{namespace}})', `{{language}}${path.sep}{{namespace}}`)
  .option('--reference-language-path-mask <mask>', 'The path mask of the reference language when its files have no language code, used instead of --path-mask for that language; for example values/{{namespace}} (Android) or {{namespace}} (Java, .NET)', '')
  .option('-c, --clean [true|false]', 'Removes what the path mask wrote into --path (language folders or files; dot entries stay). Refused when --path is the working directory or a git repository root, unless the path mask starts with a folder (default: false)', 'false')
  .option('--up, --unpublished [true|false]', 'Downloads the current (unpublished) translations. Counts as private downloads: included from the Growth plan on, refused (403) on Free, Starter and Starter-Plus (default: false)', 'false')
  .option('--oo, --overridden-only [true|false]', 'Downloads only the current overridden (unpublished) translations of a tenant or workspace project. Counts as private downloads: included from the Growth plan on, refused (403) on Free, Starter and Starter-Plus (default: false)', 'false')
  .option('--ws, --workspace <workspace>', 'The workspace name (or id) that should be targeted')
  .option('-b, --branch <branch>', 'The branch name (or id) that should be targeted (deprecated: use --workspace)')
  .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
  .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
  .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
  .action((options) => {
    if (options.configPath) config = readConfig(options.configPath) || config

    const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

    let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint

    if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

    const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
    if (!projectId) {
      console.error(colors.red('  error: missing required argument `projectId`'))
      process.exit(1)
      return
    }

    const apiKey = options.apiKey || config.apiKey || process.env.LOCIZE_API_KEY || process.env.LOCIZE_KEY || loginToken

    const language = options.language || config.language || config.lng || process.env.LOCIZE_LANGUAGE || process.env.LOCIZE_LANG || process.env.LOCIZE_LNG
    const languages = options.languages || config.languages || config.lngs || process.env.LOCIZE_LANGUAGES || process.env.LOCIZE_LANGS || process.env.LOCIZE_LNGS

    const version = options.ver || config.ver || config.version || process.env.LOCIZE_VERSION || process.env.LOCIZE_VER || 'latest'

    const namespace = options.namespace

    const format = options.format

    const skipEmpty = options.skipEmpty === 'true'

    const clean = options.clean === 'true'

    const unpublished = options.unpublished === 'true'

    const overriddenOnly = options.overriddenOnly === 'true'

    const languageFolderPrefix = options.languageFolderPrefix || ''

    const pathMask = options.pathMask

    const branch = options.branch
    const workspace = options.workspace
    warnVerWithoutEffect(options)

    download({
      cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
      apiKey,
      projectId,
      apiEndpoint,
      language,
      languages: languages && languages.split(','),
      version,
      namespace,
      path: options.path,
      format,
      skipEmpty,
      clean,
      languageFolderPrefix,
      pathMask,
      referenceLanguagePathMask: options.referenceLanguagePathMask || undefined,
      unpublished,
      branch,
      workspace,
      overriddenOnly
    })
  })
  .on('--help', () => {
    console.log('  Examples:')
    console.log()
    console.log('    $ locize download')
    console.log('    $ locize download --ver latest')
    console.log('    $ locize download --project-id <projectId> --ver latest --language en --namespace common')
    console.log('    $ locize download --project-id <projectId> --ver latest --language en --namespace common --format flat')
    console.log()
  })

program
  .command('get <namespace> <key>')
  .alias('g')
  .description('get a key')
  .option('-i, --project-id <projectId>', 'The project-id that should be used')
  .option('-l, --language <lng>', 'The language that should be targeted')
  .option('-v, --ver <version>', 'The version that should be targeted (default: latest)')
  .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
  .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
  .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
  .action((namespace, key, options) => {
    if (options.configPath) config = readConfig(options.configPath) || config

    const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

    let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint
    if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

    const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
    if (!projectId) {
      console.error(colors.red('  error: missing required argument `projectId`'))
      process.exit(1)
      return
    }

    const language = options.language || config.language || config.lng || process.env.LOCIZE_LANGUAGE || process.env.LOCIZE_LANG || process.env.LOCIZE_LNG
    if (!language) {
      console.error(colors.red('  error: missing required argument `language`'))
      process.exit(1)
      return
    }

    const version = options.ver || config.ver || config.version || process.env.LOCIZE_VERSION || process.env.LOCIZE_VER || 'latest'

    get({
      cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
      apiEndpoint,
      projectId,
      language,
      version,
      namespace,
      key
    })
  })
  .on('--help', () => {
    console.log('  Examples:')
    console.log()
    console.log('    $ locize get common title')
    console.log('    $ locize get common title --language en')
    console.log('    $ locize get common title --api-key <apiKey> --project-id <projectId> --language en')
    console.log()
  })

// The agent skill locize-sync-translation-files (skills/ in locize-mcp-server
// and locize-agents) gives agents the sync and download commands for the
// translation files of other libraries: a changed option or default here
// changes it too.
program
  .command('sync')
  .alias('s')
  .description('synchronizes Locize with your repository (or any other local directory)')
  .option('-k, --api-key <apiKey>', 'The api-key that should be used')
  .option('-i, --project-id <projectId>', 'The project-id that should be used')
  .option('-v, --ver <version>', 'Found namespaces will be matched to this version (default: latest)')
  .option('-p, --path <path>', `Specify the path that should be used (default: ${process.cwd()})`, process.cwd())
  .option('-B, --backup-deleted-path <path>', 'Saves the segments that will be deleted in this path')
  .option('-A, --auto-create-path [true|false]', 'This will automatically make sure the --path is created. (default: true)', 'true')
  .option('-f, --format <json>', 'File format of namespaces (default: json; [nested, flat, xliff2, xliff21, xliff22, xliff12, xlf2, xlf21, xlf22, xlf12, android, yaml, yaml-rails, yaml-rails-ns, yaml-nested, yml, yml-rails, yml-rails-ns, yml-nested, csv, xlsx, po, po_i18next, gettext, gettext_i18next, strings, resx, fluent, tmx, laravel, properties, xcstrings])', 'json')
  .option('-s, --skip-empty [true|false]', 'Skips to download empty files (default: false)', 'false')
  .option('-c, --clean [true|false]', 'Removes what the path mask wrote into --path (language folders or files; dot entries stay). Refused when --path is the working directory or a git repository root, unless the path mask starts with a folder (default: false)', 'false')
  .option('--cf, --clean-local-files [true|false]', 'Removes all local files without removing any folder (default: false)', 'false')
  .option('-u, --update-values [true|false]', 'This will update values of existing translations. Without it, a text that differs is replaced in your file by the one from Locize. (default: false)', 'false')
  .option('--auto-translate [true|false]', 'This will trigger auto-translation of updated translations.')
  .option('--auto-translate-review [true|false]', autoTranslateReviewHelp)
  .option('--proposal [true|false]', 'Send target languages as review proposals instead of writing them directly; needs --source-language-only false and review proposals enabled for those languages. (default: false)', 'false')
  .option('--review [true|false]', 'Send target languages as review proposals (deprecated: use --proposal)')
  .option('--needs-review [true|false]', 'Write target languages directly but mark every sent value as needing review (the editor lists them in the review queue until someone confirms them); needs --source-language-only false. Ignored together with --proposal. (default: false)', 'false')
  .option('--auto-translate-languages <lng1,lng2>', 'Restrict auto-translation to these target languages only (comma separated). Only effective together with --auto-translate and when updating the reference language. If omitted, all languages are auto-translated.')
  .option('-S, --skip-delete [true|false]', 'This will skip the removal of keys on Locize. (default: false)', 'false')
  .option('-D, --delete-remote-namespace [true|false]', 'This will delete a complete namespace on Locize, if a local file in reference language was deleted. (default: false)', 'false')
  .option('-m, --path-mask <mask>', 'This will define the folder and file structure; do not add a file extension (default: {{language}}/{{namespace}})', `{{language}}${path.sep}{{namespace}}`)
  .option('--reference-language-path-mask <mask>', 'The path mask of the reference language when its files have no language code, used instead of --path-mask for that language; for example values/{{namespace}} (Android) or {{namespace}} (Java, .NET)', '')
  .option('-P, --language-folder-prefix <prefix>', 'This will be added as a local folder name prefix in front of the language.', '')
  .option('-d, --dry [true|false]', 'Dry run (default: false)', 'false')
  .option('-R, --source-language-only [true|false]', 'Check for changes in the source language only; the files of the other languages are always written from Locize. (default: true)', 'true')
  .option('--reference-language-only [true|false]', 'Check for changes in reference language only (deprecated: use --source-language-only)')
  .option('--changed-only [true|false]', 'Only sync keys that changed on the current git branch compared to the base branch (git diff of the local reference-language files); restricts additions, updates and auto-translation to those keys and skips deletions. (default: false)', 'false')
  .option('--base <ref>', 'The git base branch/ref to compare against for --changed-only (default: auto-detect origin/HEAD, then main, then master)')
  .option('-t, --compare-modification-time [true|false]', 'while comparing the namespace content between local and remote, take the modification time of the local file and the last modified time of the remote namespace into account. (default: false)', 'false')
  .option('-l, --language <lng>', 'The language that should be targeted')
  .option('--ls, --languages <lng1,lng2>', 'The languages that should be targeted')
  .option('-n, --namespace <ns>', 'The namespace that should be targeted (you can also pass a comma separated list)')
  .option('--up, --unpublished [true|false]', 'Downloads the current (unpublished) translations. Counts as private downloads: included from the Growth plan on, refused (403) on Free, Starter and Starter-Plus (default: false)', 'false')
  .option('--oo, --overridden-only [true|false]', 'Downloads only the current overridden (unpublished) translations of a tenant or workspace project. Counts as private downloads: included from the Growth plan on, refused (403) on Free, Starter and Starter-Plus (default: false)', 'false')
  .option('--ws, --workspace <workspace>', 'The workspace name (or id) that should be targeted')
  .option('-b, --branch <branch>', 'The branch name (or id) that should be targeted (deprecated: use --workspace)')
  .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
  .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
  .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
  .action((options) => {
    if (options.configPath) config = readConfig(options.configPath) || config

    const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

    let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint
    if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

    const apiKey = options.apiKey || config.apiKey || process.env.LOCIZE_API_KEY || process.env.LOCIZE_KEY || loginToken
    if (!apiKey) {
      missingApiKey()
      process.exit(1)
      return
    }

    const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
    if (!projectId) {
      console.error(colors.red('  error: missing required argument `projectId`'))
      process.exit(1)
      return
    }

    const version = options.ver || config.ver || config.version || process.env.LOCIZE_VERSION || process.env.LOCIZE_VER || 'latest'

    const language = options.language || config.language || config.lng || process.env.LOCIZE_LANGUAGE || process.env.LOCIZE_LANG || process.env.LOCIZE_LNG
    const languages = options.languages || config.languages || config.lngs || process.env.LOCIZE_LANGUAGES || process.env.LOCIZE_LANGS || process.env.LOCIZE_LNGS

    const namespace = options.namespace

    if (!path.isAbsolute(options.path)) {
      options.path = path.join(process.cwd(), options.path)
    }

    const clean = options.clean === 'true'
    const cleanLocalFiles = options.cleanLocalFiles === 'true'
    const dry = options.dry === 'true'
    const updateValues = options.updateValues === 'true'
    const autoTranslate = options.autoTranslate === 'true' ? true : options.autoTranslate === 'false' ? false : undefined
    const autoTranslateReview = options.autoTranslateReview === 'true' ? true : options.autoTranslateReview === 'false' ? false : undefined
    const review = options.proposal === 'true'
    const needsReview = options.needsReview === 'true'
    const autoTranslateLanguages = options.autoTranslateLanguages
    const skipDelete = options.skipDelete === 'true'
    const deleteRemoteNamespace = options.deleteRemoteNamespace === 'true'
    const languageFolderPrefix = options.languageFolderPrefix || ''
    const skipEmpty = options.skipEmpty === 'true'
    const referenceLanguageOnly = options.sourceLanguageOnly !== 'false'
    const changedOnly = options.changedOnly === 'true'
    const compareModificationTime = options.compareModificationTime === 'true'
    const pathMask = options.pathMask
    const unpublished = options.unpublished === 'true'
    const overriddenOnly = options.overriddenOnly === 'true'
    const autoCreatePath = options.autoCreatePath === 'true'
    const backupDeletedPath = options.backupDeletedPath
    const branch = options.branch
    const workspace = options.workspace
    warnVerWithoutEffect(options)

    sync({
      cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
      apiEndpoint,
      apiKey,
      projectId,
      version,
      path: options.path,
      format: options.format,
      updateValues,
      autoTranslate,
      autoTranslateReview,
      review,
      needsReview,
      autoTranslateLanguages: autoTranslateLanguages && autoTranslateLanguages.split(',').map((l) => l.trim()).filter(Boolean),
      skipDelete,
      deleteRemoteNamespace,
      languageFolderPrefix,
      clean,
      cleanLocalFiles,
      skipEmpty,
      referenceLanguageOnly,
      changedOnly,
      base: options.base,
      compareModificationTime,
      language,
      languages: languages && languages.split(','),
      namespace,
      dry,
      pathMask,
      referenceLanguagePathMask: options.referenceLanguagePathMask || undefined,
      unpublished,
      autoCreatePath,
      backupDeletedPath,
      branch,
      workspace,
      overriddenOnly
    })
  })
  .on('--help', () => {
    console.log('  Examples:')
    console.log()
    console.log('    $ locize sync')
    console.log('    $ locize sync --path ./locales --ver production')
    console.log('    $ locize sync --api-key <apiKey> --project-id <projectId> --path ./locales --ver production --format flat')
    console.log()
  })

program
  .command('save-missing')
  .alias('sm')
  .description('saves missing keys to Locize from your repository (or any other local directory)')
  .option('-k, --api-key <apiKey>', 'The api-key that should be used')
  .option('-i, --project-id <projectId>', 'The project-id that should be used')
  .option('-v, --ver <version>', 'Found namespaces will be matched to this version (default: latest)')
  .option('-p, --path <path>', `Specify the path that should be used (default: ${process.cwd()})`, process.cwd())
  .option('-f, --format <json>', 'File format of namespaces (default: json; [nested, flat, xliff2, xliff21, xliff22, xliff12, xlf2, xlf21, xlf22, xlf12, android, yaml, yaml-rails, yaml-rails-ns, yaml-nested, yml, yml-rails, yml-rails-ns, yml-nested, csv, xlsx, po, po_i18next, gettext, gettext_i18next, strings, resx, fluent, tmx, laravel, properties, xcstrings])', 'json')
  .option('-m, --path-mask <mask>', 'This will define the folder and file structure; do not add a file extension (default: {{language}}/{{namespace}})', `{{language}}${path.sep}{{namespace}}`)
  .option('--reference-language-path-mask <mask>', 'The path mask of the reference language when its files have no language code, used instead of --path-mask for that language; for example values/{{namespace}} (Android) or {{namespace}} (Java, .NET)', '')
  .option('-P, --language-folder-prefix <prefix>', 'This will be added as a local folder name prefix in front of the language.', '')
  .option('-d, --dry [true|false]', 'Dry run (default: false)', 'false')
  .option('-R, --source-language-only [true|false]', 'Check for changes in the source language only. (default: true)', 'true')
  .option('--reference-language-only [true|false]', 'Check for changes in reference language only (deprecated: use --source-language-only)')
  .option('-l, --language <lng>', 'The language that should be targeted')
  .option('-n, --namespace <ns>', 'The namespace that should be targeted (you can also pass a comma separated list)')
  .option('--auto-translate-review [true|false]', autoTranslateReviewHelp)
  .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
  .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
  .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
  .action((options) => {
    if (options.configPath) config = readConfig(options.configPath) || config

    const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

    let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint
    if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

    const apiKey = options.apiKey || config.apiKey || process.env.LOCIZE_API_KEY || process.env.LOCIZE_KEY || loginToken
    if (!apiKey) {
      missingApiKey()
      process.exit(1)
      return
    }

    const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
    if (!projectId) {
      console.error(colors.red('  error: missing required argument `projectId`'))
      process.exit(1)
      return
    }

    const version = options.ver || config.ver || config.version || process.env.LOCIZE_VERSION || process.env.LOCIZE_VER || 'latest'

    const language = options.language || config.language || config.lng || process.env.LOCIZE_LANGUAGE || process.env.LOCIZE_LANG || process.env.LOCIZE_LNG

    const namespace = options.namespace

    if (!path.isAbsolute(options.path)) {
      options.path = path.join(process.cwd(), options.path)
    }

    const dry = options.dry === 'true'
    const updateValues = options.updateValues === 'true'
    const skipDelete = options.skipDelete === 'true'
    const languageFolderPrefix = options.languageFolderPrefix || ''
    const referenceLanguageOnly = options.sourceLanguageOnly !== 'false'
    const pathMask = options.pathMask
    const autoTranslateReview = options.autoTranslateReview === 'true' ? true : options.autoTranslateReview === 'false' ? false : undefined

    missing({
      cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
      apiEndpoint,
      apiKey,
      projectId,
      version,
      path: options.path,
      format: options.format,
      updateValues,
      skipDelete,
      languageFolderPrefix,
      referenceLanguageOnly,
      language,
      namespace,
      dry,
      pathMask,
      referenceLanguagePathMask: options.referenceLanguagePathMask || undefined,
      autoTranslateReview
    })
  })
  .on('--help', () => {
    console.log('  Examples:')
    console.log()
    console.log('    $ locize save-missing')
    console.log('    $ locize save-missing --path ./locales --ver production')
    console.log('    $ locize save-missing --api-key <apiKey> --project-id <projectId> --path ./locales --ver production --format flat')
    console.log()
  })

program
  .command('copy-version <fromVersion>')
  .alias('cv')
  .description('copy version')
  .option('-k, --api-key <apiKey>', 'The api-key that should be used')
  .option('-v, --ver <version>', 'The target version to be used to copy to (default: latest)')
  .option('-i, --project-id <projectId>', 'The project-id that should be used')
  .option('--iv, --ignore-if-version-exists [true|false]', 'Skips the copy when the target version exists already (default: false)', 'false')
  .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
  .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
  .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
  .action((fromVersion, options) => {
    if (options.configPath) config = readConfig(options.configPath) || config

    const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

    let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint
    if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

    const apiKey = options.apiKey || config.apiKey || process.env.LOCIZE_API_KEY || process.env.LOCIZE_KEY || loginToken
    if (!apiKey) {
      missingApiKey()
      process.exit(1)
      return
    }

    const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
    if (!projectId) {
      console.error(colors.red('  error: missing required argument `projectId`'))
      process.exit(1)
      return
    }

    const version = options.ver || config.ver || config.version || process.env.LOCIZE_VERSION || process.env.LOCIZE_VER || 'latest'

    const ignoreIfVersionExists = options.ignoreIfVersionExists === 'true'

    copyVersion({
      cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
      apiKey,
      projectId,
      apiEndpoint,
      fromVersion,
      toVersion: version,
      ignoreIfVersionExists
    })
  })
  .on('--help', () => {
    console.log('  Examples:')
    console.log()
    console.log('    $ locize copy-version latest')
    console.log('    $ locize copy-version latest --ver production')
    console.log('    $ locize copy-version latest --api-key <apiKey> --project-id <projectId> --ver <version>')
    console.log()
  })

program
  .command('remove-version <version>')
  .alias('rv')
  .description('remove version')
  .option('-k, --api-key <apiKey>', 'The api-key that should be used')
  .option('-i, --project-id <projectId>', 'The project-id that should be used')
  .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
  .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
  .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
  .action((version, options) => {
    if (options.configPath) config = readConfig(options.configPath) || config

    const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

    let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint
    if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

    const apiKey = options.apiKey || config.apiKey || process.env.LOCIZE_API_KEY || process.env.LOCIZE_KEY || loginToken
    if (!apiKey) {
      missingApiKey()
      process.exit(1)
      return
    }

    const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
    if (!projectId) {
      console.error(colors.red('  error: missing required argument `projectId`'))
      process.exit(1)
      return
    }

    removeVersion({
      cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
      apiKey,
      projectId,
      apiEndpoint,
      version
    })
  })
  .on('--help', () => {
    console.log('  Examples:')
    console.log()
    console.log('    $ locize remove-version tmp-ver')
    console.log('    $ locize remove-version tmp-ver --api-key <apiKey> --project-id <projectId>')
    console.log()
  })

program
  .command('publish-version')
  .alias('pv')
  .description('publish version')
  .option('-k, --api-key <apiKey>', 'The api-key that should be used')
  .option('-v, --ver <version>', 'The version to be used to publish (default: latest)')
  .option('-i, --project-id <projectId>', 'The project-id that should be used')
  .option('-t, --tenants [true|false]', 'Publish also tenants (if using multi-tenant setup) (default: false)', 'false')
  .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
  .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
  .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
  .action((options) => {
    if (options.configPath) config = readConfig(options.configPath) || config

    const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

    let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint
    if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

    const apiKey = options.apiKey || config.apiKey || process.env.LOCIZE_API_KEY || process.env.LOCIZE_KEY || loginToken
    if (!apiKey) {
      missingApiKey()
      process.exit(1)
      return
    }

    const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
    if (!projectId) {
      console.error(colors.red('  error: missing required argument `projectId`'))
      process.exit(1)
      return
    }

    const version = options.ver || config.ver || config.version || process.env.LOCIZE_VERSION || process.env.LOCIZE_VER || 'latest'

    const tenants = options.tenants === 'true'

    publishVersion({
      cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
      apiKey,
      projectId,
      apiEndpoint,
      version,
      tenants
    })
  })
  .on('--help', () => {
    console.log('  Examples:')
    console.log()
    console.log('    $ locize publish-version')
    console.log('    $ locize publish-version --ver production')
    console.log('    $ locize publish-version --api-key <apiKey> --project-id <projectId> --ver <version>')
    console.log()
  })

program
  .command('delete-namespace <namespace>')
  .alias('dn')
  .description('delete a namespace')
  .option('-k, --api-key <apiKey>', 'The api-key that should be used')
  .option('-i, --project-id <projectId>', 'The project-id that should be used')
  .option('-v, --ver <version>', 'The version that should be targeted (default: latest)')
  .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
  .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
  .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
  .action((namespace, options) => {
    if (options.configPath) config = readConfig(options.configPath) || config

    const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

    let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint
    if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

    const apiKey = options.apiKey || config.apiKey || process.env.LOCIZE_API_KEY || process.env.LOCIZE_KEY || loginToken
    if (!apiKey) {
      missingApiKey()
      process.exit(1)
      return
    }

    const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
    if (!projectId) {
      console.error(colors.red('  error: missing required argument `projectId`'))
      process.exit(1)
      return
    }

    const version = options.ver || config.ver || config.version || process.env.LOCIZE_VERSION || process.env.LOCIZE_VER || 'latest'

    deleteNamespace({
      cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
      apiKey,
      projectId,
      apiEndpoint,
      version,
      namespace
    })
  })
  .on('--help', () => {
    console.log('  Examples:')
    console.log()
    console.log('    $ locize delete-namespace common')
    console.log('    $ locize delete-namespace common --api-key <apiKey> --project-id <projectId>')
    console.log()
  })

program
  .command('format [fileOrDirectory]')
  .alias('ft')
  .description('format local files')
  .option('-f, --format <json>', 'File format of namespaces (default: json; [nested, flat, xliff2, xliff21, xliff22, xliff12, xlf2, xlf21, xlf22, xlf12, android, yaml, yaml-rails, yaml-rails-ns, yaml-nested, yml, yml-rails, yml-rails-ns, yml-nested, csv, xlsx, po, po_i18next, gettext, gettext_i18next, strings, resx, fluent, tmx, laravel, properties, xcstrings])', 'json')
  .option('-l, --reference-language <lng>', 'Some format conversions need to know the reference language.', 'en')
  .option('-d, --dry [true|false]', 'Dry run (default: false)', 'false')
  .action((fileOrDirectory, options) => {
    fileOrDirectory = fileOrDirectory || '.'

    if (!path.isAbsolute(fileOrDirectory)) {
      fileOrDirectory = path.join(process.cwd(), fileOrDirectory)
    }

    const format = options.format
    const dry = options.dry === 'true'
    const referenceLanguage = options.referenceLanguage

    formatFn({
      fileOrDirectory,
      format,
      referenceLanguage,
      dry
    })
  })
  .on('--help', () => {
    console.log('  Examples:')
    console.log()
    console.log('    $ locize format')
    console.log('    $ locize format path/to/file')
    console.log('    $ locize format path/to/dictionary')
    console.log('    $ locize format path/to/dictionary --format android')
    console.log('    $ locize format path/to/dictionary --format android --dry true')
    console.log('    $ locize format path/to/dictionary --format xliff2 --reference-language en')
    console.log()
  })

// the workspace commands and the deprecated branch commands run the same code; the branch commands keep their
// aliases and printed lines, as customers' CI may parse them
for (const term of ['workspace', 'branch']) {
  const deprecated = (verb) => term === 'branch' ? ` (deprecated: use ${verb}-workspace)` : ''
  const createCmd = program.command(`create-${term} <${term}>`)
  if (term === 'branch') createCmd.alias('cb')
  createCmd
    .description(`create ${term}${deprecated('create')}`)
    .option('-k, --api-key <apiKey>', 'The api-key that should be used')
    .option('-v, --ver <version>', 'The target version to be used to copy to (default: latest)')
    .option('-i, --project-id <projectId>', 'The project-id that should be used')
    .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
    .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
    .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
    .action((name, options) => {
      if (options.configPath) config = readConfig(options.configPath) || config

      const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

      let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint
      if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

      const apiKey = options.apiKey || config.apiKey || process.env.LOCIZE_API_KEY || process.env.LOCIZE_KEY || loginToken
      if (!apiKey) {
        missingApiKey()
        process.exit(1)
        return
      }

      const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
      if (!projectId) {
        console.error(colors.red('  error: missing required argument `projectId`'))
        process.exit(1)
        return
      }

      const version = options.ver || config.ver || config.version || process.env.LOCIZE_VERSION || process.env.LOCIZE_VER || 'latest'

      createBranch({
        cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
        apiKey,
        projectId,
        apiEndpoint,
        version,
        branch: name,
        term
      })
    })
    .on('--help', () => {
      console.log('  Examples:')
      console.log()
      console.log(`    $ locize create-${term} featureX`)
      console.log(`    $ locize create-${term} featureX --ver production`)
      console.log(`    $ locize create-${term} featureX --api-key <apiKey> --project-id <projectId> --ver <version>`)
      console.log()
    })

  const mergeCmd = program.command(`merge-${term} <${term}>`)
  if (term === 'branch') mergeCmd.alias('mb')
  mergeCmd
    .description(`merge ${term}${deprecated('merge')}`)
    .option('-k, --api-key <apiKey>', 'The api-key that should be used')
    .option('-i, --project-id <projectId>', 'The project-id that should be used')
    .option('-d, --delete [true|false]', `This will delete the ${term} after merging. (default: false)`, 'false')
    .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
    .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
    .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
    .action((name, options) => {
      if (options.configPath) config = readConfig(options.configPath) || config

      const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

      let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint
      if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

      const apiKey = options.apiKey || config.apiKey || process.env.LOCIZE_API_KEY || process.env.LOCIZE_KEY || loginToken
      if (!apiKey) {
        missingApiKey()
        process.exit(1)
        return
      }

      const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
      if (!projectId) {
        console.error(colors.red('  error: missing required argument `projectId`'))
        process.exit(1)
        return
      }

      mergeBranch({
        cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
        apiKey,
        projectId,
        apiEndpoint,
        delete: options.delete === 'true',
        branch: name,
        term
      })
    })
    .on('--help', () => {
      console.log('  Examples:')
      console.log()
      console.log(`    $ locize merge-${term} featureX`)
      console.log(`    $ locize merge-${term} <projectId-of-${term}>`)
      console.log(`    $ locize merge-${term} featureX --delete true`)
      console.log(`    $ locize merge-${term} featureX --api-key <apiKey> --project-id <projectId> --delete true`)
      console.log()
    })

  const deleteCmd = program.command(`delete-${term} <${term}>`)
  if (term === 'branch') deleteCmd.alias('db')
  deleteCmd
    .description(`delete ${term}${deprecated('delete')}`)
    .option('-k, --api-key <apiKey>', 'The api-key that should be used')
    .option('-i, --project-id <projectId>', 'The project-id that should be used')
    .option('-a, --api-endpoint <url>', `Specify the api-endpoint url that should be used (default: ${defaultApiEndpoint})`)
    .option('-C, --config-path <configPath>', `Specify the path to the optional Locize config file (default: ${configInWorkingDirectory} or ${configInHome})`)
    .option('--ct, --cdn-type <standard|pro>', `Specify the cdn endpoint that should be used (depends on which cdn type you've in your Locize project) (default: ${defaultCdnType})`)
    .action((name, options) => {
      if (options.configPath) config = readConfig(options.configPath) || config

      const cdnType = options.cdnType || config.cdnType || process.env.LOCIZE_CDN_TYPE

      let apiEndpoint = options.apiEndpoint || config.apiEndpoint || process.env.LOCIZE_API_ENDPOINT || defaultApiEndpoint
      if (cdnType) apiEndpoint = fixApiPath(apiEndpoint, cdnType)

      const apiKey = options.apiKey || config.apiKey || process.env.LOCIZE_API_KEY || process.env.LOCIZE_KEY || loginToken
      if (!apiKey) {
        missingApiKey()
        process.exit(1)
        return
      }

      const projectId = options.projectId || config.projectId || process.env.LOCIZE_PROJECTID || process.env.LOCIZE_PID
      if (!projectId) {
        console.error(colors.red('  error: missing required argument `projectId`'))
        process.exit(1)
        return
      }

      deleteBranch({
        cdnType: cdnType || cdnTypeOfEndpoint(apiEndpoint),
        apiKey,
        projectId,
        apiEndpoint,
        branch: name,
        term
      })
    })
    .on('--help', () => {
      console.log('  Examples:')
      console.log()
      console.log(`    $ locize delete-${term} featureX`)
      console.log(`    $ locize delete-${term} featureX --api-key <apiKey> --project-id <projectId>`)
      console.log()
    })
}

program
  .command('login')
  .description(`sign in through the browser; the personal access token goes into ${configInHome} and is used whenever no api key is given`)
  .option('--no-browser', 'only print the sign-in URL instead of opening the browser (e.g. over SSH, with the port forwarded)')
  .option('--port <port>', 'the local port the sign-in returns to (default: a free one)')
  // ours only (dev.locize.app): hidden from the help, like LOCIZE_OAUTH_ENDPOINT
  .addOption(new Option('--oauth-endpoint <url>', 'the Locize app that signs you in').hideHelp())
  .action((options) => {
    login({
      oauthEndpoint: options.oauthEndpoint || process.env.LOCIZE_OAUTH_ENDPOINT,
      browser: options.browser,
      port: options.port ? parseInt(options.port, 10) : 0,
      configPath: configInHome
    })
  })
  .on('--help', () => {
    console.log('  Examples:')
    console.log()
    console.log('    $ locize login')
    console.log('    $ locize login --no-browser --port 53682')
    console.log()
    console.log('  CI keeps using an api key (--api-key or LOCIZE_API_KEY).')
    console.log()
  })

program
  .command('logout')
  .description(`revoke the token locize login kept in ${configInHome} and remove it`)
  .addOption(new Option('--oauth-endpoint <url>', 'the Locize app that revokes the token').hideHelp())
  .action((options) => {
    logout({
      oauthEndpoint: options.oauthEndpoint || process.env.LOCIZE_OAUTH_ENDPOINT,
      configPath: configInHome
    })
  })

program.parse(process.argv)

if (!process.argv.slice(2).length) {
  program.outputHelp(colors.red)
}
