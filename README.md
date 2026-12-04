[![Tests](https://github.com/locize/locize-cli/workflows/node/badge.svg)](https://github.com/locize/locize-cli/actions?query=workflow%3Anode)
[![npm](https://img.shields.io/npm/v/locize-cli.svg)](https://npmjs.org/package/locize-cli)


# Getting started with the locize-cli

## Step 0: Install the cli

### with npm (preferred globally)

```sh
npm install -g locize-cli
```

> ℹ️ Since v12.5.1 the SheetJS `xlsx` library is bundled into the package (Apache-2.0, license included), so installing works with every package manager. Older releases pinned `xlsx` to the official SheetJS CDN tarball (the npm registry version is outdated and has known vulnerabilities), which pnpm 11 (`ERR_PNPM_EXOTIC_SUBDEP`) and npm 12 (`EALLOWREMOTE`) block by default — for locize-cli <= 12.5.0 on pnpm, set `blockExoticSubdeps: false` in your `pnpm-workspace.yaml`.

### with Shell: (downloads [released](https://github.com/locize/locize-cli/releases) (linux or macos) binaries)

```sh
curl -fsSL https://raw.githubusercontent.com/locize/locize-cli/master/install.sh | sh
```

### with PowerShell: (downloads [released](https://github.com/locize/locize-cli/releases) (windows) binaries)

```sh
iwr https://raw.githubusercontent.com/locize/locize-cli/master/install.ps1 -useb | iex
```


## Sign in instead of passing an api-key

```sh
locize login
```

Opens the browser; after you sign in and allow access, the cli keeps a personal access token in `~/.locize` and uses it whenever no api-key is given (as `--api-key`, in a project's own `.locize` file, which then only needs the project-id, or as `LOCIZE_API_KEY`). The token can read, write and manage (versions, languages, workspaces) in all your projects, as far as your role allows, and is valid for 90 days; after that the cli tells you to run `locize login` again.

- `locize logout` revokes it and removes it from `~/.locize`. Every login gets a token of its own (one per machine); each shows as "Locize CLI (OAuth)" under personal access tokens in your profile, where you can also revoke it.
- Over SSH: `locize login --no-browser --port 53682`, with that port forwarded (`ssh -L 53682:127.0.0.1:53682 ...`).
- In CI keep using an api-key (`--api-key` or `LOCIZE_API_KEY`).

> ⚠️ **Filename restrictions**  
> The namespace you choose becomes your on-disk filename, so please avoid these characters:
> ```
> <   (less than)
> >   (greater than)
> :   (colon)
> "   (double quote)
> /   (forward slash)
> \   (backslash)
> |   (vertical bar or pipe)
> ?   (question mark)
> *   (asterisk)
> ```
> These are sometimes illegal on various operating systems, so using them may lead to files not being written or being written incorrectly. If necessary, use only letters, numbers, hyphens ("-") and underscores ("_") in your namespace names.



## Adding/Updating new keys
### Step 1: execute

Add your api-key and your project-id and let's go...

```sh
locize add --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba --language en namespace1 myNewKey "My new value"
```


## Remove keys
### Step 1: execute

Add your api-key and your project-id and let's go...

```sh
locize remove --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba --language en namespace1 myNewKey
```

or

```sh
locize remove common title
```

or remove multiple keys at once (batched into one request per language):

```sh
locize remove common title subtitle description
```


## Get keys
### Step 1: execute

Add your project-id and let's go...

```sh
locize get --project-id my-project-id-93e1-442a-ab35-24331fa294ba --language en namespace1 myNewKey
```

or

```sh
locize get common title
```


## Download current published files

*The CLI will use the normal [API](https://www.locize.com/docs/integration/api) endpoints to download the translations, so normal download charges etc. will occur.*

### Step 1: execute

Add your project-id and let's go...

```sh
locize download --project-id my-project-id-93e1-442a-ab35-24331fa294ba --ver latest --language en --namespace namespace1 --path ./backup
```
*Make sure to use `--ver` and not `--version` (`--version` will print the CLI version).*

or

```sh
locize download
locize download --cdn-type standard
locize download --cdn-type pro
```

or add a format like (json, nested, flat, xliff2, xliff21, xliff22, xliff12, xlf2, xlf21, xlf22, xlf12, android, yaml, yaml-rails, yaml-rails-ns, yaml-nested, yml, yml-rails, yml-nested, csv, xlsx, po, strings, resx, fluent, tmx, laravel, properties, xcstrings)

The json, nested, nested and Rails YAML, laravel and fluent exports nest keys at their dots and warn, once per namespace, about every key that nesting loses, usually a key below another key's value (for example `button.tooltip` next to `button`) or a key ending in a dot or containing `..` (for example `Saved.` or `errors..required`). In `json`, a key with a space, comma or `?` stays whole. Nested and Rails YAML write the whole namespace flat when a key has a space, comma or `?`, or sits directly below another key's value. The export still uses the requested format; use `--format flat` for flat JSON, or `--format yaml` / `--format yml` for flat YAML (without the Rails language or namespace wrappers), to keep every key. Laravel and Fluent have no flat format: rename such keys. Warnings can only detect keys present in the input, not keys already lost from a published export.

*Special formats:*
- use yaml-rails to have the language code in the resulting yaml as root object
- use yaml-rails-ns to have the namespace in the resulting yaml as first key scope
- xcstrings (Apple String Catalog): conversion happens at the file level, not at the in-string syntax level — i18next-style plural suffixes (`key_one`/`key_other`) stay separate entries (they are not merged into `variations.plural`) and interpolation placeholders like `{{name}}` are not rewritten to `%@`/`%lld` format specifiers. For a clean String Catalog export, the content should already use xcstrings-native plural variations and format specifiers.

```sh
locize download --project-id my-project-id-93e1-442a-ab35-24331fa294ba --ver latest --language en --namespace namespace1 --path ./backup --format android
```

### GitHub Action

There's also a [GitHub Action](https://github.com/marketplace/actions/locize-download) that handles the download in your CI/CD workflow.


## Synchronize Locize with your repository (or any other local directory)
By using the sync command, you can keep your existing code setup and synchronize the translations with Locize.
An example on how this could look like can be seen in [this tutorial](https://github.com/locize/react-tutorial#step-1---keep-existing-code-setup-but-synchronize-with-locize).

**⚠️ Since the remote source are the published translations, make sure the desired version is set to auto publish mode. Alternatively use the `--unpublished true` argument (these requests count as [private downloads](https://www.locize.com/docs/integration/api#fetchfilter-the-unpublished-namespace-resources): included from the Growth plan on, refused with a 403 on Free, Starter and Starter-Plus). ⚠️**

*The CLI will use the normal [API](https://www.locize.com/docs/integration/api) endpoints, so normal modification and download charges etc. will occur.*

*If you need to change or remove multiple keys, please do NOT execute the sync command after each individual key change, but make the changes all together and then execute the sync command once.*

### Step 1: Go near to your translation files

```sh
cd my-awesome-project/locales
```

Make sure you have this type of tree structure:
Each language should be a directory and each namespace should be a file

    locales
    ├── en
    │   ├── namespace1.extension
    │   ├── namespace2.extension
    │   ├── ...
    ├── de
    │   ├── ...

the cli by will use the directory name as language and the filename (without extension as namespace name).


### Step 3: execute

Add your api-key and your project-id and let's go...

```sh
locize sync --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba
locize sync --cdn-type standard --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba
locize sync --cdn-type pro --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba
```

or add a format like (json, nested, flat, xliff2, xliff21, xliff22, xliff12, xlf2, xlf21, xlf22, xlf12, android, yaml, yaml-rails, yaml-rails-ns, yaml-nested, yml, yml-rails, yml-nested, csv, xlsx, po, strings, resx, fluent, tmx, laravel, properties, xcstrings)

*Special formats:*
- use yaml-rails to have the language code in the resulting yaml as root object
- use yaml-rails-ns to have the namespace in the resulting yaml as first key scope
- xcstrings (Apple String Catalog): conversion happens at the file level, not at the in-string syntax level — i18next-style plural suffixes (`key_one`/`key_other`) stay separate entries (they are not merged into `variations.plural`) and interpolation placeholders like `{{name}}` are not rewritten to `%@`/`%lld` format specifiers. For a clean String Catalog export, the content should already use xcstrings-native plural variations and format specifiers.

```sh
locize sync --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba --format android
```

*Files without a language code:* the reference file of Android (`res/values/strings.xml`), Java (`messages.properties`), .NET (`Strings.resx`) or Angular (`messages.xlf`) has no code in its name. Give its own mask with `--reference-language-path-mask`, and keep `--path-mask` for the other languages:

```sh
locize sync --path app/src/main/res --path-mask "values-{{language}}/{{namespace}}" --reference-language-path-mask "values/{{namespace}}" --namespace strings --format android
locize sync --path src/main/resources --path-mask "{{namespace}}_{{language}}" --reference-language-path-mask "{{namespace}}" --namespace messages --format properties
```

Name the namespaces with `--namespace` when the reference mask's file name is the namespace alone, or every file in that folder would count (`colors.xml`, `application.properties`). For a first import, list the languages with `--languages` (with `--reference-language-only false`), as folders like `values-de` are not discovered. In `values-{{language}}` folders the language has Android's code (`values-pt-rBR` for `pt-BR`, `values-b+sr+Latn` for `sr-Latn`). Strings marked `translatable="false"` are not sent to Locize, are left out of the target languages and stay in the reference file exactly as written, at the end of `<resources>`.

**‼️ By default: The reference language in your local repository is the master ‼️**

- if you have new keys in your local namespace it will add the missing one to Locize
- if you have new namespaces in your local language directory it will add the missing one to Locize
- if you have less keys (you have deleted some keys) in your local namespace it will remove them in Locize too
- all non reference languages will always be just locally replaced by what is published on Locize, unless the *--skip-delete true* argument is used
- if you change the values of existing keys in the reference language, it will not change them in Locize (to change the existing values you have to change it directly in Locize or use the *--update-values true* argument)
- if you update existing keys (with *--update-values true*) the automatic translation is not triggered, unless the *--auto-translate true* argument us used
- if you want to restrict the automatic translation to specific target languages only, you can use the *--auto-translate-languages de,fr* argument (together with *--auto-translate true*); if omitted, all languages are auto-translated
- **if you want to take into account all languages instead of the reference language only while comparing the namespace content between local and remote, you can use the command argument *--reference-language-only false***
- **if you want your target languages to arrive as review proposals instead of being written directly, you can use the command argument *--review true* (together with *--reference-language-only false*); the values only go live once someone accepts them in the editor, and it applies to target languages only, never to your reference language. [Review proposals](https://www.locize.com/docs/review-workflow) have to be enabled for those languages in your project settings**
- **if your target languages should go live right away but still get a second look, use *--needs-review true* (together with *--reference-language-only false*): every sent value is marked as needing review and shows up in the editor's review queue until someone confirms it. Target languages only; ignored together with *--review true*. See [review workflow](https://www.locize.com/docs/review-workflow)**
- **gettext files carry that mark as `#, fuzzy`: fuzzy entries in your `.po` files arrive marked as needing review (target languages), and a download with *--unpublished true* writes marked values back out as fuzzy (published files carry no marks)**
- **gettext files keep entries that differ only by their `msgctxt` apart (*--format po* or *gettext*): the key holds `msgid` and `msgctxt` joined by U+0004, as gettext does in `.mo` files, and keys the sync adds also get the `msgctxt` as their context; *--format po_i18next* or *gettext_i18next* map `msgctxt` to i18next's `_` context instead (see the 12.10.0 changelog entry when upgrading)**
- **if you want to take into account the modification time while comparing the namespace content between local and remote, you can use the command argument *--compare-modification-time true***
- **if you only want to sync the keys that changed on your current git branch (for example to auto-translate just a pull request's diff), use *--changed-only true*: it diffs your local reference-language files against the merge-base with the base branch (auto-detected via origin/HEAD, main, master, or set explicitly with *--base &lt;ref&gt;*) and restricts additions, value updates and auto-translation to those keys (deletions are skipped). Keys are scoped per namespace file, and if any plural variant of a key changed, all its plural forms are included (target languages often need more CLDR plural forms than the source). Requires git and a non-shallow checkout; on GitHub Actions use `actions/checkout` with `fetch-depth: 0`**

```sh
locize sync --changed-only true --auto-translate true
locize sync --changed-only true --base develop
```


### Step 4: verify

Navigate to your Locize project and check the results => [www.locize.app](https://www.locize.app)


## Push missing keys to Locize from your repository (or any other local directory)
This is useful, when i.e. using [i18next-scanner](https://github.com/i18next/i18next-scanner), like described [here](https://github.com/locize/i18next-locize-backend/issues/315#issuecomment-586967039).
The save-missing command uses the [missing API](https://www.locize.com/docs/integration/api#missing-translations) and the sync command uses the [update API](https://www.locize.com/docs/integration/api#update-or-remove-translations).
So, if you want to save new keys (that does not exist in Locize), the save-missing command is the better choice.
Doing so, you can then for example make use of the “created by missing API" filter in the Locize UI.
Also, using this save-missing command does not generate extra modification costs.

But if you need to update existing keys, the sync command is the correct choice.

### Step 1: Go near to your translation files

```sh
cd my-awesome-project/locales
```

Make sure you have this type of tree structure:
Each language should be a directory and each namespace should be a file

    locales
    ├── en
    │   ├── namespace1.extension
    │   ├── namespace2.extension
    │   ├── ...
    ├── de
    │   ├── ...

the cli by will use the directory name as language and the filename (without extension as namespace name).


### Step 3: execute

Add your api-key and your project-id and let's go...

```sh
locize save-missing --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba
locize save-missing --cdn-type standard --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba
locize save-missing --cdn-type pro --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba
```

or add a format like (json, nested, flat, xliff2, xliff21, xliff22, xliff12, xlf2, xlf21, xlf22, xlf12, android, yaml, yaml-rails, yaml-rails-ns, yaml-nested, yml, yml-rails, yml-nested, csv, xlsx, po, strings, resx, fluent, tmx, laravel, properties, xcstrings)

```sh
locize save-missing --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba --format android
```

### Step 4: verify

Navigate to your Locize project and check the results => [www.locize.app](https://www.locize.app)


## Copy version

*It uses this [API endpoint](https://www.locize.com/docs/integration/api#copy-all-translations-from-one-version-to-another) and it's the same behavior like [overwriting](https://www.locize.com/docs/versioning#overwrite-or-copy) via the UI.*

### Step 1: execute

Add your api-key (of target version) and your project-id and let's go...

```sh
# this will copy version latest to production
locize copy-version latest --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba --ver production
```
*Make sure to use `--ver` and not `--version` (`--version` will print the CLI version).*


## Publish version
### Step 1: execute

Add your api-key and your project-id and let's go...

```sh
locize publish-version --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba --ver production
```


## Delete version

*It uses this [API endpoint](https://www.locize.com/docs/integration/api#remove-a-version).*

### Step 1: execute

Add your api-key and your project-id and let's go... Deleting a version needs an API key with the `admin` role, or a personal access token with the `manage` scope of an admin or of a manager without version, language or namespace restriction.

```sh
# this will remove version tmp-ver
locize remove-version tmp-ver --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba
```


## Delete namespace
### Step 1: execute

Add your api-key and your project-id and let's go...

```sh
locize delete-namespace common --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba --ver latest
```
*Make sure to use `--ver` and not `--version` (`--version` will print the CLI version).*


## Migration of existing i18next files
We suggest to use the sync command instead of the migrate command.
The migrate command should be used only once and only works with json files.

### Step 1: Go near to your translation files

At the moment only i18next translation files (json) are supported

```sh
cd my-awesome-project/locales
```


### Step 2: Decide if you want to migrate all languages or only one

If you have a directory structure like this:

    locales
    ├── en
    │   ├── namespace1
    │   ├── namespace2
    │   ├── ...
    ├── de
    │   ├── ...

the cli by default will try to use the directory name as language.


If you have a directory structure like this:

    locales
    ├── namespace1
    ├── namespace2
    ├── ...

you can use the `--language` option to define the language.


### Step 3: execute

Add your api-key and your project-id and let's go...

```sh
locize migrate --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba --path ./en --language en
```
_Passing the argument --replace will empty the optionally existing namespace before saving the new translations. (default: false)_

### Step 4: verify

Navigate to your Locize project and check the results => [www.locize.app](https://www.locize.app)



## Format local files (i.e. in combination with download command)
### Step 1: execute

Add your api-key and your project-id and let's go...

```sh
locize format path/to/dictionary --format android
```


## Working with workspaces

A workspace is what Locize called a branch until v3. The commands below call the API's workspace paths. `create-branch` (`cb`), `merge-branch` (`mb`), `delete-branch` (`db`) and `--branch` still work the same way and print the same lines, but are deprecated.

### Create a new workspace

```sh
locize create-workspace featureXYZ --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba --ver latest
```

### Sync or Download that workspace

```sh
locize sync --workspace featureXYZ --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba

locize download --workspace featureXYZ --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba
```

### Merge that workspace

```sh
locize merge-workspace featureXYZ --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba --delete true
```

### Delete an unmerged workspace

```sh
locize delete-workspace featureXYZ --api-key my-api-key-d9de-4f55-9855-a9ef0ed44672 --project-id my-project-id-93e1-442a-ab35-24331fa294ba
```


## Other information

You can define a config file in your home directory (or wherever you want (by specifying it in the command)) that contains defaults for your commands.
i.e.

```sh
cat /Users/user/.locize

apiKey = my-api-key-d9de-4f55-9855-a9ef0ed44672
projectId = my-project-id-93e1-442a-ab35-24331fa294ba
language = en
version = latest
cdnType = standard
```

like this you can just work like this:

```sh
locize sync
```

or

```sh
locize add common title "the title of my cool app"
```

### Additionally if these environment variables can be set:

- LOCIZE_PROJECTID or LOCIZE_PID
- LOCIZE_API_KEY or LOCIZE_KEY
- LOCIZE_VERSION or LOCIZE_VER
- LOCIZE_LANGUAGE or LOCIZE_LANG or LOCIZE_LNG
- LOCIZE_CDN_TYPE

they will also be considered with this priority:

1. argument as part of command (i.e. locize sync --project-id ...)
2. config value in .locize file (i.e. projectId = ...)
3. env variable (i.e. LOCIZE_PROJECTID) / or .env file

In case you have a .env file in the current working directory, it will be used to load environment variables from that .env file into process.env.
