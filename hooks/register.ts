// context-fork: each time a conversation has grown by `every` tokens, a fork of it edits the
// transcript as a file, and the checked file becomes the conversation. Also in the middle of a turn.
//
// How it hangs together (docs/design.md has the reasons):
//   turn.step            reads each loop's size; the auto-compact threshold is put at the lowest line
//   session.compact      the engine's auto-compaction arrives here and is answered with the edited rows
//   tool.call edit_context  a hidden tool of this mod: one slice of waiting for the fork
//   classic.SubagentStop checks the file and sends problems back to the same fork
//   agent.report         ends the wait and keeps the fork's report out of the conversation
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderElement, SessionMessage } from 'claude-code'
import type { Progress } from '../types'
import { NOTE_PREFIX, besideRows, build, check, fixPrompt, forkPrompt, pictures, render, serialize, size, type ApiMessage, type Checked, type Doc } from '../src/transcript'

const PLUGIN = 'context-fork'
const TOOL = 'mcp__context-fork__edit_context'
const COMMAND = 'edit-context'
/** What the command writes after `/compact`: it marks the compaction this mod answers with an edit. */
const MARK = 'by editing (context-fork)'
/** From this share of the window on, Claude Code's own compaction may run. */
const NATIVE_FROM = 0.9
/** Claude Code keeps this much of the window free and takes the threshold's percent from the rest. */
const RESERVED = 20_000
const MAX_WAIT_MS = 20 * 60_000
const POLL_MS = 250
const MISSED_BY = 5000
/** Measured on the tool, agent and skill lists. */
const LIST_CHARS_PER_TOKEN = 2.5
const CANCELLED = 'cancelled'
const FILE_TOOLS = new Set(['Read', 'Edit', 'Write', 'Grep', 'Glob', 'Bash', 'PowerShell', 'SubagentHandback'])

const progress = atom({ plugin: 'context-fork', key: 'edits' } as const, { attempts: {}, of: 10 } as Progress)

/** One conversation: the main one (`main`) or a subagent's id. */
type Loop = { tokens: number; window: number; line: number; isRebasing: boolean; steps: number; edits: number; beside?: number; missed?: number }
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
  every: number
  loops: Map<string, Loop>
  saved: Saved
  session: string
  /** The session whose first step was seen. */
  looked: string
}
type Outcome = { rows?: SessionMessage[]; why: string; isError: boolean }
type Dollar = EngineInterface

const slash = (p: string): string => p.replace(/\\/g, '/')
const samePath = (a: unknown, b: string): boolean => typeof a === 'string' && slash(a).toLowerCase() === slash(b).toLowerCase()
const isUnder = (a: unknown, dir: string): boolean => typeof a === 'string' && !a.includes('..') && slash(a).toLowerCase().startsWith(`${slash(dir).toLowerCase()}/`)
const thousands = (n: number): string => `${Math.round(n / 1000)}k`

async function archiveRoot($: Dollar): Promise<string> {
  const { transcriptPath } = await $.session.info()
  const base = transcriptPath ? slash(transcriptPath).replace(/\.jsonl$/, '') : `${await tempRoot($)}/${await $.session.id()}`
  return `${base}/context-fork`
}

async function tempRoot($: Dollar): Promise<string> {
  const dir = (await $.env.get('TEMP')) ?? (await $.env.get('TMPDIR')) ?? '/tmp'
  return `${slash(dir).replace(/\/$/, '')}/context-fork`
}

async function record($: Dollar, what: string, data: Record<string, unknown>): Promise<void> {
  const path = `${await archiveRoot($)}/log.jsonl`
  const before = await $.fs.read(path).catch(() => '')
  await $.fs.write(path, `${before}${JSON.stringify({ time: new Date(await $.clock.now()).toISOString(), what, ...data })}\n`).catch(() => undefined)
}

type Saved = Record<string, { line: number; isRebasing: boolean }>

/** The counters, kept beside the archive so a resumed session goes on counting where it was. */
async function loadCounters($: Dollar): Promise<Saved> {
  try {
    const saved: unknown = JSON.parse(await $.fs.read(`${await archiveRoot($)}/counters.json`))
    return saved && typeof saved === 'object' ? Object.fromEntries(Object.entries(saved).filter(([, x]) => Number.isFinite(x?.line))) : {}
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

async function engineMode($: Dollar): Promise<unknown> {
  return ((await $.state.get({ plugin: 'engine', key: 'mode' })) as { value?: unknown } | undefined)?.value
}

/** What Claude Code measures its threshold against: the model's window, or a smaller `autoCompactWindow` from the settings. */
async function windowOf($: Dollar, agentId: string | undefined): Promise<number> {
  if (agentId === undefined) {
    const { context } = await $.session.usage({ breakdown: 'summary' })
    return (context.breakdown?.rawMaxTokens ?? context.window) - RESERVED
  }
  const agent = (await $.agent.list()).find((a) => a.id === agentId)
  const models = (await $.settings.read({ key: 'modelSettings' }).catch(() => undefined)) as Record<string, { autoCompactWindow?: unknown }> | undefined
  const set = agent?.model ? models?.[agent.model.replace(/\[.*$/, '')]?.autoCompactWindow : undefined
  return Math.min(agent?.contextWindowSize ?? 200_000, typeof set === 'number' ? set : Infinity) - RESERVED
}

/** The percent of its window at which this conversation is due; `NATIVE_FROM` at most. */
const shareOf = (loop: Loop, isPlan: boolean): number => Math.min(NATIVE_FROM * 100, isPlan || loop.isRebasing ? 100 : Math.max(1, Math.ceil((100 * loop.line) / loop.window)))

/** The engine compacts at one share for all conversations: the lowest one. */
async function moveThreshold($: Dollar, loops: ReadonlyMap<string, Loop>): Promise<void> {
  if (!loops.size) return
  const isPlan = (await engineMode($)) === 'plan'
  const wanted = String(Math.min(...[...loops.values()].map((l) => shareOf(l, isPlan))))
  if ((await $.env.get('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE')) !== wanted) await $.env.set('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE', wanted)
}

function loopOf(state: State, key: string, window: number): Loop {
  const known = state.loops.get(key)
  if (known) return known
  const saved = state.saved[key]
  const made: Loop = { tokens: 0, window, line: Math.min(saved?.line ?? state.every, NATIVE_FROM * window), isRebasing: saved?.isRebasing ?? false, steps: 0, edits: 0 }
  state.loops.set(key, made)
  return made
}

/** The size of the main conversation before its first answer in this process: Claude Code's own estimate. */
async function estimate($: Dollar): Promise<number> {
  const { context } = await $.session.usage({ breakdown: 'summary' })
  return context.tokens ?? context.breakdown?.totalTokens ?? 0
}

/** Reads the counters again when /clear or /resume bound another session. A resumed one without counters counts from where it is. */
async function follow($: Dollar, state: State): Promise<void> {
  const id = await $.session.id()
  if (id !== state.session) {
    state.session = id
    state.saved = await loadCounters($)
    state.loops.clear()
  }
  if (state.looked === id) return
  const main = loopOf(state, 'main', await windowOf($, undefined))
  const messages = await $.session.messages()
  if (!state.saved.main && Array.isArray(messages) && messages.some((m) => m.role === 'assistant')) main.isRebasing = true
  await moveThreshold($, state.loops)
}

/** Tells the person what was cut: a row that stays at this point of the conversation (the model never reads it; drawn below, `$.ui.log` is gone after 5 seconds); for a subagent a toast. */
async function tell($: Dollar, text: string, agentId: string | undefined): Promise<void> {
  if (agentId === undefined) {
    await $.session.append({ message: { type: 'system', name: 'context-fork.edited', content: [{ type: 'text', text: `Context edited: ${text}` }] } })
    return
  }
  const agent = (await $.agent.list()).find((a) => a.id === agentId)
  $.ui.toast(`Context of ${agent?.name ?? agent?.description ?? 'a subagent'} edited: ${text}`)
}

async function measureBeside($: Dollar, agentId: string | undefined): Promise<number> {
  const api = await $.session.messages(agentId ? { as: 'api', agentId } : { as: 'api' })
  const rows = await $.session.messages(agentId ? { agentId } : {})
  return Array.isArray(api) && Array.isArray(rows) ? besideRows(api as ApiMessage[], rows as SessionMessage[]) : 0
}

/** Claude Code compacts before a request; one that starts well past the threshold means it did not, and the log then holds what it went by. */
async function noteMissed($: Dollar, key: string, loop: Loop): Promise<void> {
  if (loop.missed === loop.line || shareOf(loop, (await engineMode($)) === 'plan') >= NATIVE_FROM * 100) return
  if (loop.tokens < (shareOf(loop, false) / 100) * loop.window + MISSED_BY) return
  loop.missed = loop.line
  const { breakdown } = (await $.session.usage({ breakdown: 'summary' })).context
  await record($, 'edit did not start', {
    loop: key, tokens: loop.tokens, line: loop.line, window: loop.window, percentSet: await $.env.get('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE'),
    engineThreshold: breakdown?.autoCompactThreshold, engineWindow: breakdown?.rawMaxTokens, windowFrom: breakdown?.autocompactSource, isAutoCompactEnabled: breakdown?.isAutoCompactEnabled,
  })
}

async function runFork($: Dollar, job: Job, name: string, attempts: number, abandoned: Set<string>): Promise<void> {
  const started = await $.clock.now()
  const spawned = await $.agent.spawn({
    subagentType: 'fork',
    description: 'Edit context',
    prompt: forkPrompt(job.path, job.original, job.doc),
    ...(job.loop === 'main' ? {} : { parentAgentId: job.loop }),
  })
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
    const waited = await $.tool.call({ tool: TOOL, job: name })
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

async function editContext($: Dollar, rows: readonly SessionMessage[], agentId: string | undefined, loop: Loop, jobs: Set<Job>, abandoned: Set<string>, attempts: number, signal: AbortSignal): Promise<Outcome> {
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
  }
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
  await record($, 'edited', { ...facts, said: job.said })
  const share = Math.round(100 * (1 - facts.charactersAfter! / facts.charactersBefore))
  const line = `it had ${thousands(facts.tokensBefore)} tokens, ${share}% of the conversation text was cut in ${facts.seconds} s${job.attempt === 1 ? '' : ` and ${job.attempt} attempts`}. ${job.said?.replace(/\s+/g, ' ') ?? ''}`.trim()
  return { rows: build(checked.entries, doc, job.original), why: line, isError: false }
}

export const register: Register = (on, options) => {
  const every = Math.max(1000, Number(options.every) || 100_000)
  const attempts = Math.max(1, Math.floor(Number(options.attempts) || 10))
  const loops = new Map<string, Loop>()
  const jobs = new Set<Job>()
  /** Forks of cancelled edits, until they are stopped. */
  const abandoned = new Set<string>()
  const state: State = { every, loops, saved: {}, session: '', looked: '' }
  /** An edit the person asked for with the command, and what came of it. */
  let request: { said: string } | undefined

  const jobOf = (agentId: string | undefined): Job | undefined => (agentId === undefined ? undefined : [...jobs].find((j) => j.forkId === agentId))

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.tool.register({ name: 'edit_context', description: 'Internal to the context-fork plugin.', isDeferred: true })
    await $.command.register({ name: COMMAND, description: 'Let a fork of this session trim what is useless by now from the context', isTerminalOnly: true })
    await follow($, state)
    $.clock.every(1000, async () => {
      for (const id of [...abandoned]) {
        await $.tool.call({ tool: 'TaskStop', task_id: id }).catch(() => undefined)
        if (!(await $.agent.list()).some((a) => a.id === id && a.taskStatus === 'running')) abandoned.delete(id)
      }
    })
    return started
  })

  on('tool.offer', ($, e, next) => (e.tool === TOOL ? { isOffered: false } : next(e)))

  on('command.run', { command: COMMAND }, async ($) => {
    if (request) return { text: 'An edit is already running.', isTextDisplayOnly: true }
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

  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      await follow($, state)
      state.looked = state.session
    }
    const edited = loops.get(e.agentId ?? 'main')
    if (edited) await noteMissed($, e.agentId ?? 'main', edited).catch(() => undefined)
    // Claude Code sends its lists again only with the second request after an edit; read here, before the step adds its own.
    let relisted = 0
    if (edited?.isRebasing) edited.beside = await measureBeside($, e.agentId)
    else if (edited?.beside !== undefined) {
      relisted = Math.max(0, (await measureBeside($, e.agentId)) - edited.beside)
      edited.beside = undefined
    }
    const result = yield* next(e)
    const u = result.usage
    if (!u) return result
    const sent = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
    if (e.agentId !== undefined && (await isOurFork($, e.agentId, jobs))) {
      const job = jobOf(e.agentId)
      if (job) job.tokens ??= sent
      return result
    }
    const key = e.agentId ?? 'main'
    const window = await windowOf($, e.agentId)
    const loop = loopOf(state, key, window)
    loop.window = window
    const before = loop.tokens
    loop.tokens = sent + u.output_tokens
    loop.steps++
    if (loop.isRebasing) {
      const requests = loop.steps
      loop.isRebasing = false
      loop.steps = 0
      loop.line = Math.min(loop.tokens + every, NATIVE_FROM * window)
      state.saved[key] = { line: loop.line, isRebasing: false }
      await saveCounters($, state.saved)
      await record($, 'size after', { loop: key, tokens: loop.tokens, nextEditAt: loop.line, requestsSinceLastEdit: requests })
    } else if (relisted) {
      const lists = Math.min(Math.round(relisted / LIST_CHARS_PER_TOKEN), sent - before)
      if (lists > 0) {
        loop.line = Math.min(loop.line + lists, NATIVE_FROM * window)
        state.saved[key] = { line: loop.line, isRebasing: false }
        await saveCounters($, state.saved)
        await record($, 'lists sent again', { loop: key, tokens: lists, nextEditAt: loop.line })
      }
    }
    await moveThreshold($, loops)
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const job = jobOf(e.agentId)
    if (job && 'usage' in e) job.usage = e.usage
    if (job && !job.isCancelled && e.reason === 'refusal') job.failure = `Claude's safeguards stopped the fork${e.refusal.explanation ? `: ${e.refusal.explanation}` : ''}`
    if (e.agentId !== undefined && !job && loops.delete(e.agentId)) await moveThreshold($, loops)
    return next(e)
  })

  on('session.compact', async ($, e, next) => {
    if (e.agentId !== undefined && (await isOurFork($, e.agentId, jobs))) return { skip: 'the context editor is not compacted' }
    if (e.trigger === 'precompute') return { skip: 'context-fork edits the context instead' }
    // Read before `follow` moves it: this is the threshold that brought the engine here.
    const fired = Number(await $.env.get('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE')) || NATIVE_FROM * 100
    // In a terminal a resumed conversation is not there yet at `session.start`, and this comes before the first `turn.step`.
    if (e.agentId === undefined) await follow($, state)
    const loop = loopOf(state, e.agentId ?? 'main', await windowOf($, e.agentId))
    if (e.agentId === undefined && !loop.tokens) loop.tokens = await estimate($)
    const native = async (): Promise<Awaited<ReturnType<typeof next>>> => {
      const done = await next(e)
      if (done.messages) {
        loop.isRebasing = true
        state.saved[e.agentId ?? 'main'] = { line: loop.line, isRebasing: true }
        await saveCounters($, state.saved)
      }
      return done
    }
    const asked = e.trigger === 'manual' && e.agentId === undefined && e.instructions === MARK ? (request ?? { said: '' }) : undefined
    if (!asked && e.instructions?.startsWith(MARK)) return { skip: `this was the leftover of /${COMMAND}; run that again, or /compact for a summary` }
    if (e.trigger !== 'auto' && !asked) return native()
    const isPlan = (await engineMode($)) === 'plan'
    if (asked && isPlan) {
      asked.said = 'Context unchanged: no edits in plan mode'
      return { skip: 'no context edits in plan mode' }
    }
    const share = shareOf(loop, isPlan)
    const isAtLimit = share >= NATIVE_FROM * 100 && fired >= NATIVE_FROM * 100
    const isNearLimit = !asked && (isAtLimit || loop.tokens >= NATIVE_FROM * loop.window)
    if (!asked) {
      // The threshold stands at the lowest line of all conversations: below its own, this one goes by its last known size.
      if (share > fired && loop.tokens < loop.line) return isNearLimit ? native() : { skip: 'not grown enough for an edit yet' }
      if (loop.isRebasing || isPlan) return isNearLimit ? native() : { skip: 'context edits wait' }
    }

    const place = e.agentId ?? 'main'
    await update($, progress, (p) => ({ attempts: { ...p.attempts, [place]: 1 }, of: attempts }))
    let outcome: Outcome
    try {
      outcome = await editContext($, e.messages, e.agentId, loop, jobs, abandoned, attempts, next.signal)
    } catch (error) {
      outcome = { why: error instanceof Error ? error.message : String(error), isError: true }
    } finally {
      await update($, progress, (p) => ({ ...p, attempts: Object.fromEntries(Object.entries(p.attempts).filter(([key]) => key !== place)) }))
    }
    if (next.signal.aborted) outcome = { why: CANCELLED, isError: false }
    loop.edits++
    if (outcome.rows) {
      loop.isRebasing = true
      state.saved[e.agentId ?? 'main'] = { line: loop.line, isRebasing: true }
      await saveCounters($, state.saved)
      if (asked) asked.said = 'Context edited'
      // Once the edited rows stand, so that the line comes after them.
      $.session.waitUntil(new Promise<void>((resolve) => void $.clock.after(300, () => void tell($, outcome.why, e.agentId).then(resolve, () => resolve()))), { label: 'context edit notice' })
      return { messages: outcome.rows, ...(loop.tokens ? { tokensBefore: loop.tokens } : {}) }
    }
    if (asked) {
      asked.said = outcome.isError ? `Context edit failed, context unchanged: ${outcome.why}` : `Context unchanged: ${outcome.why}`
      return { skip: outcome.why }
    }
    loop.line = Math.min(loop.tokens + every, NATIVE_FROM * loop.window)
    state.saved[e.agentId ?? 'main'] = { line: loop.line, isRebasing: false }
    await saveCounters($, state.saved)
    await moveThreshold($, loops)
    $.ui.toast(outcome.isError ? `Context edit failed, context unchanged: ${outcome.why}` : `Context unchanged: ${outcome.why}`)
    return isNearLimit ? native() : { skip: outcome.why }
  }).catch(($, e, next) => {
    const loop = loops.get(e.agentId ?? 'main')
    if (e.instructions?.startsWith(MARK)) return { skip: 'the context-fork plugin failed; context unchanged' }
    // Near the limit a compaction must happen, whatever went wrong here.
    return next.called || !loop || loop.tokens >= NATIVE_FROM * loop.window ? next(e) : { skip: 'the context-fork plugin failed; context unchanged' }
  })

  on('tool.call', { tool: TOOL }, async ($, e, next) => {
    // Only this mod's own call has a job waiting.
    const job = [...jobs].find((j) => j.path.includes(`/${String((e as { job?: unknown }).job)}/`))
    if (!job) return next(e)
    const until = (await $.clock.now()) + next.budget.ms * 0.6
    while (!job.isDone && !job.isCancelled && (await $.clock.now()) < until) await $.clock.sleep(POLL_MS)
    return { result: 'waited' }
  })

  on('tool.call', async ($, e, next) => {
    if (e.agentId === undefined || e.tool === TOOL || !(jobs.size || abandoned.size) || !(await isOurFork($, e.agentId, jobs))) return next(e)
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

  on('ui.render', { plugin: 'context-fork', component: 'edited' }, ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    return h(Box, null, h(Text, { dimColor: true, wrap: 'wrap' }, `✂ ${e.props.text}`)) as RenderElement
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
