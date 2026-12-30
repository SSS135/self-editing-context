// Deletes the copies of conversations this mod made: working copies after their edit, originals when Claude Code would delete the transcript too.
import type { EngineInterface } from 'claude-code'

export const FOLDER = 'self-editing-context'
const DAY_MS = 24 * 60 * 60_000
/** Claude Code's own default for `cleanupPeriodDays`. */
const DEFAULT_DAYS = 30
/** A working copy's folder ends with the time its edit started. */
const WORKING = /(?:^|-)(\d{13})$/

/** Removes a folder with all that is in it. A link is removed itself; what it leads to stays. */
export async function removeFolder($: EngineInterface, path: string): Promise<void> {
  for (const entry of await $.fs.list(path)) {
    if (entry.kind === 'dir') await removeFolder($, `${path}/${entry.name}`)
    else await $.fs.remove(`${path}/${entry.name}`)
  }
  await $.fs.remove(path)
}

/** How long Claude Code keeps transcripts; undefined where the settings do not say it clearly, and then nothing is deleted. */
async function keepMs($: EngineInterface): Promise<number | undefined> {
  const days: unknown = (await $.settings.read({ key: 'cleanupPeriodDays' })) ?? DEFAULT_DAYS
  return typeof days === 'number' && days >= 1 ? days * DAY_MS : undefined
}

async function changedAt($: EngineInterface, path: string): Promise<number | undefined> {
  return (await $.fs.exists(path)) ? (await $.fs.stat(path)).mtimeMs : undefined
}

/** Folders of the sessions in `project` whose transcript is past Claude Code's period, or gone for a day. A resumed session has a fresh transcript and keeps its originals. */
async function sweepOriginals($: EngineInterface, project: string, own: string, now: number, keep: number): Promise<void> {
  for (const { name, kind } of await $.fs.list(project)) {
    const folder = `${project}/${name}/${FOLDER}`
    if (kind !== 'dir' || name === own) continue
    try {
      if (!(await $.fs.exists(folder)) || (await $.fs.stat(folder)).isLink) continue
      const used = await changedAt($, `${project}/${name}.jsonl`)
      const logged = used ?? (await changedAt($, `${folder}/log.jsonl`))
      if (logged !== undefined && now - logged > (used === undefined ? DAY_MS : keep)) await removeFolder($, folder)
    } catch {
      // Another session may be at the same folder; the next start tries again.
    }
  }
}

/** Working copies whose session ended in the middle of an edit, and what sessions without a transcript left. */
async function sweepTemp($: EngineInterface, temp: string, own: string, now: number, keep: number): Promise<void> {
  if (!(await $.fs.exists(temp))) return
  for (const { name, kind } of await $.fs.list(temp)) {
    if (kind !== 'dir' || name === own) continue
    try {
      const started = WORKING.exec(name)?.[1]
      const logged = started ? undefined : await changedAt($, `${temp}/${name}/${FOLDER}/log.jsonl`)
      if (started ? now - Number(started) > DAY_MS : logged !== undefined && now - logged > keep) await removeFolder($, `${temp}/${name}`)
    } catch {
      // On a shared temp folder it may be another user's.
    }
  }
}

/** `transcript`: the path of this session's, if it has one; its folder holds the project's other sessions. */
export async function sweep($: EngineInterface, transcript: string | undefined, temp: string, session: string): Promise<void> {
  const keep = await keepMs($)
  if (keep === undefined) return
  const now = await $.clock.now()
  if (transcript) await sweepOriginals($, transcript.replace(/\/[^/]*$/, ''), session, now, keep).catch(() => undefined)
  await sweepTemp($, temp, session, now, keep)
}
