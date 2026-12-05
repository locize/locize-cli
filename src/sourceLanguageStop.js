/**
 * The error that stops a run, before anything is written, whose local files
 * hold none of the project's source language while a language of them is
 * missing in the project (files in en-US, project in en): the run would add
 * that language next to the source and send no source texts. Used by sync
 * and migrate, each with the way out for source files without a language
 * code that it offers.
 *
 * found: the languages of the local files; missing: those of them the
 * project lacks; source: the project's source language; command: 'sync' or
 * 'migrate'; run: the noun for one run ('sync', 'migration'); renameWhat:
 * what to rename ('folder or file', 'folder');
 * withoutCode: the line for source files without a language code.
 */
export default ({ found, missing, source, command, run, renameWhat, withoutCode }) => {
  const list = (lngs) => lngs.map((l) => `"${l}"`).join(', ')
  const them = list(missing)
  const one = missing.length === 1
  return new Error([
    `Stopped before any change: the local files are in ${list(found)}, ${found.length === 1 ? 'not' : 'none of them'} in this project's source language "${source}", and ${them} ${one ? 'is' : 'are'} not in the project.`,
    `A ${run} would try to add ${them} to the project next to "${source}" and find no local file in "${source}" to send. Either:`,
    `- rename the ${renameWhat} of your source files to "${source}",`,
    withoutCode,
    `- or, if ${them} should be ${one ? 'a language' : 'languages'} of ${one ? 'its' : 'their'} own, add ${one ? 'it' : 'them'} in the project settings first,`,
    `then ${command} again.`
  ].join('\n'))
}
