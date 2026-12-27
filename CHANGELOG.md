# locize-cli change log

All notable changes to this project will be documented in this file.

Project versioning adheres to [Semantic Versioning](http://semver.org/).
Change log format is based on [Keep a Changelog](http://keepachangelog.com/).

## [12.15.0](https://github.com/locize/locize-cli/compare/v12.14.2...v12.15.0) - 2026-12-27

- Android files (`--format android`): texts with tags come through whole, with `android-string-resource` 2.6.0.
  - A `<plurals>` item with a tag keeps its text. Until now everything from the first tag on was left out: `sync` and
    `migrate` sent `Delete <xliff:g>%1$d</xliff:g> message?` as `Delete `, and `sync` then wrote that into your file.
    If a project holds such texts, restore your source file and run `sync --update-values true` once.
  - Texts with tags have readable characters in Locize: `%1$s` and `été` instead of `%1&#x24;s` and `&#xe9;t&#xe9;`. For
    texts sent before, `sync` names them as different once more; `--update-values true` sends them. The files stay the
    same either way.
  - Apostrophes in texts with tags are escaped, so Android builds the file, and a text like `Tom & Jerry <b>x</b>` or
    HTML with `<br>` no longer stops a `download` or `sync`.
  - Texts with tags are written in one line, without the spaces the line breaks added in the app. Your files change once.
- `gettext-converter` is updated to 1.4.3, which fixes
  [GHSA-m7h9-48qf-35rm](https://github.com/locize/gettext-converter/security/advisories/GHSA-m7h9-48qf-35rm): a `.po`
  file with very many empty lines could block the parser for a long time. The CLI was not affected, as it passes the
  file as text.

## [12.14.2](https://github.com/locize/locize-cli/compare/v12.14.1...v12.14.2) - 2026-12-22

- `sync` names the texts that differ from Locize and that it does not send. Without `--update-values true` your file
  gets the text from Locize for them; until now the output did not mention it. It names them with `--dry`, with
  `--changed-only` and for texts sent as review proposals too, and a tip points to `--update-values`.
- `sync --update-values true` waits for Locize to publish when it sent only changed texts, as it does for new keys
  (5 seconds more). Before, the download could come too early and write the old text back into your file, and the next
  run then sent that old text to Locize. The output also no longer says "nothing to update" after such an update.
- `sync --compare-modification-time true` says how many texts are newer in Locize without `--update-values` too, and
  `--dry` which ones.
- `sync --help` says it as well, for `--update-values` and `--source-language-only`.

## [12.14.1](https://github.com/locize/locize-cli/compare/v12.14.0...v12.14.1) - 2026-12-14

- `--auto-translate-review` sends `false` as well as `true`, as given. Left out, the CLI sends nothing and the
  Locize API's default applies: today that is `false`; once automatic translations follow the review workflow on
  every channel (to be announced in the Locize News), the project's review setting decides. Before, `false` was not
  sent at all.
- `save-missing`, `add` and `migrate` take `--auto-translate-review` too, so a pipeline can ask for review proposals
  or for direct saving with every command that adds keys.

## [12.14.0](https://github.com/locize/locize-cli/compare/v12.13.4...v12.14.0) - 2026-12-10

- An option of `true` or `false` also works without a value, which means
  `true`: `--dry` is the same as `--dry true`, `-R` the same as `-R true`.
  This holds for every such option of every command (`sync`, `download`,
  `save-missing`, `migrate`, `copy-version`, `publish-version`, `format` and
  `merge-workspace`). `--dry true` and `--dry false` work as before, and an
  option left out keeps its default. A value other than `true` or `false` is
  now refused with a message before the command runs; before, it counted as
  `false` (`--dry yes` ran for real, `-R no` counted as `true`). So give such
  an option without a value after a command's argument, not in front of it:
  `locize format ./locales --dry`.
- New option names, as the Locize app names these things: `--proposal` for
  `--review` (sends target languages as review proposals) and
  `--source-language-only` for `--reference-language-only` (`-R` stays).
  `--help` shows the new names. The old names keep working until locize-cli
  13. Given both with different values (`--proposal true --review false`),
  the command stops with a message.
- `sync` and `download` with `--workspace` (or `--branch`) use the
  workspace's own version, so `--ver` has no effect there. They now say so in
  a warning when `--ver` names a version other than `latest`, and run as
  before.
- `download`, `sync` and `format` writing a nested format (such as `--format
  json`) wrote an array full of `null` where the numbered keys of an object
  lay far apart: `list.0` and `list.1000` became an array of 1,001 places,
  999 of them `null`. Such an object stays an object now: the check that
  turns a mostly empty array into an object now also
  counts the last key of the array.
- `copy-version --help` describes `--ignore-if-version-exists` (it skips the
  copy when the target version exists already) instead of repeating the text
  of `--project-id`.

## [12.13.4](https://github.com/locize/locize-cli/compare/v12.13.3...v12.13.4) - 2026-12-05

- On Windows, a `--path-mask` or `--reference-language-path-mask` typed with
  `/` (such as `{{language}}/{{namespace}}`, as the docs write masks) found no
  local file. `sync` then sent nothing and wrote the project's texts over the
  local files, so a change not yet in Locize was lost; `save-missing` sent
  nothing. `sync`, `save-missing` and `download` now read a `/` in a mask as
  the folder separator on every system, so such a mask works on Windows as on
  macOS and Linux: `sync` also removes and writes the language folders again
  (see "Before you run it" in the sync docs), and `download --language` with
  `--language-folder-prefix` writes without the prefixed folder. The default
  mask was not affected. On macOS and Linux nothing changes.

## [12.13.3](https://github.com/locize/locize-cli/compare/v12.13.2...v12.13.3) - 2026-12-05

- `sync` against a project created a moment ago, whose languages file the
  server has not built yet, waits for that file (up to 15 seconds) before it
  creates any language. With it, the run knows the project's source language
  and stops before any change when no local file is in it (12.13.1): before,
  it created the local languages first (files in `en-US` next to a project in
  `en`) and never stopped. A dry run against such a project no longer fails
  with "no languages yet" either. A project still without languages after the
  wait is set up from the local languages as before. The wait also comes
  before the error for an unknown project id, so that error now takes about
  15 seconds longer.
- `migrate` (with folders named by language, the default, also run by
  i18next-cli's `locize-migrate`) stops before any change, as `sync` does
  since 12.13.1, when no folder is in the project's source language and a
  language of the folders is not in the project. Before, folders in `en-US`
  next to a project in `en` added `en-US` and uploaded the source texts into
  it. The message names the way out: rename the source folder to the
  project's code, migrate a folder without a language code alone with
  `--language`, or add the language in the project settings first. It waits
  for the languages file of a project created a moment ago as `sync` does; a
  project still without languages after the wait gets every local language,
  as before; here too, an unknown project id now takes about 15 seconds
  longer before its error.

## [12.13.2](https://github.com/locize/locize-cli/compare/v12.13.1...v12.13.2) - 2026-12-03

- security: update `gettext-converter` to 1.4.2. Converting a `.po` file wrote
  onto `Object.prototype` or onto a built-in function that every object shares,
  for some key names: when writing one (`download`, `sync` and `format` with
  `--format po`) for a key whose context is named `__proto__` (the key and
  `__proto__` joined by the context separator) or whose plural form belongs to
  a key named `__proto__`, `constructor`, `toString` or `valueOf`, and when
  reading one (`sync`, `save-missing` and `format`) for a msgid such as
  `toString##x`. A project with such a key, or a `.po` file with such a msgid,
  polluted the process of the CLI. The dependency is pinned exactly, so this
  bump is needed to pick the fix up. `android-string-resource` is updated to
  2.5.1 for the Android item below.
- `.po` files: a msgid named `constructor` or `prototype`, or with one of them
  as a segment (`a##constructor`), is read as any other key. Before, it was
  left out, so `sync` did not send it and removed it from the project where
  the project had it. A msgid named `__proto__` stays out.
- Android: a `<string>` named like a property every object has (`toString`,
  `constructor`, `valueOf`, `hasOwnProperty`, ...) is read. Before, a file with
  one of them stopped `sync`, `save-missing` and `format` with "Invalid content
  for "android" format! ... valueOf.indexOf is not a function".
- `get` reports a key named like a built-in property (`toString`,
  `constructor`, `valueOf`) as not found when the namespace has no such key,
  alone or in a comma separated list. Before, it printed the inherited
  function, and a list of such keys did not fail.
- `--namespace` (one name or a comma separated list) with `--unpublished` or
  `--overridden-only` no longer makes `sync` and `download` ask for a namespace
  named like a built-in property (`constructor`, `toString`) that the project
  does not have. Before, they requested it anyway.
- A namespace named like a built-in property (`constructor`, `toString`,
  `valueOf`) is handled as any other by `sync` and `download`. Before,
  `--format xcstrings` stopped with "... .push is not a function", `--format
  android` with "Cannot read properties of undefined (reading 'filter')", and
  `download --skip-empty false` left out the empty file of such a namespace for
  a language that lacks it.

## [12.13.1](https://github.com/locize/locize-cli/compare/v12.13.0...v12.13.1) - 2026-12-03

- `sync` stops before it changes anything when no local file is in the
  project's source language and a language of the local files is not in the
  project (files in `en-US`, project in `en`), also with `--dry true`. Before,
  it added that language to the project and, finding no local source file,
  downloaded the project's translations instead of sending the local files.
  The message names the way out: rename the source files to the project's
  code, name source files without a code with `--reference-language-path-mask`,
  or add the language in the project settings first. An empty folder (a sync
  to download), target files of languages the project has and a run with
  `--clean true` are synced as before.
- `download --format xcstrings` with `--unpublished true` or
  `--overridden-only true` writes the catalog as a JSON object, as the
  published path does; since 9.0.1 (`--overridden-only` since 10.2.0) it wrote
  the whole catalog as one quoted string.
- `sync` and `save-missing` send a key named like a built-in property
  (`toString`, `constructor`, `valueOf`) that the project lacks, and `sync`
  removes one that only the project has (with `--skip-delete true` it leaves
  that key out of the local file), as any other key; before, the comparison
  read the inherited property and left such a key alone.
- update locize-xcstrings to 2.0.1: `download --format xcstrings` keeps a key
  named like a built-in property (`toString`, `constructor`), which it dropped
  before, and reading a `.xcstrings` file no longer writes onto
  `Object.prototype` (a key named `__proto__` is left out).

## [12.13.0](https://github.com/locize/locize-cli/compare/v12.12.2...v12.13.0) - 2026-12-02

- `sync`, `download` and `save-missing` take `--reference-language-path-mask`:
  the path mask of the reference language when its files have no language
  code, as Android's `values/strings.xml`, Java's `messages.properties`, .NET's
  `Strings.resx` or Angular's `messages.xlf`. One `sync` now covers such a
  project, for example
  `--path-mask "values-{{language}}/{{namespace}}" --reference-language-path-mask "values/{{namespace}}" --namespace strings`.
  Before, the reference file could only be synced on its own with `--language`,
  and a mask with the language wrote it a second time (`values-en/`). A mask
  whose file name is the namespace alone (`values/{{namespace}}`,
  `{{namespace}}`) needs the namespaces named with `--namespace`; without it
  `sync` and `save-missing` stop, as every file in that folder would count as
  a reference file (`colors.xml`, an `application.properties`).
- Android: in `values-{{language}}` folders a language is read and written with
  Android's own code, `pt-BR` as `values-pt-rBR` and `sr-Latn` as
  `values-b+sr+Latn`; a language the project spells `pt_BR` keeps that
  spelling. Before, such a folder was not read, and the language was written as
  `values-pt-BR`, which Android does not load. `--clean true` also removes the
  `values-b+…` folders.
- Android: a `<string>`, `<string-array>` or `<plurals>` marked
  `translatable="false"` stays out of Locize. `sync` and `save-missing` no
  longer send it, and the files `sync` and `download` write leave it out of the
  target languages and write it back into the reference file exactly as it
  stands there, at the end of `<resources>` (android-string-resource 2.5.0),
  read from that file right before it is overwritten, or before
  `--clean-local-files` deletes it. Before, the attribute was lost and the
  string was translated into every language. Such keys that earlier runs sent are
  removed from Locize by the next `sync` (a dry run lists them), unless
  `--skip-delete true`.
- `sync` and `save-missing` read local `.xcstrings` files again: since 12.0.0
  every run stopped with "Invalid content for "xcstrings" format!", and
  `sync --changed-only` could not read the catalog at the base. With the
  default mask the catalog is found where `sync` writes it.
- A mask with the language after the namespace (`{{namespace}}.{{language}}`,
  `{{namespace}}_{{language}}`) reads a file whose language stands where the
  mask has it. Before, a namespace that holds the language code was skipped
  (`devise.de.yml`, `messages_es.properties`), and `es`, `am`, `ce`, `na` and
  `pa` were never read, as the mask's word "namespace" holds them. A mask with
  a folder reads only the files its file name fits: before, every file in that
  folder was read, and one such as `application.properties` beside
  `messages_de.properties` stopped the run.
- `@donedeal0/superdiff` 4.3.2, `fast-csv` 5.0.8, `yaml` 2.9.1.

## [12.12.2](https://github.com/locize/locize-cli/compare/v12.12.1...v12.12.2) - 2026-11-30

- A `tmx` file whose units have no `group` entry, as other tools write it, is
  read: its units belong to the file's namespace, next to the units of the
  first group. 12.12.1 refused such a file and named the characters of a text
  as its languages; earlier versions found no texts in it.
- A `tmx` segment with inline elements (`<ph>`, `<bpt>`, ...) in the language
  of its file stops the run and names the unit: only plain text is read.
  Before, the parsed element was taken as the text of the key.
- `tmexchange` 2.0.7: a `tmx` unit or group named `__proto__` no longer writes
  onto `Object.prototype` (it is left out), and one named `constructor` or
  `toString` is read as a key instead of writing onto `Object`.

## [12.12.1](https://github.com/locize/locize-cli/compare/v12.12.0...v12.12.1) - 2026-11-30

- The `csv`, `xlsx`, `xliff` and `tmx` files that `download` and `sync` write
  carry the reference texts again. Since 12.0.0 the reference column of a `csv`
  or `xlsx` file was empty, an `xliff` file had empty sources and two stray
  units (`result` and `lastModified`), and a `tmx` file had no units at all.
  A `tmx` file written by 12.0.0 to 12.12.0 is still empty on disk: download it
  again before the next `sync`, which reads it as an empty namespace and
  removes its keys.
- `format` no longer empties a `tmx` file, and no longer adds stray units to an
  `xliff` file.
- `csv` files can be read again: since 12.0.0 `sync` and `save-missing` failed
  on a local `csv` file and `format` on every `csv` file, with "Invalid content
  for "csv" format!".
- A `csv`, `xlsx` or `tmx` file of a target language is read from the column
  (in `tmx` the segment) of that language. Before, `format` and `sync` with
  `--reference-language-only false` read the reference column of every file: a
  changed translation was never sent, `--update-values true` sent the reference
  text as the translation, `format` wrote it over the translation, and next to
  an empty reference column `sync` removed the keys of that language.
- A `csv` or `xlsx` file without a `key` column or without the column of its
  language now stops the run and names the missing column, for example a `csv`
  saved with `;` as separator; so does a `tmx` file whose units have no segment
  of its language. Before, such a file was read as a namespace without texts,
  and `sync` removed every key of it.
- A cell typed as a number in an `xlsx` file is read as its text. Before, the
  key counted as missing, and `sync` removed it.
- `format` reads an `xliff` file as `sync` does: a reference-language file
  whose targets are all empty is read from its sources. It no longer changes
  the reference texts of the other files when plural forms differ between the
  languages.
- A key named like a built-in object property (`constructor`, `toString`) that
  the reference language lacks no longer gets a function's source as reference
  text in `csv` and `xlsx`, and no longer breaks a `tmx` export; in `xliff` no
  built-in stands in for a missing source or target.
- `--overridden-only` no longer leaves out an overridden key with a `.` in its
  name (the API answers such keys nested). In `csv`, `xlsx` and `xliff` a key
  that only the target language overrides gets its reference text, and it
  keeps its unit in `tmx`.

## [12.12.0](https://github.com/locize/locize-cli/compare/v12.11.1...v12.12.0) - 2026-11-29

- Branches are workspaces now, as in Locize v3: new commands `create-workspace`,
  `merge-workspace` and `delete-workspace`, the option `--workspace` (`--ws`)
  for `download` and `sync`, and the exports `createWorkspace`,
  `mergeWorkspace`, `deleteWorkspace` and `getWorkspaces`; `opt.workspace`
  works in the workspace functions, `download` and `sync`. All of them call
  the API's workspace paths.
- `create-branch` (`cb`), `merge-branch` (`mb`), `delete-branch` (`db`),
  `--branch` and the branch exports keep working and print the same lines as
  before, but are deprecated. They call the workspace paths too.

## [12.11.1](https://github.com/locize/locize-cli/compare/v12.11.0...v12.11.1) - 2026-11-27

- The export warning from 12.11.0 now compares the written output with the
  input, so it names exactly the keys an export loses: no warning when a value
  survives (such as `msg.Saved.` next to `msg.Saved`, or a namespace that stays
  flat), and a warning for keys like `offset.-1` or `size.1e3` too. `yml-*`
  formats point to `--format yml`. `laravel` and `fluent` warn as well and ask
  to rename the keys, as they have no flat format. YAML no longer warns when it
  keeps a namespace flat, since nothing is lost.
- Nested exports (`json`, `nested`, YAML, `laravel`, `fluent`) keep keys named
  like built-in object properties (`constructor`, `toString`, `valueOf`, also
  as a path segment such as `constructor.title`), which were dropped before.
  Such keys no longer write onto JavaScript built-ins in the CLI process.

## [12.11.0](https://github.com/locize/locize-cli/compare/v12.10.9...v12.11.0) - 2026-11-27

- `json`, `nested` and nested / Rails YAML exports warn about conflicting key
  paths (such as `button` and `button.tooltip`) and empty key segments (a
  trailing dot as in `Saved.`, or `..` as in `errors..required`) that can lose
  values. YAML also warns when it keeps conflicting keys flat. Each issue is
  reported once per namespace, with at most ten listed per warning. Output
  behavior is unchanged: use `--format flat` for flat JSON or `--format yaml`
  for flat YAML (without Rails wrappers) to preserve the keys.

## [12.10.9](https://github.com/locize/locize-cli/compare/v12.10.8...v12.10.9) - 2026-11-08

- `sync --delete-remote-namespace` no longer deletes a namespace whose name has a space, a
  non-ASCII letter or another character a URL encodes: it compared the encoded name, found no
  local file and deleted that namespace on every run. A namespace really missing locally is
  deleted by its encoded name, so `a#b` no longer deletes `a`.
- `download` and `sync` read a listed file's language and namespace by name: a namespace with
  `/` in its name (`legacy/ns`) is written to `legacy/ns.json` (its folder created on Windows
  too) instead of over `legacy.json`, and an unpublished one is pulled as one namespace.
- a listed file, or with `--unpublished` a name from the project's statistics, with an empty,
  `.` or `..` part (split at `/` and `\`) in its version, language or namespace is skipped
  instead of written outside the target folder.
- `download --language` / `--namespace` ask for a name with special characters encoded.

## [12.10.8](https://github.com/locize/locize-cli/compare/v12.10.7...v12.10.8) - 2026-11-06

- a request answered with HTTP 429 is retried after the `Retry-After` the API
  sends (at most 30 seconds, three retries), instead of failing at once.
- `delete-branch` and `merge-branch --delete` no longer fail when the job poll is
  refused after the branch is already gone.

## [12.10.7](https://github.com/locize/locize-cli/compare/v12.10.6...v12.10.7) - 2026-11-05

- nested downloads skip a key with a `__proto__` segment or a `constructor.prototype`
  pair: such a key would write onto `Object.prototype` of the CLI process.
- `remove-version` needs an API key with the `admin` role (or a personal access
  token with the `manage` scope of an admin, or of a manager without restriction);
  the README says so.

## [12.10.6](https://github.com/locize/locize-cli/compare/v12.10.5...v12.10.6) - 2026-10-31

- update xliff to 6.5.3: an empty XLIFF file or one without an `<xliff>`
  element now fails with "The document does not contain an xliff element"
  instead of a `TypeError`.

## [12.10.5](https://github.com/locize/locize-cli/compare/v12.10.4...v12.10.5) - 2026-10-29

- `android`: a non-breaking space written as `&#160;` is kept on import (it
  became a normal space), and a `<string>` without a `name` attribute is
  skipped instead of coming in as the key `undefined` (update
  android-string-resource to 2.4.0, which reads the file with rdotjson 2.1.0).
- `android`: a string-array item with attributes (e.g. `tools:ignore`) that
  holds `\t` or `\uXXXX` no longer comes in with invisible marker characters
  (since 12.10.2), and comments keep `\t` and `\uXXXX` as written again.

## [12.10.4](https://github.com/locize/locize-cli/compare/v12.10.3...v12.10.4) - 2026-10-27

- `laravel`: a double-quoted string with two or more `\"` no longer keeps a
  backslash before the last quote on import (`"Say \"hi\""` gave `Say "hi\"`)
  (update laravelphp to 2.0.7).

## [12.10.3](https://github.com/locize/locize-cli/compare/v12.10.2...v12.10.3) - 2026-10-24

- update xliff to 6.5.2: a namespace or an extra attribute with `&` or `<` no
  longer makes the XLIFF file invalid.
- `fluent`: a line of a multiline value that starts with `[`, `*` or `.` no
  longer cuts off the rest of the value on export (bullet lists, `[note]`
  lines); selector variants stay as they are (update fluent_conv to 3.3.4).
- `laravel`: array entries without a key or with an integer key are kept on
  import, numbered the way PHP does; they were dropped (update laravelphp to
  2.0.6).

## [12.10.2](https://github.com/locize/locize-cli/compare/v12.10.1...v12.10.2) - 2026-10-24

- `android`: **a value that holds a typed Android escape such as `\n` or
  `\u2605` is now written literally and shows as such in the app; store the
  real character (a line break, ★) instead.** Values with a backslash (a
  Windows path, a regex) are escaped and survive a round trip, `\t` and
  `\uXXXX` in `strings.xml` are decoded on import, non-breaking spaces are
  kept, plural items decode their escapes, and a value starting with `@` or
  `?` is escaped (update android-string-resource to 2.3.12).
- `laravel`: backslashes and quotes in keys and values are escaped, so a
  trailing backslash or a `'` in a key no longer breaks the PHP file (update
  laravelphp to 2.0.5).
- `fluent`: string literal placeables (`{"{"}`, `{"   "}`) keep their source
  form, so escaped braces and quotes and leading spaces survive a round trip;
  imported values show them as placeables (update fluent_conv to 3.3.3).

## [12.10.1](https://github.com/locize/locize-cli/compare/v12.10.0...v12.10.1) - 2026-10-24

- update xliff to 6.5.1: a value with a literal `&amp;` now survives an XLIFF
  round trip (it came back as `&`); plain `&` was never affected.

## [12.10.0](https://github.com/locize/locize-cli/compare/v12.9.2...v12.10.0) - 2026-10-24

- `po` / `gettext`: entries that differ only by their `msgctxt` stay apart. The
  key holds `msgid` and `msgctxt` joined by U+0004 (as gettext does in `.mo`
  files), and `download` writes it back as `msgctxt`. Until now they merged
  into one key, which kept one variant and dropped the others.
  `po_i18next` / `gettext_i18next` are unchanged (`_` context, i18next's
  convention).
- `sync` with `po` / `gettext` sends an entry's `msgctxt` as the context of the
  keys it adds, so translators and the AI see it; existing keys keep their
  context, `migrate` sends none.
- Upgrading with `po` / `gettext` files that use `msgctxt`: the first `sync`
  adds those entries as new keys; where a file has no plain entry for that
  text, the old merged key is removed (unless `--skip-delete true`), together
  with its translations. `format` and `migrate` produce the new keys as well.
- update gettext-converter to 1.4.1 (plural entries keep their `msgctxt`).

## [12.9.2](https://github.com/locize/locize-cli/compare/v12.9.1...v12.9.2) - 2026-10-24

- update xliff to 6.5.0 (no change in the CLI's XLIFF output)

## [12.9.1](https://github.com/locize/locize-cli/compare/v12.9.0...v12.9.1) - 2026-10-24

- `locize logout` revokes the token at the app `locize login` got it from.

## [12.9.0](https://github.com/locize/locize-cli/compare/v12.8.10...v12.9.0) - 2026-10-24

- `locize login` signs in through the browser (OAuth with PKCE on a local
  port) and keeps a personal access token, valid for 90 days, in `~/.locize`
  (an expired login is named in the error); every command uses
  it when no api key is given (option, a project's `.locize` or
  `LOCIZE_API_KEY`).
  `locize logout` revokes it and removes it. CI keeps using api keys.
- the "missing required argument `apiKey`" error now mentions `locize login`.

## [12.8.10](https://github.com/locize/locize-cli/compare/v12.8.9...v12.8.10) - 2026-10-22

- `sync` and `migrate`, when they create missing languages, recognize an
  existing language by the API's error type
  `validationError.language.alreadyExists` instead of by the message text.

## [12.8.9](https://github.com/locize/locize-cli/compare/v12.8.8...v12.8.9) - 2026-10-21

- 12.8.8 was published from the 12.8.7 build, only its fluent_conv dependency
  was new: `locize --version` printed 12.8.7, the fluent export still failed
  on empty values, and its binaries were the 12.8.7 ones. 12.8.9 is built from
  the same code and contains everything listed under 12.8.8.

## [12.8.8](https://github.com/locize/locize-cli/compare/v12.8.7...v12.8.8) - 2026-10-21

- fluent: an export no longer fails when a value is empty. Empty values are
  left out of the file, as intended.
- update fluent_conv dependency to 3.3.2 (fluent import and export):
  - a message with attributes but no value no longer fails the import, and
    exports as `key =` with its attributes instead of `key = undefined`
  - `{ login-input.placeholder }` keeps its attribute (was `{ login-input }`)
  - `{ -brand(case: "accusative") }` keeps its arguments (was `{ -brand }`)
  - `minimumFractionDigits: 2` stays a number (was `"2"`)
  - a function call with a literal argument, like `{ NUMBER(42) }`, no longer
    fails the import

## [12.8.7](https://github.com/locize/locize-cli/compare/v12.8.6...v12.8.7) - 2026-10-17

- update android-string-resource dependency: an android export no longer fails
  when a value is `null`

## [12.8.6](https://github.com/locize/locize-cli/compare/v12.8.5...v12.8.6) - 2026-10-01

- a failing command now ends with one red `error: ...` line and exit code 1.
  Before, the error escaped as an unhandled promise rejection and Node printed
  its crash output with a code frame and stack trace.

## [12.8.5](https://github.com/locize/locize-cli/compare/v12.8.4...v12.8.5) - 2026-10-01

- download, sync: `--clean true` deletes again. Since we moved to rimraf 4 in
  11/2024, rimraf no longer expanded the `*` it got, so it looked for a file
  literally named `*` and removed nothing. Stale files stayed in place,
  for example a language or namespace that was removed in locize.
- `--clean` now removes only what the path mask writes. With the default
  `{{language}}/{{namespace}}` that is every folder named after a language
  code. With a flat mask like `{{language}}-{{namespace}}` it is the matching
  files in the current format. If the mask starts with a fixed folder
  (`locales/{{language}}/{{namespace}}`), the clean happens inside that folder.
  Other files (an `index.js` next to your translations) and dot entries such
  as `.git` and `.locize` always stay.
- `--clean true` now refuses to run when `--path` is the working directory (the
  default), contains it, or is the root of a git repository, unless the path
  mask starts with a fixed folder. Under rimraf 3 this combination emptied the
  whole project apart from dotfiles. Point `--path` at your translations folder
  (`--path ./locales`) or start the mask with that folder.
- rimraf is no longer a dependency: the CLI deletes with Node's own
  `fs.rmSync`.

## [12.8.4](https://github.com/locize/locize-cli/compare/v12.8.3...v12.8.4) - 2026-10-01

- migrate: `--replace true` on a namespace with more than 1000 keys in one
  language no longer deletes and re-creates the existing keys beyond the first
  1000. The upload is paged by 1000 keys and the replace went with the first
  page only, so the API removed every key of the later pages and those pages
  added them again as new keys: the end state matched the file, but their
  history, needs-review marks, review proposals and created dates were lost,
  auto-publish versions briefly served only the first page, and auto-translation
  ran again for the re-created reference keys. migrate now reads the current
  keys first, sends all pages without replace and removes only the keys that
  are no longer in the file, the way sync deletes. Namespaces up to 1000 keys
  are unchanged.
- reading the current keys goes through the `/pull` route, a private download
  included from the Growth plan on. On plans without private downloads the read
  is refused and migrate falls back to the previous behaviour with a warning.

## [12.8.3](https://github.com/locize/locize-cli/compare/v12.8.2...v12.8.3) - 2026-09-21

- sync, download: `--unpublished` and `--overridden-only` fetch the current
  translations through the API's `/pull` route, which counts as private
  downloads. Private downloads are included from the Growth plan on; on plans
  without them (Free, Starter, Starter-Plus) the API now refuses these requests
  with a 403 instead of billing them as an overage. The option help texts and
  the README say so.
- a refused request (401, 403, 404) is no longer retried three times with a
  3-10 second pause in between: it came back identical every time and only
  delayed the message. Retries stay for 5xx, 408 and 429.

## [12.8.2](https://github.com/locize/locize-cli/compare/v12.8.1...v12.8.2) - 2026-09-20

- format: rendering the preview of rewritten text files is substantially faster,
  especially for large reindentations and key reorders. Changed lines now print
  as adjacent removed/added pairs, rather than grouped hunks separated by blank
  lines. For a very large reorder, the visual old/new pairing can be approximate
  to keep the command responsive; this affects the preview only, not the written
  file, `--dry` behavior, or the unchanged-file skip.

## [12.8.1](https://github.com/locize/locize-cli/compare/v12.8.0...v12.8.1) - 2026-09-08

- the "wrong cdnType" hint shown when a project is found on the other CDN
  endpoint now names the project's real cdn type and the `--cdn-type` value to
  pass. Before, the hint was derived from the caller's option, which every
  command filled with the default when `--cdn-type` was absent even if
  `--api-endpoint` was set explicitly, so the two types could appear the wrong
  way round. The effective cdn type now follows the endpoint.

## [12.8.0](https://github.com/locize/locize-cli/compare/v12.7.1...v12.8.0) - 2026-09-07

- sync: new `--needs-review <true|false>` option. The target-language values go
  live as usual but marked as needing review, so the editor lists them in the
  review queue until someone confirms them. Target languages only (like
  `--review`), and ignored together with `--review true`, because proposals
  carry no mark. Needs `--reference-language-only false` to send target
  languages at all.
- gettext: the mark round-trips as `#, fuzzy`. Fuzzy entries in `.po` files
  arrive marked as needing review (target languages), and a download with
  `--unpublished true` writes marked values back out as fuzzy; published files
  carry no marks. Needs gettext-converter 1.4.0.

## [12.7.1](https://github.com/locize/locize-cli/compare/v12.7.0...v12.7.1) - 2026-09-05

- sync: folders that are not languages are no longer created as languages. When
  the language folders are discovered from the path (the default
  `{{language}}/{{namespace}}` layout without `--language`/`--languages`), a
  folder now counts as a language only if its name looks like a language tag
  and either its base subtag is a known language code or it holds a file with
  the same name as a known language folder, so custom codes next to the usual
  `en/translation.json` keep working. Running `locize sync` from a repository
  root used to create `.git`, `src` or `node_modules` as languages in the
  project; such folders are now skipped with a warning naming them, and
  `--languages` still forces any folder through.

## [12.7.0](https://github.com/locize/locize-cli/compare/v12.6.0...v12.7.0) - 2026-09-01

- sync: new `--changed-only true` option to sync (and AI-auto-translate) only
  the keys that changed on the current git branch — ideal for translating just
  a pull request's diff instead of the whole project. The local
  reference-language files are diffed against the merge-base with the base
  branch (auto-detected via `origin/HEAD`, `main`, `master`, or set explicitly
  with `--base <ref>`), and key additions, value updates and auto-translation
  are restricted to those keys; deletions are skipped, since a branch's local
  files cannot see keys added remotely or by sibling branches in the meantime.
  Changed keys are scoped per namespace file (the same bare key name in two
  namespaces does not cross-match), and when any plural variant of a key
  changed, all its plural forms are included (target languages often need more
  CLDR plural forms than the source). Requires git; on shallow CI clones make
  sure the base branch is fetched (e.g. `actions/checkout` with
  `fetch-depth: 0`) — the error messages say exactly what is missing.

## [12.6.0](https://github.com/locize/locize-cli/compare/v12.5.4...v12.6.0) - 2026-08-26

- sync: new `--review true` option. Target languages are then sent as review
  proposals instead of being written directly, so translations you produce
  outside Locize (your own LLM, edits in the repository) only go live once
  someone accepts them in the editor. It applies to target languages only,
  never to the reference language, and needs `--reference-language-only false`
  plus the [review workflow](https://www.locize.com/docs/review-workflow)
  enabled for those languages. Maps to the `review=true` parameter the update
  API already offered; `--auto-translate-review` stays what it was, the same
  routing for the automatic translations Locize produces itself.

## [12.5.4](https://github.com/locize/locize-cli/compare/v12.5.3...v12.5.4) - 2026-08-23

- security: bumped `gettext-converter` to 1.3.4, which fixes a prototype
  pollution in its PO parser ([GHSA-3qx4-pp8q-43c4](https://github.com/locize/gettext-converter/security/advisories/GHSA-3qx4-pp8q-43c4)).
  A `.po`/`.pot` file carrying a crafted `msgctxt "__proto__"` polluted
  `Object.prototype` while being converted, so anyone converting or uploading
  untrusted gettext files was affected. The dependency was pinned exactly, so
  this bump is required to pick the fix up.

## [12.5.3](https://github.com/locize/locize-cli/compare/v12.5.2...v12.5.3) - 2026-08-20

- format: `locize format --format xlsx` works again. Local files were read with
  `data.toString()`, which UTF-8 decoded the binary workbook and corrupted it,
  and the colored line diff was then handed the resulting `Buffer` and crashed
  with `value.split is not a function`. xlsx files are now kept as a `Buffer`
  end to end and the line diff is skipped for binary formats, so a reformat
  round-trip preserves the workbook content.
- deps: updated `diff` (9.0.0), `@yao-pkg/pkg`, `eslint`, `rollup` and `vitest`.
  A fresh install now resolves patched `js-yaml`, `undici`, `postcss`,
  `brace-expansion`, `tar` and `flatted` transitives, clearing all open
  Dependabot alerts.
- ci: the test matrix now also covers node 26.

## [12.5.2](https://github.com/locize/locize-cli/compare/v12.5.1...v12.5.2) - 2026-08-20

- download/sync with `--unpublished`: the pagination cursor is now url-encoded
  when requesting the next page. A `+` inside the base64 cursor was decoded as
  a space by the server, which could abort pulling a very large namespace
  mid-pagination with an "Illegal next value" error. The API now also emits
  url-safe cursors, so older CLI versions are covered as well.

## [12.5.1](https://github.com/locize/locize-cli/compare/v12.5.0...v12.5.1) - 2026-07-22

- install: the SheetJS `xlsx` dependency is no longer fetched from cdn.sheetjs.com
  at install time; the same 0.20.3 build (integrity-verified, Apache-2.0 license
  included) is now vendored and compiled into the package. npm 12 blocks remote
  tarball dependencies by default (`allow-remote=none`), which made installing
  locize-cli fail; pnpm needed a similar workaround before
  ([117](https://github.com/locize/locize-cli/issues/117),
  [116](https://github.com/locize/locize-cli/issues/116)).

## [12.5.0](https://github.com/locize/locize-cli/compare/v12.4.0...v12.5.0) - 2026-07-15

- sync: removed keys are now listed by name in real runs too (previously the
  names were only shown with `--dry`), capped at 50 keys per namespace, so a
  sync always shows exactly what it deleted. When keys are removed without
  `--backup-deleted-path`, a one-line tip now points to `-B` to keep a local
  backup of the removed segments ([98](https://github.com/locize/locize-cli/issues/98)).
- remove: accepts multiple keys (`locize remove common title subtitle ...`),
  batched into a single update request per language ([53](https://github.com/locize/locize-cli/issues/53)).
- docs: README notes for pnpm >= 11 (`blockExoticSubdeps` and why `xlsx` is
  pinned to the SheetJS CDN tarball) and for the xcstrings format (file-level
  conversion; i18next plural suffixes / `{{...}}` interpolation are not
  rewritten to String Catalog plural variations / format specifiers).

## [12.4.0](https://github.com/locize/locize-cli/compare/v12.3.1...v12.4.0) - 2026-07-06

- xliff: proper support for inline elements (e.g. Angular's
  `<x id="INTERPOLATION" equiv-text="{{ count }}"/>` placeholders, or
  `<ph>`/`<pc>`/`<g>`/`<bpt>` tags from other TMS exports). On import they are
  flattened into stable placeholder tokens inside the translation value
  (previously such values were silently corrupted into arrays); on export the
  tokens are restored as real XLIFF inline elements, so Angular `.xlf` files
  round-trip cleanly. Requires `xliff` >= 6.4.0 (the encoding is implemented
  in the library and shared with the locize CAT editor).
- xliff: new formats `xliff21`, `xliff22`, `xlf21`, `xlf22` for XLIFF 2.1 and
  2.2 (import of 2.1/2.2 files already worked via `xliff2`; exports now emit
  the matching `version` attribute). XLIFF 2.1 exports carry the
  OASIS-correct `urn:oasis:names:tc:xliff:document:2.0` core namespace.

## [12.3.1](https://github.com/locize/locize-cli/compare/v12.3.0...v12.3.1) - 2026-06-18

- request: retry transient network failures with exponential backoff and jitter
  instead of a fixed 5s delay. This spreads retries so that bursts of
  concurrent CLI runs (e.g. in CI) no longer retry in lockstep and hit the API
  at the same instant.

## [12.3.0](https://github.com/locize/locize-cli/compare/v12.2.0...v12.3.0) - 2026-06-10

- sync: creates missing remote languages on the fly. A project without any
  languages yet is bootstrapped automatically from the local language folders
  (or `--language`/`--languages`), and a language that exists locally but not
  in the project is created too instead of being silently ignored — the server
  decides whether the api-key may (admin keys always; any write-capable key
  while the project still has no content). On rejection sync warns and
  continues; `--dry` never creates languages.
- migrate: also works on a project without any languages yet (previously both
  sync and migrate failed with a misleading "Project not found" error when the
  project's languages file was empty).
- fix: the "wrong cdnType" hint no longer crashes (or fires) when the other
  endpoint answers with a non-JSON response; the empty-project error now reads
  "Project … not found — or it has no languages yet!" and carries an
  `EMPTY_LANGUAGES` / `WRONG_CDN_TYPE` error code for programmatic consumers.

## [12.2.0](https://github.com/locize/locize-cli/compare/v12.1.1...v12.2.0) - 2026-06-01

- sync: introduce `--auto-translate-languages <lng1,lng2>` option to restrict auto-translation to specific target languages

## [12.1.1](https://github.com/locize/locize-cli/compare/v12.1.0...v12.1.1) - 2026-04-21

- sync: fix default for `--auto-translate` option

## [12.1.0](https://github.com/locize/locize-cli/compare/v12.0.10...v12.1.0) - 2026-04-13

- sync: introduce `--auto-translate-review true` option

## [12.0.10](https://github.com/locize/locize-cli/compare/v12.0.9...v12.0.10) - 2026-04-08

- sync: handle optional autotranslate=false
- update dependencies

## [12.0.9](https://github.com/locize/locize-cli/compare/v12.0.8...v12.0.9) - 2026-03-02

- improve --download option for migrate command

## [12.0.8](https://github.com/locize/locize-cli/compare/v12.0.7...v12.0.8) - 2026-03-02

- --download option for migrate command

## [12.0.7](https://github.com/locize/locize-cli/compare/v12.0.6...v12.0.7) - 2026-03-02

- improve migrate command

## [12.0.6](https://github.com/locize/locize-cli/compare/v12.0.5...v12.0.6) - 2026-03-02

- improve error message when detecting wrong cdnType usage

## [12.0.5](https://github.com/locize/locize-cli/compare/v12.0.4...v12.0.5) - 2026-02-23

- improve download of namespaces with strange content-type

## [12.0.4](https://github.com/locize/locize-cli/compare/v12.0.3...v12.0.4) - 2026-01-23

- update dependencies

## [12.0.3](https://github.com/locize/locize-cli/compare/v12.0.2...v12.0.3) - 2026-01-20

- update dependencies
- fix duplicate get jobs log

## [12.0.2](https://github.com/locize/locize-cli/compare/v12.0.1...v12.0.2) - 2026-01-13

- fix binary packaging

## [12.0.1](https://github.com/locize/locize-cli/compare/v12.0.0...v12.0.1) - 2026-01-13

- update dependencies

## [12.0.0](https://github.com/locize/locize-cli/compare/v11.1.0...v12.0.0) - 2026-01-04

- changed default cdnType to "standard" instead of "prod"
- fixed some wrong cli short arguments
- removed deprecated arguments
- converted to ESM source
- update node.js version for binary generation (but use cjs for that because pkg is not yet ready for esm)

## [11.1.0](https://github.com/locize/locize-cli/compare/v11.0.0...v11.1.0) - 2025-12-11

- replace internal csv library to address security advisory #110

## [11.0.0](https://github.com/locize/locize-cli/compare/v10.4.0...v11.0.0) - 2025-12-10

- log/error is shown if cdnType is not defined, because of changing default to 'standard' instead of 'pro'
- internals: use apiEndpoint instead of addPath, getPath, etc...

## [10.4.0](https://github.com/locize/locize-cli/compare/v10.3.2...v10.4.0) - 2025-12-09

- introducing --cdn-type option

## [10.3.2](https://github.com/locize/locize-cli/compare/v10.3.1...v10.3.2) - 2025-09-03

- fix format comparison

## [10.3.1](https://github.com/locize/locize-cli/compare/v10.3.0...v10.3.1) - 2025-08-11

- fix alias for delete-branch command

## [10.3.0](https://github.com/locize/locize-cli/compare/v10.2.1...v10.3.0) - 2025-08-11

- introduce delete-branch command
- sync/download: try to check if version exists also on dry-run

## [10.2.1](https://github.com/locize/locize-cli/compare/v10.2.0...v10.2.1) - 2025-08-07

- download/sync: check if branch name is empty string

## [10.2.0](https://github.com/locize/locize-cli/compare/v10.1.1...v10.2.0) - 2025-07-16

- download/sync introduce `--overridden-only` option for branches or tenants

## [10.1.1](https://github.com/locize/locize-cli/compare/v10.1.0...v10.1.1) - 2025-07-12

- create-branch: nicer feedback, if branch already exists

## [10.1.0](https://github.com/locize/locize-cli/compare/v10.0.3...v10.1.0) - 2025-07-10

- introduce branching features

## [10.0.3](https://github.com/locize/locize-cli/compare/v10.0.2...v10.0.3) - 2025-07-09

- introduce `--ignore-if-version-exists` option for `copy-version`

## [10.0.2](https://github.com/locize/locize-cli/compare/v10.0.1...v10.0.2) - 2025-07-02

- respect opt.namespace when parsing local namespaces

## [10.0.1](https://github.com/locize/locize-cli/compare/v10.0.0...v10.0.1) - 2025-07-02

- respect opt.namespaces when parsing local namespaces

## [10.0.0](https://github.com/locize/locize-cli/compare/v9.1.4...v10.0.0) - 2025-06-30

- replace old/unmaintained yaml dependency

## [9.1.4](https://github.com/locize/locize-cli/compare/v9.1.3...v9.1.4) - 2025-06-30

- download: fix issue with reversed pathMask in combination with no languageFolderPrefix

## [9.1.3](https://github.com/locize/locize-cli/compare/v9.1.2...v9.1.3) - 2025-05-22

- mentioning comma separated ns argument

## [9.1.2](https://github.com/locize/locize-cli/compare/v9.1.1...v9.1.2) - 2025-05-12

- sync: wait a bit longer to download from remote if auto-translate option is passed

## [9.1.1](https://github.com/locize/locize-cli/compare/v9.1.0...v9.1.1) - 2025-05-08

- xlsx: fix for longer namespace names

## [9.1.0](https://github.com/locize/locize-cli/compare/v9.0.2...v9.1.0) - 2025-05-07

- introduce `remove-version` command

## [9.0.2](https://github.com/locize/locize-cli/compare/v9.0.1...v9.0.2) - 2025-04-25

- Hint: `Using the "--auto-translate true" option together with the "--reference-language-only false" option might result in inconsistent target language translations (automatic translation vs. what is sent direcly to locize).`

## [9.0.1](https://github.com/locize/locize-cli/compare/v9.0.0...v9.0.1) - 2025-04-04

- optimize xcstrings format [106](https://github.com/locize/locize-cli/issues/106)

## [9.0.0](https://github.com/locize/locize-cli/compare/v8.7.1...v9.0.0) - 2025-04-03

- the format `yaml-rails-ns`/`yml-rails-ns` is the old `yaml-rails`/`yml-rails`
- `yaml-rails`/`yml-rails` does not scope the yaml content with the namespace anymore => use `yaml-rails-ns`/`yml-rails-ns` instead

## [8.7.1](https://github.com/locize/locize-cli/compare/v8.7.0...v8.7.1) - 2025-04-02

- make generated files POSIX compliant, addresses [107](https://github.com/locize/locize-cli/issues/107)

## [8.7.0](https://github.com/locize/locize-cli/compare/v8.6.2...v8.7.0) - 2025-03-20

- intruduce xcstrings format [106](https://github.com/locize/locize-cli/issues/106)

## [8.6.2](https://github.com/locize/locize-cli/compare/v8.6.1...v8.6.2) - 2025-03-18

- fix migrate command to handle paged update

## [8.6.1](https://github.com/locize/locize-cli/compare/v8.6.0...v8.6.1) - 2025-03-11

- fix .yml yaml format variats to address [104](https://github.com/locize/locize-cli/issues/104)

## [8.6.0](https://github.com/locize/locize-cli/compare/v8.5.1...v8.6.0) - 2025-03-10

- introduce .yml yaml format variats to address [104](https://github.com/locize/locize-cli/issues/104)

## [8.5.1](https://github.com/locize/locize-cli/compare/v8.5.0...v8.5.1) - 2025-02-19

- downgrade binary generation to node v20 to try to address [103](https://github.com/locize/locize-cli/issues/103)

## [8.5.0](https://github.com/locize/locize-cli/compare/v8.4.0...v8.5.0) - 2025-02-18

- feat: add --tenants option for publish version command [102](https://github.com/locize/locize-cli/issues/102)

## [8.4.0](https://github.com/locize/locize-cli/compare/v8.3.1...v8.4.0) - 2024-12-23

- feat: add --auto-translate option for sync command [101](https://github.com/locize/locize-cli/pull/101)

## [8.3.1](https://github.com/locize/locize-cli/compare/v8.3.0...v8.3.1) - 2024-12-23

- special check for CVS (does not cleanup local language folders)

## [8.3.0](https://github.com/locize/locize-cli/compare/v8.2.0...v8.3.0) - 2024-11-25

- update some deprecated dependencies (#100)

## [8.2.0](https://github.com/locize/locize-cli/compare/v8.1.1...v8.2.0) - 2024-11-12

- introduce `--backup-deleted-path` argument (#98)

## [8.1.1](https://github.com/locize/locize-cli/compare/v8.1.0...v8.1.1) - 2024-10-29

- improve some error logs

## [8.1.0](https://github.com/locize/locize-cli/compare/v8.0.2...v8.1.0) - 2024-09-19

- introduce `--languages lng1,lng2` argument (#96)

## [8.0.2](https://github.com/locize/locize-cli/compare/v8.0.1...v8.0.2) - 2024-08-14

- update some dependencies to address #95 and #94

## [8.0.1](https://github.com/locize/locize-cli/compare/v8.0.0...v8.0.1) - 2023-04-10

- update some dependencies to address security vulnerabilities in xlsx

## [8.0.0](https://github.com/locize/locize-cli/compare/v7.15.2...v8.0.0) - 2023-01-18

- align json format with publish format on project: To keep the same behaviour like before with default format or `json` format, now use `--format nested`. The `--format json` (the default) will now try to "guess" if a flat or a nested format should be used.

## [7.15.2](https://github.com/locize/locize-cli/compare/v7.15.1...v7.15.2) - 2023-01-06

- optimize --skip-empty false handling for download command

## [7.15.1](https://github.com/locize/locize-cli/compare/v7.15.0...v7.15.1) - 2023-12-19

- refactor retriable requests handling

## [7.15.0](https://github.com/locize/locize-cli/compare/v7.14.15...v7.15.0) - 2023-12-18

- locize sync: show publish mode advice if necessary

## [7.14.15](https://github.com/locize/locize-cli/compare/v7.14.14...v7.14.15) - 2023-12-18

- fix sync for private published translations

## [7.14.14](https://github.com/locize/locize-cli/compare/v7.14.13...v7.14.14) - 2023-11-28

- update gettext and xlsx dependencies

## [7.14.13](https://github.com/locize/locize-cli/compare/v7.14.12...v7.14.13) - 2023-11-20

- downgrade https-proxy-agent dependency

## [7.14.12](https://github.com/locize/locize-cli/compare/v7.14.11...v7.14.12) - 2023-11-15

- update some deps and optimize unflatten

## [7.14.11](https://github.com/locize/locize-cli/compare/v7.14.10...v7.14.11) - 2023-10-13

- fix laravel sync

## [7.14.10](https://github.com/locize/locize-cli/compare/v7.14.9...v7.14.10) - 2023-10-08

- fix opening of files provided with --config-path [#88](https://github.com/locize/locize-cli/pull/88)

## [7.14.9](https://github.com/locize/locize-cli/compare/v7.14.8...v7.14.9) - 2023-10-06

- update some deps and add additional logs for json parse error

## [7.14.8](https://github.com/locize/locize-cli/compare/v7.14.7...v7.14.8) - 2023-08-01

- sync: log path if passing custom path argument

## [7.14.7](https://github.com/locize/locize-cli/compare/v7.14.6...v7.14.7) - 2023-07-28

- retry on ETIMEDOUT

## [7.14.6](https://github.com/locize/locize-cli/compare/v7.14.5...v7.14.6) - 2023-05-24

- update xlsx dependency

## [7.14.5](https://github.com/locize/locize-cli/compare/v7.14.4...v7.14.5) - 2023-05-24

- update tmexchange dependency

## [7.14.4](https://github.com/locize/locize-cli/compare/v7.14.3...v7.14.4) - 2023-05-09

- sync: introduce --auto-create-path option

## [7.14.3](https://github.com/locize/locize-cli/compare/v7.14.2...v7.14.3) - 2023-05-09

- optimize unflatten algorithm

## [7.14.2](https://github.com/locize/locize-cli/compare/v7.14.1...v7.14.2) - 2023-05-09

- optimize unflatten algorithm

## [7.14.1](https://github.com/locize/locize-cli/compare/v7.14.0...v7.14.1) - 2023-03-28

- update fluent_conv to fix [#84](https://github.com/locize/locize-cli/pull/84)

## [7.14.0](https://github.com/locize/locize-cli/compare/v7.13.2...v7.14.0) - 2023-03-11

- support for .env file [#83](https://github.com/locize/locize-cli/pull/83)

## [7.13.2](https://github.com/locize/locize-cli/compare/v7.13.1...v7.13.2) - 2023-01-24

- update dependencies to fix reported vulnerabilities [#81](https://github.com/locize/locize-cli/issues/81)

## [7.13.1](https://github.com/locize/locize-cli/compare/v7.13.0...v7.13.1) - 2022-12-08

- optimize migrate command

## [7.13.0](https://github.com/locize/locize-cli/compare/v7.12.12...v7.13.0) - 2022-12-08

- migrate command will use missing route if replace param is false or not passed and will also automaticaly create languages (make sure to use an api key with admin permissions)

## [7.12.12](https://github.com/locize/locize-cli/compare/v7.12.11...v7.12.12) - 2022-11-24

- update android-string-resource dependency to fix wrong plural unescaping

## [7.12.11](https://github.com/locize/locize-cli/compare/v7.12.10...v7.12.11) - 2022-11-24

- update android-string-resource dependency to fix [#80](https://github.com/locize/locize-cli/issues/80)

## [7.12.10](https://github.com/locize/locize-cli/compare/v7.12.9...v7.12.10) - 2022-11-23

- update android-string-resource dependency to fix [#80](https://github.com/locize/locize-cli/issues/80)

## [7.12.9](https://github.com/locize/locize-cli/compare/v7.12.8...v7.12.9) - 2022-11-23

- update android-string-resource dependency to fix [#79](https://github.com/locize/locize-cli/issues/79)

## [7.12.8](https://github.com/locize/locize-cli/compare/v7.12.7...v7.12.8) - 2022-11-14

- try to fix a random error while syncing

## [7.12.7](https://github.com/locize/locize-cli/compare/v7.12.6...v7.12.7) - 2022-09-09

- fix for #75

## [7.12.6](https://github.com/locize/locize-cli/compare/v7.12.5...v7.12.6) - 2022-08-26

- internal optimization of unpublished download workflow

## [7.12.5](https://github.com/locize/locize-cli/compare/v7.12.4...v7.12.5) - 2022-08-25

- update dependencies

## [7.12.4](https://github.com/locize/locize-cli/compare/v7.12.3...v7.12.4) - 2022-07-20

- optimize update handling
- update dependencies

## [7.12.3](https://github.com/locize/locize-cli/compare/v7.12.2...v7.12.3) - 2022-07-20

- update dependencies

## [7.12.2](https://github.com/locize/locize-cli/compare/v7.12.1...v7.12.2) - 2022-07-12

- limit parallel downloads

## [7.12.1](https://github.com/locize/locize-cli/compare/v7.12.0...v7.12.1) - 2022-07-12

- limit parallel downloads

## [7.12.0](https://github.com/locize/locize-cli/compare/v7.11.0...v7.12.0) - 2022-06-16

- sync and download: introduce --unpublished flag

## [7.11.0](https://github.com/locize/locize-cli/compare/v7.10.1...v7.11.0) - 2022-06-13

- alpine build
- update dependencies

## [7.10.1](https://github.com/locize/locize-cli/compare/v7.10.0...v7.10.1) - 2022-04-07

- cache dns lookups

## [7.10.0](https://github.com/locize/locize-cli/compare/v7.9.1...v7.10.0) - 2022-03-15

- gettext_i18next: try to detect v4 format

## [7.9.1](https://github.com/locize/locize-cli/compare/v7.9.0...v7.9.1) - 2022-03-02

- xliff: fix combined plural keys


## [7.9.0](https://github.com/locize/locize-cli/compare/v7.8.2...v7.9.0) - 2022-03-01

- xliff: detect i18n format and merge pluralforms if necessary


## [7.8.2](https://github.com/locize/locize-cli/compare/v7.8.1...v7.8.2) - 2022-02-28

- update dependencies


## [7.8.1](https://github.com/locize/locize-cli/compare/v7.8.0...v7.8.1) - 2022-02-10

- sync: optimize handling if pathmask does not include namespace


## [7.8.0](https://github.com/locize/locize-cli/compare/v7.7.2...v7.8.0) - 2022-01-13

- sync: introduce --delete-remote-namespace option


## [7.7.2](https://github.com/locize/locize-cli/compare/v7.7.1...v7.7.2) - 2021-12-10

- update dependencies


## [7.7.1](https://github.com/locize/locize-cli/compare/v7.7.0...v7.7.1) - 2021-12-10

- new binary build (x64)


## [7.7.0](https://github.com/locize/locize-cli/compare/v7.6.17...v7.7.0) - 2021-12-08

- sync: optimize api requests on bigger projects
- retry on very short dns resolution errors


## [7.6.17](https://github.com/locize/locize-cli/compare/v7.6.16...v7.6.17) - 2021-09-21

- check skipEmpty flag when downloading translations


## [7.6.16](https://github.com/locize/locize-cli/compare/v7.6.15...v7.6.16) - 2021-09-20

- by default set also languageFolderPrefix to empty string when using programmatically


## [7.6.15](https://github.com/locize/locize-cli/compare/v7.6.14...v7.6.15) - 2021-07-23

- update some dependencies


## [7.6.14](https://github.com/locize/locize-cli/compare/v7.6.13...v7.6.14) - 2021-03-13

- update all dependencies


## [7.6.13](https://github.com/locize/locize-cli/compare/v7.6.12...v7.6.13) - 2021-02-08

- try to download non-cached version of namespaces


## [7.6.12](https://github.com/locize/locize-cli/compare/v7.6.11...v7.6.12) - 2021-02-08

- introduce optional HTTPS_PROXY environment variable


## [7.6.11](https://github.com/locize/locize-cli/compare/v7.6.10...v7.6.11) - 2021-02-08

- --get-path param for sync command


## [7.6.10](https://github.com/locize/locize-cli/compare/v7.6.9...v7.6.10) - 2021-02-05

- update fluent dependency


## [7.6.9](https://github.com/locize/locize-cli/compare/v7.6.8...v7.6.9) - 2021-01-19

- update yaml dependency and fix the handling of empty ns


## [7.6.8](https://github.com/locize/locize-cli/compare/v7.6.7...v7.6.8) - 2020-12-11

- fix edge-case in unflatten function


## [7.6.7](https://github.com/locize/locize-cli/compare/v7.6.6...v7.6.7) - 2020-09-29

- update dependencies


## [7.6.6](https://github.com/locize/locize-cli/compare/v7.6.5...v7.6.6) - 2020-08-26

- update dependencies


## [7.6.5](https://github.com/locize/locize-cli/compare/v7.6.4...v7.6.5) - 2020-07-02

- update dependencies


## [7.6.4](https://github.com/locize/locize-cli/compare/v7.6.3...v7.6.4) - 2020-06-24

- download also the referene language at the end


## [7.6.3](https://github.com/locize/locize-cli/compare/v7.6.2...v7.6.3) - 2020-06-20

- add project-id in error message for "Project not found"


## [7.6.2](https://github.com/locize/locize-cli/compare/v7.6.1...v7.6.2) - 2020-06-18

- streamline --skip-delete behaviour (optimization)


## [7.6.1](https://github.com/locize/locize-cli/compare/v7.6.0...v7.6.1) - 2020-06-18

- streamline --skip-delete behaviour
- fix getting header value for last-modified


## [7.6.0](https://github.com/locize/locize-cli/compare/v7.5.2...v7.6.0) - 2020-06-09

- handle edge case for no namespace in path-mask


## [7.5.2](https://github.com/locize/locize-cli/compare/v7.5.1...v7.5.2) - 2020-06-09

- update dependencies


## [7.5.1](https://github.com/locize/locize-cli/compare/v7.5.0...v7.5.1) - 2020-06-05

- update android-string-resource dependency


## [7.5.0](https://github.com/locize/locize-cli/compare/v7.4.2...v7.5.0) - 2020-06-03

- locize save-missing command


## [7.4.2](https://github.com/locize/locize-cli/compare/v7.4.1...v7.4.2) - 2020-06-03

- update android-string-resource dependency


## [7.4.1](https://github.com/locize/locize-cli/compare/v7.4.0...v7.4.1) - 2020-06-03

- update android-string-resource dependency


## [7.4.0](https://github.com/locize/locize-cli/compare/v7.3.0...v7.4.0) - 2020-05-27

- sync: add --clean-local-files option


## [7.3.0](https://github.com/locize/locize-cli/compare/v7.2.2...v7.3.0) - 2020-05-25

- new format: yaml-nested


## [7.2.2](https://github.com/locize/locize-cli/compare/v7.2.1...v7.2.2) - 2020-05-09

- fix sync for special path-masks, when having parallel files


## [7.2.1](https://github.com/locize/locize-cli/compare/v7.2.0...v7.2.1) - 2020-05-08

- fix sync for special path-masks, when having parallel empty folders


## [7.2.0](https://github.com/locize/locize-cli/compare/v7.1.8...v7.2.0) - 2020-05-07

- using locize sync with language argument, should handle it as refLng


## [7.1.8](https://github.com/locize/locize-cli/compare/v7.1.7...v7.1.8) - 2020-05-06

- fix sync for special path-masks


## [7.1.7](https://github.com/locize/locize-cli/compare/v7.1.6...v7.1.7) - 2020-05-06

- update dependencies


## [7.1.6](https://github.com/locize/locize-cli/compare/v7.1.5...v7.1.6) - 2020-05-06

- ensure folder structure is always created


## [7.1.5](https://github.com/locize/locize-cli/compare/v7.1.4...v7.1.5) - 2020-04-30

- update dependencies
- fix format command


## [7.1.4](https://github.com/locize/locize-cli/compare/v7.1.3...v7.1.4) - 2020-04-30

- update dependencies
- optimized handling for android


## [7.1.3](https://github.com/locize/locize-cli/compare/v7.1.2...v7.1.3) - 2020-04-29

- update dependencies
- optimized handling for android


## [7.1.2](https://github.com/locize/locize-cli/compare/v7.1.1...v7.1.2) - 2020-04-10

- add User-Agent header


## [7.1.1](https://github.com/locize/locize-cli/compare/v7.1.0...v7.1.1) - 2020-04-10

- add X-User-Agent header


## [7.1.0](https://github.com/locize/locize-cli/compare/v7.0.4...v7.1.0) - 2020-04-10

- update dependencies
- added user-agent header


## [7.0.4](https://github.com/locize/locize-cli/compare/v7.0.3...v7.0.4) - 2020-04-10

- update dependencies


## [7.0.3](https://github.com/locize/locize-cli/compare/v7.0.2...v7.0.3) - 2020-02-05

- update android-string-resource dependency


## [7.0.2](https://github.com/locize/locize-cli/compare/v7.0.1...v7.0.2) - 2020-02-05

- update dependencies


## [7.0.1](https://github.com/locize/locize-cli/compare/v7.0.0...v7.0.1) - 2020-01-16

- alert if project not found


## [7.0.0](https://github.com/locize/locize-cli/compare/v6.0.8...v7.0.0) - 2020-01-06

- change default api endpoint to new api.locize.app domain


## [6.0.8](https://github.com/locize/locize-cli/compare/v6.0.7...v6.0.8) - 2019-11-07

- fix for edge case for msgctxt used with non i18next


## [6.0.7](https://github.com/locize/locize-cli/compare/v6.0.6...v6.0.7) - 2019-09-27

- try to also "import" context information


## [6.0.6](https://github.com/locize/locize-cli/compare/v6.0.5...v6.0.6) - 2019-09-26

- fallback for xliff files


## [6.0.5](https://github.com/locize/locize-cli/compare/v6.0.4...v6.0.5) - 2019-09-09

- fix file ending for strings resources


## [6.0.4](https://github.com/locize/locize-cli/compare/v6.0.3...v6.0.4) - 2019-09-09

- fix file ending for strings resources


## [6.0.3](https://github.com/locize/locize-cli/compare/v6.0.2...v6.0.3) - 2019-08-26

- locize sync: ability to handle multiple subfolders in path-mask


## [6.0.2](https://github.com/locize/locize-cli/compare/v6.0.1...v6.0.2) - 2019-08-24

- offer binaries for linux, macos and windows


## [6.0.1](https://github.com/locize/locize-cli/compare/v6.0.0...v6.0.1) - 2019-08-24

- locize sync/download: use path.sep instead of / (for windows users)


## 6.0.0

- locize sync/download: introduced --path-mask={{language}}/{{namespace}}


## 5.1.0

- locize rm: omitting the language argument will remove the key from all languages


## 5.0.0

- [BREAKING] gettext format: handle it closer to basic gettext format keeping msgid, msgid_plural when converting po -> json (locize UI) -> po
- for i18next use format po_i18next or gettext_i18next (gettext, po will be focused on non i18next cases)

## 4.8.3

- gettext format: don't assume i18next -> handle just plurals for non gettext_i18next format

## 4.8.2

- locize get: ability to get multiple keys

## 4.8.1

- gettext format: check if it's i18next format

## 4.8.0

- introduce (Java-)properties format

## 4.7.9

- update dependencies

## 4.7.8

- optimize convert to yaml-rails (check if should unflatten first)

## 4.7.7

- update dependencies

## 4.7.6

- sync and migrate: ignore "Unnecessary Request" advice

## 4.7.5

- xliff: file extenstion xlf

## 4.7.4

- xliff: added a first fallback for angular format

## 4.7.3

- locize sync: optimize csv multiline handling

## 4.7.1

- locize sync: fix --skip-delete parameter #24

## 4.7.0

- locize sync: introduce --skip-delete parameter #24

## 4.6.3

- optimize log message for remove key
- make sure download path exists

## 4.6.1

- filter namespaces based on options when reference-language-only is false (#21 #22) thanks to [Joe Holdcroft](https://github.com/joeholdcroft)

## 4.6.0

- introduce format command

## 4.5.5

- update dependencies

## 4.5.4

- locize sync: make it a bit safer #19

## 4.5.3

- locize sync: fix edge case comparison when local key and remote key are empty

## 4.5.2

- locize sync: fix callback in case of error

## 4.5.1

- added support for nested laravel format

## 4.5.0

- introduce language and namespace argument for sync command

## 4.4.2

- update dependencies

## 4.4.1

- update dependencies

## 4.4.0

- introduce laravel format

## 4.3.4

- fix strange error handling #16

## 4.3.3

- retry post call once on gateway timeout

## 4.3.2

- fix sync command when project/version is empty

## 4.3.1

- add possibility to download multiple namespaces in all languages

## 4.3.0

- add possibility to download only a dedicated namespace in all languages

## 4.2.3

- throttle the update requests in the sync command

## 4.2.1

- paged update for sync command

## 4.2.0

- introduce "reference-language-only" argument for sync command
- introduce "compare-modification-time" argument for sync command

## 4.1.0

- looking for the config file in the current directory first

## 4.0.1

- handle edge case for fluent format
- update deps

## 4.0.0

- refactoring of sync and download command
- introduce tmx format
- po files now get correct date values

## 3.15.0

- introduce --language-folder-prefix parameter for sync command

## 3.14.2

- catch edge case when file has no content

## 3.14.1

- ignore comments for fluent format
- update deps

## 3.14.0

- support fluent format

## 3.13.4

- fix gettext format

## 3.13.3

- fix yaml-rails format

## 3.13.2

- fix yaml-rails format nesting

## 3.13.1

- fix yaml-rails format

## 3.13.0

- support yaml-rails format

## 3.12.1

- do not delete hidden folders

## 3.12.0

- introduce delete-namespace

## 3.11.0

- introduce --update-values flag for sync command

## 3.10.0

- support for private published files

## 3.9.6

- support for HTML strings for Android #4

## 3.9.5

- fix a bug when adding and removing keys with the same sync call (keys are not added anymore to all languages)

## 3.9.4

- fix -c argument
- possibility to define env vars

## 3.9.3

- fix exit code on error in bin too

## 3.9.2

- fix exit code on error

## 3.9.1

- fix return of job object

## 3.9.0

- wait for async action for copy & publish version completes

## 3.8.0

- copy version
- publish version

## 3.7.3

- update dependencies

## 3.7.2

- update dependencies

## 3.7.1

- make sure we get a non-cached version of available languages request

## 3.7.0

- introduce sync command

## 3.6.0

- download resources as strings format

## 3.5.0

- download resources as gettext po format

## 3.4.3

- add defaults for download (when calling programmatically)

## 3.4.2

- update android-string-resource dependency

## 3.4.1

- ensure data is flatted for add

## 3.4.0

- add possibility to skip-empty namespaces

## 3.3.1

- sort keys for flat json export

## 3.3.0

- add additional csv format option for download

## 3.2.3

- update android-string-resource dependency

## 3.2.2

- update xliff dependency

## 3.2.1

- optimize error message handling

## 3.2.0

- migrate has a new option --replace

## 3.1.0

- download resources in different formats (json, flat, xliff2, xliff12, android)

## 3.0.1

- fixes path cleaning for non linux systems

## 3.0.0

- download now does not provide projectId and version (if called with version param) - so downloaded structure is more useful to i18next
- download now appends fileextension .json to the json files

## 1+2.x.x

- initial versions
