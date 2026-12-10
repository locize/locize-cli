[![Tests](https://github.com/locize/locize-cli/workflows/node/badge.svg)](https://github.com/locize/locize-cli/actions?query=workflow%3Anode)
[![npm](https://img.shields.io/npm/v/locize-cli.svg)](https://npmjs.org/package/locize-cli)


# locize-cli

The official CLI of [Locize](https://www.locize.com): it syncs the translation files in your repository with your Locize project, on your machine or in CI.

**Documentation: [www.locize.com/docs/integration/cli](https://www.locize.com/docs/integration/cli)**. `locize <command> --help` lists the options of a command in the terminal.


## <a name="step-0-install-the-cli"></a>Install

With npm:

```sh
npm install -g locize-cli
```

or run it without installing: `npx locize-cli <command>`.

Without Node.js, install the [released](https://github.com/locize/locize-cli/releases) binary. On Linux or macOS:

```sh
curl -fsSL https://raw.githubusercontent.com/locize/locize-cli/main/install.sh | sh
```

On Windows, in PowerShell:

```powershell
iwr https://raw.githubusercontent.com/locize/locize-cli/main/install.ps1 -useb | iex
```


## <a name="sign-in-instead-of-passing-an-api-key"></a>Sign in

```sh
locize login
```

The CLI opens the browser, and you sign in with your Locize account. It keeps a personal access token in `~/.locize` and works as you, as far as your role allows, in all your projects. The token is valid for 90 days; `locize logout` revokes it. Signing in on a server over SSH, and the API key for CI: [sign in](https://www.locize.com/docs/integration/cli#sign-in).


## Sync

```sh
locize sync --project-id <your-project-id> --path ./locales
```

Sync sends the keys of your source language to Locize, deletes in Locize the keys you deleted locally, and writes the translations back into your files, one folder per language and one file per namespace (`locales/en/common.json`). Commit your files first: sync writes into them. What to check before the first run, and every option: [sync](https://www.locize.com/docs/integration/cli/sync).

An option of `true` or `false` also works without a value, which means `true`: `locize sync --dry` is the same as `locize sync --dry true`. Since 12.14.0, `--review` is called `--proposal` and `--reference-language-only` is called `--source-language-only` (`-R`); the old names keep working until locize-cli 13.


## Moved to www.locize.com

The sections that were in this README are pages of the documentation now:

| Section | Now |
| --- | --- |
| <a name="synchronize-locize-with-your-repository-or-any-other-local-directory"></a>`sync` and its options | [www.locize.com/docs/integration/cli/sync](https://www.locize.com/docs/integration/cli/sync) |
| <a name="download-current-published-files"></a>`download` | [www.locize.com/docs/integration/cli/download](https://www.locize.com/docs/integration/cli/download) |
| <a name="push-missing-keys-to-locize-from-your-repository-or-any-other-local-directory"></a>`save-missing` | [www.locize.com/docs/integration/cli/commands#save-missing](https://www.locize.com/docs/integration/cli/commands#save-missing) |
| <a name="addingupdating-new-keys"></a><a name="remove-keys"></a><a name="get-keys"></a>`add`, `remove`, `get` | [www.locize.com/docs/integration/cli/commands#add-remove-get](https://www.locize.com/docs/integration/cli/commands#add-remove-get) |
| <a name="copy-version"></a>`copy-version` | [www.locize.com/docs/integration/cli/commands#copy-version](https://www.locize.com/docs/integration/cli/commands#copy-version) |
| <a name="publish-version"></a>`publish-version` | [www.locize.com/docs/integration/cli/commands#publish-version](https://www.locize.com/docs/integration/cli/commands#publish-version) |
| <a name="delete-version"></a>`remove-version` | [www.locize.com/docs/integration/cli/commands#remove-version](https://www.locize.com/docs/integration/cli/commands#remove-version) |
| <a name="delete-namespace"></a>`delete-namespace` | [www.locize.com/docs/integration/cli/commands#delete-namespace](https://www.locize.com/docs/integration/cli/commands#delete-namespace) |
| <a name="migration-of-existing-i18next-files"></a>`migrate` | [www.locize.com/docs/integration/cli/commands#migrate](https://www.locize.com/docs/integration/cli/commands#migrate) |
| <a name="format-local-files-ie-in-combination-with-download-command"></a>`format` | [www.locize.com/docs/integration/cli/commands#format](https://www.locize.com/docs/integration/cli/commands#format) |
| <a name="working-with-workspaces"></a><a name="create-a-new-workspace"></a><a name="sync-or-download-that-workspace"></a><a name="merge-that-workspace"></a><a name="delete-an-unmerged-workspace"></a>Workspaces (`create-branch`, `merge-branch`, `delete-branch` and `--branch` are their deprecated names) | [www.locize.com/docs/integration/cli/workspaces](https://www.locize.com/docs/integration/cli/workspaces) |
| <a name="other-information"></a><a name="additionally-if-these-environment-variables-can-be-set"></a>The `.locize` file, environment variables and their order | [www.locize.com/docs/integration/cli#your-projects-settings](https://www.locize.com/docs/integration/cli#your-projects-settings) |
| File formats (`--format`) | [www.locize.com/docs/integration/file-formats](https://www.locize.com/docs/integration/file-formats) |
| <a name="github-action"></a>GitHub Actions | [www.locize.com/docs/integration/github-action](https://www.locize.com/docs/integration/github-action) |
| Upgrade notes (SheetJS `xlsx` before 12.5.1: on pnpm with 12.5.0 or older, upgrade or set `blockExoticSubdeps: false`; gettext `msgctxt` in 12.10.0) | [CHANGELOG.md](https://github.com/locize/locize-cli/blob/main/CHANGELOG.md) |
