// self-editing-context: when Claude or the person asks for it, a fork of the conversation edits the transcript
// as a file, and the checked file becomes the conversation. Also in the middle of a turn.
//
// How it hangs together (docs/design.md has the reasons):
//   turn.step            reads each conversation's size, tells Claude, and warns it before the context is full
//   prompt.submit        repeats the warning with each message of the person's until an edit: the work before it may be finished
//   tool.call trim_context  Claude asks: the auto-compact threshold goes down until the engine has come
//   session.compact      the engine's compaction arrives here and is answered with the edited rows
//   tool.call wait_for_edit  a hidden tool of this mod: one slice of waiting for the fork
//   classic.SubagentStop checks the file and sends problems back to the same fork
//   agent.report         ends the wait and keeps the fork's report out of the conversation
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderElement, SessionMessage } from 'claude-code'
import type { Progress } from '../types'
import { EDITORS, NO_EDITORS, canEditFiles, sessionLacks } from '../src/ability'
import { FOLDER, removeFolder, sweep } from '../src/cleanup'
import { TOOL, isNearlyFull, lineDue, messageText, notEditedText, sizeText, warningText } from '../src/reminder'
import { NOTE_PREFIX, QUESTIONS, build, check, fixPrompt, forkPrompt, pictures, render, serialize, size, type ApiMessage, type Checked, type Doc } from '../src/transcript'

const PLUGIN = FOLDER
const WAIT_TOOL = 'mcp__self-editing-context__wait_for_edit'
/** A new size counts from the second request after an edit: Claude Code sends its tool and skill lists again with that one. */
const REQUESTS_TO_SETTLE = 2
const COMMAND = 'edit-context'
/** What the command writes after `/compact`: it marks the compaction this mod answers with an edit. */
const MARK = 'by editing (self-editing-context)'
/** Claude Code compacts by itself this far below the window; used where it does not state its threshold. */
const RESERVED = 33_000
/** From this share of the window on, Claude Code's own compaction runs even while another conversation's edit has lowered the threshold. */
const OWN_FROM = 0.95
/** An edit made because the context was full must leave less than this share of the window, else Claude Code summarizes after all. */
const FULL_AFTER_EDIT = 0.75
/** Tokens no edit removes: system prompt, tools, and the lists Claude Code sends again (`RESENT`). Where Claude Code does not state the size of the messages, a subagent's first request stands in, else `FIXED`: with that the estimate fits 89 logged edits at the median and is 10% to 24% off at the edges. */
const FIXED = 40_000
const RESENT = 10_000
/** What brings the engine to compact at once. Where one of its experiments sets the window it ignores the percent, so the window goes down too. */
const LOWERED = { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '1', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '100000' }
/** Where a message of the person's own comes from: the terminal, Remote Control, `claude -p`. */
const PERSON = new Set(['composer', 'bridge', 'sdk'])
const MAX_WAIT_MS = 20 * 60_000
const POLL_MS = 250
const NOTICE_MS = 3000
const SWEEP_AFTER_MS = 5000
const CANCELLED = 'cancelled'
/** Claude Code starts no agent for a mod between the person's Esc and their next message; one that was already waiting at the Esc does not count. */
const BLOCKED = /nobody has sent input since/
const FILE_TOOLS = new Set(['Read', 'Edit', 'Write', 'Grep', 'Glob', 'Bash', 'PowerShell', 'SubagentHandback'])

const progress = atom({ plugin: 'self-editing-context', key: 'edits' } as const, { attempts: {}, of: 10 } as Progress)

/** One conversation: the main one (`main`) or a subagent's id. `first`: the size at the first request seen, for a subagent its start. `base`: the size after the last edit or at the last line about the size. `isDue`: each message of the person's brings the warning, until an edit. `isBlocked`: Claude Code refused to start the fork, so the person's next message starts the edit again. `notice`: a line for the person that is not shown yet. */
type Loop = { tokens: number; window: number; first?: number; base: number; settling: number; isDue: boolean; isAsked: boolean; isBlocked?: boolean; notice?: string; steps: number }
type Job = {
  loop: string
  doc: Doc
  path: string
  original: string
  forkId?: string
  attempt: number
  checked?: Checked
  isDone: boolean
  isCancelled: boolean
  failure?: string
  usage?: unknown
  /** Size of the fork's first request: the whole conversation, with the newest tool results, plus the short prompt. */
  tokens?: number
  said?: string
}
type State = {
  loops: Map<string, Loop>
  saved: Saved
  session: string
  /** The user's own threshold, while an edit has lowered it. */
  threshold?: Threshold
  /** Why no context can be edited in this session; looked up once. */
  lacks?: { why: string | undefined }
  /** Which of `EDITORS` each subagent has; a fork gets the same. */
  tools: Map<string, Set<string>>
}
type Threshold = Record<keyof typeof LOWERED, string | undefined>
/** `left`: about how many tokens the edited context will have. */
type Outcome = { rows?: SessionMessage[]; left?: number; why: string; isError: boolean }
type Dollar = EngineInterface

const slash = (p: string): string => p.replace(/\\/g, '/')
const samePath = (a: unknown, b: string): boolean => typeof a === 'string' && slash(a).toLowerCase() === slash(b).toLowerCase()
const isUnder = (a: unknown, dir: string): boolean => typeof a === 'string' && !a.includes('..') && slash(a).toLowerCase().startsWith(`${slash(dir).toLowerCase()}/`)
const thousands = (n: number): string => `${Math.round(n / 1000)}k`

async function archiveRoot($: Dollar): Promise<string> {
  const { transcriptPath } = await $.session.info()
  const base = transcriptPath ? slash(transcriptPath).replace(/\.jsonl$/, '') : `${await tempRoot($)}/${await $.session.id()}`
  return `${base}/${FOLDER}`
}

async function tempRoot($: Dollar): Promise<string> {
  const dir = (await $.env.get('TEMP')) ?? (await $.env.get('TMPDIR')) ?? '/tmp'
  return `${slash(dir).replace(/\/$/, '')}/${FOLDER}`
}

async function record($: Dollar, what: string, data: Record<string, unknown>): Promise<void> {
  const path = `${await archiveRoot($)}/log.jsonl`
  const before = await $.fs.read(path).catch(() => '')
  await $.fs.write(path, `${before}${JSON.stringify({ time: new Date(await $.clock.now()).toISOString(), what, ...data })}\n`).catch(() => undefined)
}

type Saved = Record<string, { base: number; isDue?: boolean; tokens?: number }>

/** The counters, kept beside the archive so a resumed session goes on counting where it was. */
async function loadCounters($: Dollar): Promise<Saved> {
  try {
    const saved: unknown = JSON.parse(await $.fs.read(`${await archiveRoot($)}/counters.json`))
    return saved && typeof saved === 'object' ? Object.fromEntries(Object.entries(saved).filter(([, x]) => Number.isFinite(x?.base))) : {}
  } catch {
    return {}
  }
}

async function saveCounters($: Dollar, saved: Saved): Promise<void> {
  await $.fs.write(`${await archiveRoot($)}/counters.json`, JSON.stringify(saved)).catch(() => undefined)
}

async function isOurFork($: Dollar, agentId: string, jobs: ReadonlySet<Job>): Promise<boolean> {
  for (const job of jobs) if (job.forkId === agentId) return true
  // The fork's first request can come before `agent.spawn` has answered with its id.
  return (await $.agent.list()).some((a) => a.id === agentId && a.spawnedBy === PLUGIN)
}

/** Why this context cannot be edited, else undefined. The mod then stays out of it (no tool, no lines about the size), and a full context gets Claude Code's summary. */
async function whyNot($: Dollar, state: State, agentId: string | undefined): Promise<string | undefined> {
  state.lacks ??= { why: await sessionLacks($) }
  if (state.lacks.why !== undefined || agentId === undefined) return state.lacks.why
  // The list names every agent but a workflow's.
  if (!(await $.agent.list()).some((a) => a.id === agentId)) return "Claude Code starts no fork inside a workflow's agent"
  const tools = state.tools.get(agentId)
  return tools && !canEditFiles(tools) ? NO_EDITORS : undefined
}

async function engineMode($: Dollar): Promise<unknown> {
  return ((await $.state.get({ plugin: 'engine', key: 'mode' })) as { value?: unknown } | undefined)?.value
}

/** What Claude Code's own compaction goes by: the model's window, or a smaller `autoCompactWindow` from the settings. */
async function windowOf($: Dollar, agentId: string | undefined): Promise<number> {
  if (agentId === undefined) {
    const { context } = await $.session.usage({ breakdown: 'summary' })
    return context.breakdown?.autoCompactThreshold ?? (context.breakdown?.rawMaxTokens ?? context.window) - RESERVED
  }
  const agent = (await $.agent.list()).find((a) => a.id === agentId)
  const models = (await $.settings.read({ key: 'modelSettings' }).catch(() => undefined)) as Record<string, { autoCompactWindow?: unknown }> | undefined
  const set = agent?.model ? models?.[agent.model.replace(/\[.*$/, '')]?.autoCompactWindow : undefined
  return Math.min(agent?.contextWindowSize ?? 200_000, typeof set === 'number' ? set : Infinity) - RESERVED
}

/** `$.env.set` takes literal names only. */
async function setThreshold($: Dollar, to: Threshold): Promise<void> {
  await $.env.set('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE', to.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE)
  await $.env.set('CLAUDE_CODE_AUTO_COMPACT_WINDOW', to.CLAUDE_CODE_AUTO_COMPACT_WINDOW)
}

/** The engine compacts before a request once the context is past its threshold: lowered while someone waits for an edit, else the user's own. */
async function moveThreshold($: Dollar, state: State): Promise<void> {
  const isWanted = [...state.loops.values()].some((l) => l.isAsked)
  if (isWanted && !state.threshold) {
    state.threshold = {
      CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: await $.env.get('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE'),
      CLAUDE_CODE_AUTO_COMPACT_WINDOW: await $.env.get('CLAUDE_CODE_AUTO_COMPACT_WINDOW'),
    }
    await setThreshold($, LOWERED)
  } else if (!isWanted && state.threshold) {
    const was = state.threshold
    state.threshold = undefined
    await setThreshold($, was)
  }
}

/** A lowered threshold outlives a reload in the middle of an edit, and version 0.1 left its own behind. The process does not say who set it, so only the settings count. */
async function clearLeftover($: Dollar): Promise<void> {
  const env = (await $.settings.read({ key: 'env' }).catch(() => undefined)) as Record<string, unknown> | undefined
  const own = (name: keyof Threshold): string | undefined => (env?.[name] === undefined ? undefined : String(env[name]))
  await setThreshold($, { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: own('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE'), CLAUDE_CODE_AUTO_COMPACT_WINDOW: own('CLAUDE_CODE_AUTO_COMPACT_WINDOW') })
}

function loopOf(state: State, key: string, window: number): Loop {
  const known = state.loops.get(key)
  if (known) return known
  const saved = state.saved[key]
  const made: Loop = { tokens: saved?.tokens ?? 0, window, base: saved?.base ?? 0, settling: 0, isDue: saved?.isDue ?? false, isAsked: false, steps: 0 }
  state.loops.set(key, made)
  return made
}

async function save($: Dollar, state: State, key: string, loop: Loop): Promise<void> {
  state.saved[key] = { base: loop.base, isDue: loop.isDue, tokens: loop.tokens }
  await saveCounters($, state.saved)
}

/** Reads the counters again when /clear or /resume bound another session. */
async function follow($: Dollar, state: State): Promise<void> {
  const id = await $.session.id()
  if (id === state.session) return
  state.session = id
  state.saved = await loadCounters($)
  state.loops.clear()
  await moveThreshold($, state)
  loopOf(state, 'main', await windowOf($, undefined))
}

/** Tells the person what was cut, or why nothing was: a row that stays at this point of the conversation (the model never reads it; drawn below, `$.ui.log` is gone after 5 seconds). */
async function tell($: Dollar, text: string): Promise<void> {
  await $.session.append({ message: { type: 'system', name: 'self-editing-context.edited', content: [{ type: 'text', text }] } })
}

/** `tell` with the conversation's next request, or after a while if none comes: sooner, the row would land between the rows Claude Code is still storing. A subagent's edits are only logged: many can run at once, and nothing about them needs the person. */
function tellLater($: Dollar, loop: Loop, text: string, agentId: string | undefined): void {
  if (agentId !== undefined) return
  loop.notice = text
  $.session.waitUntil(new Promise<void>((resolve) => void $.clock.after(NOTICE_MS, () => void tellNow($, loop).then(resolve, () => resolve()))), { label: 'context edit notice' })
}

async function tellNow($: Dollar, loop: Loop): Promise<void> {
  const text = loop.notice
  if (text === undefined) return
  loop.notice = undefined
  await tell($, text)
}

/** Claude was told that the edit runs, so it is told when nothing was edited. Goes out with its next request. */
async function tellClaude($: Dollar, why: string, isRepeated: boolean, agentId: string | undefined): Promise<void> {
  await $.session.append({ message: { type: 'user', content: [{ type: 'text', text: notEditedText(why, isRepeated) }] }, ...(agentId === undefined ? {} : { agentId }) }).catch(() => undefined)
}

/** Claude does not see how full its context is, so it is told (src/reminder.ts says when and how). The main conversation gets the warning again with the person's messages, and only then if its turn is over. */
async function remind($: Dollar, state: State, key: string, loop: Loop, agentId: string | undefined, isTurnOver: boolean): Promise<void> {
  if (loop.isAsked || loop.settling || (await engineMode($)) === 'plan') return
  // Shrunk without an edit, by a rewind for example.
  if (loop.tokens < 0.9 * loop.base) loop.base = loop.tokens
  const due = lineDue(loop, loop.base)
  // After the last step of a turn nothing would read the size; the next turn's first step brings it.
  if (!due || (due === 'size' && isTurnOver)) return
  const grown = loop.tokens - loop.base
  loop.base = loop.tokens
  loop.isDue = due === 'warning' && agentId === undefined
  await save($, state, key, loop)
  if (loop.isDue && isTurnOver) return
  await $.session.append({ message: { type: 'user', content: [{ type: 'text', text: due === 'size' ? sizeText(loop) : warningText(loop) }] }, ...(agentId === undefined ? {} : { agentId }) })
  await record($, due === 'size' ? 'told size' : 'reminded', { loop: key, tokens: loop.tokens, window: loop.window, grown })
}

async function runFork($: Dollar, job: Job, name: string, attempts: number, abandoned: Set<string>): Promise<void> {
  const started = await $.clock.now()
  const spawned = await $.agent.spawn({
    subagentType: 'fork',
    description: 'Edit context',
    prompt: forkPrompt(job.path, job.original, job.doc),
    ...(job.loop === 'main' ? {} : { parentAgentId: job.loop }),
  }).catch((error: unknown) => ({ deny: error instanceof Error ? error.message : String(error) }))
  if (spawned.deny !== undefined) {
    job.failure = `the fork did not start: ${spawned.deny}`
    return
  }
  job.forkId = spawned.agentId
  while (!job.isDone && !job.isCancelled) {
    if ((await $.clock.now()) - started > MAX_WAIT_MS) {
      job.failure = `the fork took longer than ${MAX_WAIT_MS / 60_000} minutes`
      job.isCancelled = true
      break
    }
    // A sleep counts against a hook's own seconds, a call in flight does not: each call waits a slice.
    const waited = await $.tool.call({ tool: WAIT_TOOL, job: name })
    if (job.isCancelled) break
    if (waited.deny !== undefined || waited.isError) {
      job.failure = `waiting for the fork failed: ${waited.deny ?? waited.text ?? ''}`
      job.isCancelled = true
    }
  }
  if (job.isCancelled) {
    job.failure ??= CANCELLED
    // Stopped from the timer: a hook the user interrupted can make no more calls.
    if (job.forkId) abandoned.add(job.forkId)
  } else if (!job.checked?.ok) job.failure ??= `the file was still not valid after ${Math.min(job.attempt, attempts)} attempts: ${job.checked && !job.checked.ok ? job.checked.problems[0] : 'nothing was handed in'}`
}

/** Deletes the working copies of ended edits. A cancelled fork may still write, so its copy waits until it has stopped. */
async function clearFolders($: Dollar, folders: Map<string, string | undefined>, abandoned: ReadonlySet<string>): Promise<void> {
  for (const [folder, forkId] of [...folders]) {
    if (forkId !== undefined && abandoned.has(forkId)) continue
    const isGone = await removeFolder($, folder).then(() => true, async () => !(await $.fs.exists(folder).catch(() => true)))
    if (isGone) folders.delete(folder)
  }
}

async function editContext($: Dollar, rows: readonly SessionMessage[], agentId: string | undefined, loop: Loop, jobs: Set<Job>, abandoned: Set<string>, folders: Map<string, string | undefined>, attempts: number, signal: AbortSignal): Promise<Outcome> {
  const started = await $.clock.now()
  const root = await archiveRoot($)
  const name = `${agentId ? `${agentId}-` : ''}${started}`
  const archive = `${root}/${name}`
  const read = await $.session.messages(agentId ? { as: 'api', agentId } : { as: 'api' })
  const api = (Array.isArray(read) ? read : []) as ApiMessage[]

  const images = new Map<string, string[]>()
  for (const [i, p] of pictures(api, rows).entries()) {
    const path = `${archive}/image-${i + 1}.${p.extension}`
    await $.fs.write(path, { base64: p.base64 })
    images.set(p.of, [...(images.get(p.of) ?? []), path])
  }
  const doc = render(rows, api, images)
  const job: Job = { loop: agentId ?? 'main', doc, path: `${await tempRoot($)}/${name}/transcript.json`, original: `${archive}/original.json`, attempt: 1, isDone: false, isCancelled: false }
  await $.fs.write(job.original, doc.text)
  await $.fs.write(job.path, doc.text)

  const cancel = (): void => {
    job.isCancelled = true
  }
  signal.addEventListener('abort', cancel)
  jobs.add(job)
  try {
    await runFork($, job, name, attempts, abandoned)
  } finally {
    jobs.delete(job)
    signal.removeEventListener('abort', cancel)
    folders.set(job.path.replace(/\/[^/]*$/, ''), job.forkId)
  }
  if (!job.isCancelled) await clearFolders($, folders, abandoned)
  const checked = job.checked
  const isValid = !job.failure && checked?.ok === true
  const facts = {
    loop: job.loop, archive, tokensBefore: job.tokens ?? loop.tokens, attempts: job.attempt, seconds: Math.round(((await $.clock.now()) - started) / 1000), forkUsage: job.usage,
    charactersBefore: size(doc.entries), charactersAfter: isValid ? size(checked.entries) : undefined, messagesBefore: doc.entries.length, messagesAfter: isValid ? checked.entries.length : undefined,
  }
  if (!isValid) {
    await record($, 'failed', { ...facts, why: job.failure })
    return { why: job.failure ?? 'no valid file', isError: true }
  }
  if (checked.isUnchanged) {
    await record($, 'left unchanged', { ...facts, said: job.said })
    return { why: `the fork left it as it was: ${job.said ?? ''}`, isError: false }
  }
  await $.fs.write(`${archive}/edited.json`, serialize(checked.entries))
  const share = Math.round(100 * (1 - facts.charactersAfter! / facts.charactersBefore))
  const line = `it had ${thousands(facts.tokensBefore)} tokens, ${share}% of the conversation text was cut in ${facts.seconds} s${job.attempt === 1 ? '' : ` and ${job.attempt} attempts`}. ${job.said?.replace(/\s+/g, ' ') ?? ''}`.trim()
  const { breakdown } = agentId === undefined ? (await $.session.usage({ breakdown: 'summary' })).context : { breakdown: undefined }
  const messages = breakdown?.categories.find((c) => c.id === 'messages')?.tokens
  // Both sizes from the last request; `tokensBefore` already holds the results that came after it.
  const fixed = (messages ? Math.max(0, loop.tokens - messages) : (loop.first ?? FIXED)) + RESENT
  const left = Math.min(facts.tokensBefore, Math.round(fixed + Math.max(0, facts.tokensBefore - fixed) * (facts.charactersAfter! / facts.charactersBefore)))
  await record($, 'edited', { ...facts, messages, left, said: job.said })
  return { rows: build(checked.entries, doc, job.original), left, why: line, isError: false }
}

export const register: Register = (on, options) => {
  const attempts = Math.max(1, Math.floor(Number(options.attempts) || 10))
  const loops: State['loops'] = new Map()
  const jobs = new Set<Job>()
  /** Forks of cancelled edits, until they are stopped. */
  const abandoned = new Set<string>()
  /** Working copies to delete, each with its fork. */
  const folders = new Map<string, string | undefined>()
  const state: State = { loops, saved: {}, session: '', tools: new Map() }
  /** An edit the person asked for with the command, and what came of it. */
  let request: { said: string } | undefined

  const jobOf = (agentId: string | undefined): Job | undefined => (agentId === undefined ? undefined : [...jobs].find((j) => j.forkId === agentId))

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.tool.register({ name: 'wait_for_edit', description: 'Internal to the self-editing-context plugin.', isDeferred: true })
    // Registered only where it can work: a tool once hidden from a session stays hidden after a resume.
    if ((await whyNot($, state, undefined)) === undefined) {
      await $.tool.register({
        name: 'trim_context',
        description: 'Edits your own context: a fork of this conversation removes or shortens what is no longer needed and keeps requirements, decisions, findings and open work. It runs before your next step, and then you go on with the smaller context. Earlier thinking is lost. A smaller context costs less with every step and keeps you focused. When to use it is up to you.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        isDeferred: false,
      })
    }
    await $.command.register({ name: COMMAND, description: 'Let a fork of this session trim what is useless by now from the context', isTerminalOnly: true })
    await clearLeftover($)
    await follow($, state)
    $.clock.every(1000, async () => {
      for (const id of [...abandoned]) {
        await $.tool.call({ tool: 'TaskStop', task_id: id }).catch(() => undefined)
        if (!(await $.agent.list()).some((a) => a.id === id && a.taskStatus === 'running')) abandoned.delete(id)
      }
      await clearFolders($, folders, abandoned)
    })
    // Later, so that a start waits for nothing.
    $.clock.after(SWEEP_AFTER_MS, async () => {
      const { transcriptPath } = await $.session.info()
      await sweep($, transcriptPath ? slash(transcriptPath) : undefined, await tempRoot($), await $.session.id()).catch(() => undefined)
    })
    return started
  })

  on('tool.offer', async ($, e, next) => {
    if (e.tool === WAIT_TOOL || (e.tool === TOOL && (await whyNot($, state, e.agentId)) !== undefined)) return { isOffered: false }
    const offer = await next(e)
    // Asked for each tool before an agent's first request, Claude Code's own ahead of this mod's.
    if (e.agentId !== undefined && e.for === 'list') {
      const tools = state.tools.get(e.agentId) ?? new Set()
      state.tools.set(e.agentId, tools)
      if (offer.isOffered && EDITORS.has(e.tool)) tools.add(e.tool)
    }
    return offer
  })

  on('command.run', { command: COMMAND }, async ($) => {
    if (request) return { text: 'An edit is already running.', isTextDisplayOnly: true }
    const lacks = await whyNot($, state, undefined)
    if (lacks !== undefined) return { text: `The context cannot be edited in this session: ${lacks}.`, isTextDisplayOnly: true }
    const mine = (request = { said: '' })
    // Claude Code refuses to compact while a command's hook still runs, so the edit starts right after it.
    // `$.session.compact` would pass this mod's own hook by; `/compact` run as a command reaches it.
    const edit = async (): Promise<void> => {
      try {
        const { text } = await $.command.run({ command: 'compact', args: MARK })
        // An interrupted command comes back into the prompt box, where the next words would turn it into a real /compact.
        if (mine.said.includes(CANCELLED)) await $.prompt.fill({ text: '' }).catch(() => undefined)
        $.ui.toast(mine.said || `No edit; Claude Code answered /compact itself: ${text ?? ''}`)
      } catch (error) {
        $.ui.toast(`Context unchanged: ${error instanceof Error ? error.message : String(error)}`)
      } finally {
        request = undefined
      }
    }
    $.session.waitUntil(new Promise<void>((resolve) => void $.clock.after(200, () => void edit().then(resolve))), { label: COMMAND })
    return { text: 'Editing the context.', isTextDisplayOnly: true }
  })

  on('prompt.submit', async ($, e, next) => {
    // Only a message of the person's that starts a turn: one typed into a running turn, or a task's notification, does not end the work before it.
    if (e.turnId !== undefined || e.command || !PERSON.has(e.origin.kind)) return next(e)
    await follow($, state)
    // A warning can be left from a session that was resumed here with fewer tools.
    if ((await whyNot($, state, undefined)) !== undefined) return next(e)
    const loop = loops.get('main')
    if (loop?.isBlocked && !loop.isAsked && !loop.settling && (await engineMode($)) !== 'plan') {
      loop.isBlocked = false
      loop.isAsked = true
      await moveThreshold($, state)
      await record($, 'repeated', { loop: 'main', tokens: loop.tokens })
      return next(e)
    }
    if (!loop?.isDue || loop.isAsked || loop.settling || (await engineMode($)) === 'plan') return next(e)
    const tokens = Math.max(loop.tokens, loop.base)
    // Shrunk without an edit since the warning, or due from a version that reminded earlier.
    if (!isNearlyFull({ tokens, window: loop.window })) return next(e)
    // Stays due until an edit: this message may still belong to the work before it, and the next one not.
    await record($, 'reminded', { loop: 'main', tokens, with: 'message' })
    return next({ ...e, context: [...(e.context ?? []), messageText({ tokens, window: loop.window }, PLUGIN)] })
  }).catch(($, e, next) => next(e))

  on('turn.step', async function* ($, e, next) {
    const key = e.agentId ?? 'main'
    if (e.agentId === undefined) await follow($, state)
    const asked = loops.get(key)
    if (asked?.isAsked) {
      // The engine compacts before a request, so this one began without the edit.
      asked.isAsked = false
      await moveThreshold($, state)
      const { breakdown } = (await $.session.usage({ breakdown: 'summary' })).context
      await record($, 'edit did not start', { loop: key, tokens: asked.tokens, engineThreshold: breakdown?.autoCompactThreshold, windowFrom: breakdown?.autocompactSource, isAutoCompactEnabled: breakdown?.isAutoCompactEnabled })
      const why = 'Claude Code did not start it'
      tellLater($, asked, `Context edit failed, context unchanged: ${why}`, e.agentId)
      await tellClaude($, why, false, e.agentId)
    }
    if (asked) await tellNow($, asked).catch(() => undefined)
    const result = yield* next(e)
    const u = result.usage
    if (!u) return result
    const sent = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
    if (e.agentId !== undefined && (await isOurFork($, e.agentId, jobs))) {
      const job = jobOf(e.agentId)
      if (job) job.tokens ??= sent
      return result
    }
    // While the threshold is lowered the engine reports the lowered window.
    const window = (state.threshold && loops.get(key)?.window) || (await windowOf($, e.agentId))
    const loop = loopOf(state, key, window)
    loop.window = window
    loop.tokens = sent + u.output_tokens
    loop.steps++
    if (e.agentId !== undefined) loop.first ??= loop.tokens
    if (loop.settling && !--loop.settling) {
      loop.base = loop.tokens
      loop.isDue = false
      await save($, state, key, loop)
      await record($, 'size after', { loop: key, tokens: loop.tokens })
    }
    if ((await whyNot($, state, e.agentId)) === undefined) await remind($, state, key, loop, e.agentId, !result.toolUses.length).catch(() => undefined)
    // The next message may come in a new process (a resumed session, /reload-plugins); its reminder states this size.
    if (loop.isDue) await save($, state, key, loop)
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const job = jobOf(e.agentId)
    if (job && 'usage' in e) job.usage = e.usage
    if (job && !job.isCancelled && e.reason === 'refusal') job.failure = `Claude's safeguards stopped the fork${e.refusal.explanation ? `: ${e.refusal.explanation}` : ''}`
    if (e.agentId !== undefined && !job && loops.delete(e.agentId)) await moveThreshold($, state)
    return next(e)
  })

  on('session.compact', async ($, e, next) => {
    if (e.agentId !== undefined && (await isOurFork($, e.agentId, jobs))) return { skip: 'the context editor is not compacted' }
    if (e.agentId === undefined) await follow($, state)
    const key = e.agentId ?? 'main'
    const loop = loopOf(state, key, await windowOf($, e.agentId))
    const byPerson = e.trigger === 'manual' && e.agentId === undefined && e.instructions === MARK ? (request ?? { said: '' }) : undefined
    if (!byPerson && e.instructions?.startsWith(MARK)) return { skip: `this was the leftover of /${COMMAND}; run that again, or /compact for a summary` }
    const byClaude = e.trigger === 'auto' && loop.isAsked
    const summarize = async () => {
      const done = await next(e)
      if (done.messages) loop.settling = REQUESTS_TO_SETTLE
      return done
    }
    const isPlan = (await engineMode($)) === 'plan'
    // Another conversation waits for its edit, and the lowered threshold brought this one here too.
    if (!byPerson && !byClaude && state.threshold && e.trigger !== 'manual' && loop.tokens < OWN_FROM * loop.window) return { skip: 'another context is being edited' }
    // The full context is edited in place of the summary; right after an edit or a summary that would not help.
    const isOff = isPlan || (await whyNot($, state, e.agentId)) !== undefined
    const byEngine = e.trigger === 'auto' && !byClaude && !loop.settling && !isOff
    // Computed ahead for a summary that an edit will replace.
    if (e.trigger === 'precompute' && !isOff) return { skip: 'the context is edited when it is full' }
    if (!byPerson && !byClaude && !byEngine) return summarize()
    loop.isAsked = false
    loop.isBlocked = false
    await moveThreshold($, state)
    if (isPlan) {
      if (byPerson) byPerson.said = 'Context unchanged: no edits in plan mode'
      return { skip: 'no context edits in plan mode' }
    }

    await update($, progress, (p) => ({ attempts: { ...p.attempts, [key]: 1 }, of: attempts }))
    let outcome: Outcome
    try {
      outcome = await editContext($, e.messages, e.agentId, loop, jobs, abandoned, folders, attempts, next.signal)
    } catch (error) {
      outcome = { why: error instanceof Error ? error.message : String(error), isError: true }
    } finally {
      await update($, progress, (p) => ({ ...p, attempts: Object.fromEntries(Object.entries(p.attempts).filter(([k]) => k !== key)) }))
    }
    if (next.signal.aborted) outcome = { why: CANCELLED, isError: false }
    if (byEngine && outcome.rows && outcome.left! >= FULL_AFTER_EDIT * loop.window) {
      await record($, 'freed too little', { loop: key, left: outcome.left, window: loop.window })
      outcome = { why: `the edit would have left about ${thousands(outcome.left!)} tokens, so Claude Code summarizes`, isError: false }
    }
    if (outcome.rows) {
      loop.settling = REQUESTS_TO_SETTLE
      if (byPerson) byPerson.said = 'Context edited'
      tellLater($, loop, `Context edited: ${outcome.why}`, e.agentId)
      return { messages: outcome.rows, ...(loop.tokens ? { tokensBefore: loop.tokens } : {}) }
    }
    // Claude Code's own compaction must still happen where it was due anyway.
    const isSummarized = !next.signal.aborted && (byEngine || (byClaude && loop.tokens >= OWN_FROM * loop.window))
    loop.isBlocked = !isSummarized && e.agentId === undefined && BLOCKED.test(outcome.why)
    const said = `${outcome.isError ? 'Context edit failed' : 'No context edit'}, ${isSummarized ? 'Claude Code summarizes instead' : 'context unchanged'}: ${outcome.why}${loop.isBlocked ? '. It starts again with your next message' : ''}`
    if (byPerson) byPerson.said = said
    if (next.signal.aborted) {
      if (!byPerson && e.agentId === undefined) $.ui.toast(said)
      return { skip: outcome.why }
    }
    if (isSummarized) {
      const done = await summarize()
      tellLater($, loop, said, e.agentId)
      return done
    }
    tellLater($, loop, said, e.agentId)
    if (byClaude) await tellClaude($, outcome.why, loop.isBlocked, e.agentId)
    return { skip: outcome.why }
  }).catch(($, e, next) => {
    const loop = loops.get(e.agentId ?? 'main')
    if (loop) loop.isAsked = false
    if (e.instructions?.startsWith(MARK)) return { skip: 'the self-editing-context plugin failed; context unchanged' }
    return next.called || !state.threshold || !loop || loop.tokens >= OWN_FROM * loop.window ? next(e) : { skip: 'the self-editing-context plugin failed; context unchanged' }
  })

  on('tool.call', { tool: TOOL }, async ($, e, next) => {
    if (e.agentId !== undefined && (await isOurFork($, e.agentId, jobs))) return { deny: 'You are the context editor. Edit the transcript file, then stop.' }
    const lacks = await whyNot($, state, e.agentId)
    if (lacks !== undefined) return { deny: `This context cannot be edited: ${lacks}.` }
    const loop = loops.get(e.agentId ?? 'main')
    if (!loop) return { deny: 'The size of this conversation is not known yet.' }
    if ((await engineMode($)) === 'plan') return { deny: 'No context edits in plan mode.' }
    // A reminder outlives the summary Claude Code made right after it.
    if (loop.settling) return { deny: 'This conversation was summarized or edited just now, so there is nothing to clear. Go on with the work.' }
    loop.isAsked = true
    await moveThreshold($, state)
    // A call needs some result; the tool's description says the rest, and `tellClaude` reports a failed edit.
    return { result: 'Requested.' }
  })

  on('tool.call', { tool: WAIT_TOOL }, async ($, e, next) => {
    // Only this mod's own call has a job waiting.
    const job = [...jobs].find((j) => j.path.includes(`/${String((e as { job?: unknown }).job)}/`))
    if (!job) return next(e)
    const until = (await $.clock.now()) + next.budget.ms * 0.6
    while (!job.isDone && !job.isCancelled && (await $.clock.now()) < until) await $.clock.sleep(POLL_MS)
    return { result: 'waited' }
  })

  on('tool.call', async ($, e, next) => {
    if (e.agentId === undefined || e.tool === TOOL || e.tool === WAIT_TOOL || !(jobs.size || abandoned.size) || !(await isOurFork($, e.agentId, jobs))) return next(e)
    const job = jobOf(e.agentId)
    if (!job || job.isCancelled) return { deny: 'The context edit was cancelled. Stop now.' }
    if (!FILE_TOOLS.has(e.tool)) return { deny: 'The context editor may only use file tools and the shell. Edit the transcript file, then stop.' }
    if ((e.tool === 'Edit' || e.tool === 'Write') && !samePath(e.file_path, job.path)) return { deny: `The context editor may only change ${job.path}.` }
    return next(e)
  })

  on('tool.check', async ($, e, next) => {
    const input = ((e as { input?: unknown }).input ?? e) as Record<string, unknown>
    const path = input.file_path ?? input.path
    if (['Read', 'Edit', 'Write', 'Grep'].includes(e.tool) && [...jobs].some((j) => samePath(path, j.path))) return { decision: 'allow' }
    // Claude is told where the full text is, so reading it needs no question.
    if ((e.tool === 'Read' || e.tool === 'Grep') && isUnder(path, await archiveRoot($))) return { decision: 'allow' }
    return next(e)
  })

  on('classic.SubagentStop', async ($, e, next) => {
    const job = jobOf(e.agent_id)
    if (!job || job.isCancelled) return next(e)
    const text = await $.fs.read(job.path).catch(() => '')
    let checked = check(text, job.doc)
    // Asked once more before "nothing to remove" is believed.
    if (checked.ok && checked.isUnchanged && job.attempt === 1) checked = { ok: false, problems: ['the file is unchanged; shorten it, or stop again without changes if nothing can go'] }
    job.checked = checked
    job.said = e.last_assistant_message?.trim().slice(0, 600)
    if (checked.ok || job.attempt >= attempts) return next(e)
    const text2 = fixPrompt(job.path, checked.problems, job.attempt, attempts)
    job.attempt++
    await update($, progress, (p) => ({ attempts: { ...p.attempts, [job.loop]: job.attempt }, of: attempts }))
    return { block: text2 }
  })

  on('agent.report', async ($, e, next) => {
    const job = jobOf(e.agentId)
    if (!job) return next(e)
    if (e.status !== 'completed' && !job.checked?.ok) job.failure ??= `the fork ${e.status}${e.text ? `: ${e.text.slice(0, 200)}` : ' without a message'}`
    job.isDone = true
    return { consumed: 'context edit' }
  })

  // Notes are for Claude: hidden from the conversation view, shown in the full transcript (ctrl+o).
  on('ui.render', { component: 'UserMessage' }, ($, e, next) => {
    if (e.props.isExpanded || !e.props.text.trimStart().startsWith(NOTE_PREFIX)) return next(e)
    const { Box } = $.ui.resolve(e)
    return h(Box, null) as RenderElement
  })

  // The answer to an accepted call says nothing the person needs. A refusal stays visible.
  on('ui.render', { component: 'ToolResult' }, ($, e, next) => {
    if (e.props.tool !== TOOL || e.props.isErrored || e.props.isExpanded) return next(e)
    const { Box } = $.ui.resolve(e)
    return h(Box, null) as RenderElement
  })

  // A question round from before an edit, drawn as Claude Code draws one.
  on('ui.render', { component: 'AssistantMessage' }, ($, e, next) => {
    if (!QUESTIONS.test(e.props.text)) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const [head, ...lines] = e.props.text.split('\n')
    const column = (width: number, text: string, isDim: boolean) => h(Box, { width, flexShrink: 0 }, h(Text, { dimColor: isDim }, text))
    return h(Box, { flexDirection: 'column', marginTop: 1 },
      h(Box, { flexDirection: 'row' }, column(2, '●', true), h(Text, null, head)),
      h(Box, { flexDirection: 'row' }, column(5, '  ⎿', true),
        h(Box, { flexDirection: 'column', flexGrow: 1, flexShrink: 1 }, ...lines.map((line) => h(Text, { dimColor: true, wrap: 'wrap' }, line))))) as RenderElement
  })

  on('ui.render', { plugin: 'self-editing-context', component: 'edited' }, ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    // A blank line above, like every other row. Many terminals draw the scissors two cells wide, so they get a column of three.
    return h(Box, { flexDirection: 'row', marginTop: 1 },
      h(Box, { width: 3, flexShrink: 0 }, h(Text, { dimColor: true }, '✂')),
      h(Box, { flexGrow: 1, flexShrink: 1 }, h(Text, { dimColor: true, wrap: 'wrap' }, e.props.text))) as RenderElement
  })
  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    const p = await read($, progress)
    if (!Object.keys(p.attempts).length) return next(e)
    // An agent's spinner has the agent's id; the message belongs only where the edit runs.
    const attempt = p.attempts[e.requestId] ?? ((await $.agent.list()).some((a) => a.id === e.requestId) ? undefined : p.attempts.main)
    if (!attempt) return next(e)
    return next({ ...e, props: { ...e.props, message: `Editing context${attempt > 1 ? ` (attempt ${attempt} of ${p.of})` : ''}` } })
  })
}
