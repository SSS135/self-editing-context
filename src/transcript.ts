// The transcript file a fork edits: rendering, checking, and turning it back into rows.
// Pure functions, no engine calls.
//
// Rows the fork leaves alone go back with their engine `handle`: they keep images, thinking and
// the text the engine attached to them. A row it changes is rebuilt from text and loses those,
// so attached text and image paths are shown in the file and written into the rebuilt row.
import type { SessionMessage } from 'claude-code'

export type ApiMessage = { role: string; content: { type: string; [field: string]: unknown }[] }
type Result = { id: string; error?: true; text: string; attached?: string; images?: string[] }
export type Entry = {
  id: string
  role: 'user' | 'assistant' | 'note'
  /** The line Claude Code shows in place of text Claude wrote between tool calls; it is stored as thinking. */
  summary?: true
  text?: string
  images?: string[]
  tool_calls?: { id: string; tool: string; input: Record<string, unknown> }[]
  tool_results?: Result[]
}
type Row = SessionMessage
/** `hidden`: rows with nothing to show (thinking), which live and die with the entry they precede. */
export type Doc = { entries: Entry[]; rows: Row[]; hidden: Row[][]; tail: Row[]; groups: string[]; text: string }

export const NOTE_PREFIX = '[Context note, written while editing this context; not a message from the user]'
const ATTACHED = /The user sent a new message while you were working|<task-notification>|^\s*Base directory for this skill:/

const textOf = (content: unknown): string =>
  typeof content === 'string' ? content : Array.isArray(content) ? content.filter((b) => b?.type === 'text').map((b) => String(b.text ?? '')).join('\n') : ''

/** What the engine attached to each tool result and the model still needs: typed messages, task reports, skills. */
export function attachments(api: readonly ApiMessage[], rows: readonly Row[]): Map<string, string> {
  const own = new Map(rows.flatMap((m) => (m.toolResults ?? []).map((r) => [r.tool_use_id, r.text] as const)))
  const out = new Map<string, string>()
  for (const m of api) {
    if (m.role !== 'user') continue
    let last: string | undefined
    for (const b of m.content) {
      let extra = ''
      if (b.type === 'tool_result') {
        last = String(b.tool_use_id)
        const all = textOf(b.content)
        const said = own.get(last) ?? ''
        extra = all.startsWith(said) ? all.slice(said.length) : ''
      } else if (b.type === 'text' && last) extra = String(b.text ?? '')
      if (!last || !extra) continue
      const parts = ATTACHED.test(extra) && !extra.includes('<system-reminder>') ? [extra] : (extra.match(/<system-reminder>[\s\S]*?<\/system-reminder>/g) ?? []).filter((x) => ATTACHED.test(x))
      if (parts.length) out.set(last, [out.get(last), ...parts].filter(Boolean).join('\n').trim())
    }
  }
  return out
}

/** `of`: the id of the call that returned it, or `text:` and the user's message it was pasted into. */
export type Picture = { of: string; base64: string; extension: string }
/** Images in tool results, in the user's messages, and in messages typed while a tool ran. */
export function pictures(api: readonly ApiMessage[], rows: readonly Row[]): Picture[] {
  const typed = new Set(rows.flatMap((m) => (m.role === 'user' && m.text && !m.toolResults?.length ? [m.text] : [])))
  const out: Picture[] = []
  const add = (of: string | undefined, block: unknown): void => {
    const x = block as { type?: string; source?: { data?: unknown; media_type?: unknown } } | undefined
    if (of !== undefined && x?.type === 'image' && typeof x.source?.data === 'string') out.push({ of, base64: x.source.data, extension: String(x.source.media_type ?? 'image/png').split('/')[1]! })
  }
  for (const m of api) {
    if (m.role !== 'user') continue
    let of: string | undefined
    for (const b of m.content) {
      if (b.type === 'tool_result') {
        of = String(b.tool_use_id)
        if (Array.isArray(b.content)) for (const x of b.content) add(of, x)
      } else if (b.type === 'text' && typed.has(String(b.text))) of = `text:${String(b.text)}`
      else add(of, b)
    }
  }
  return out
}

/** Such a line is a thinking block whose signature names it; without that name it stays hidden like all thinking. */
function isSummary(b: { [field: string]: unknown }): boolean {
  if (b.type !== 'thinking' || typeof b.thinking !== 'string' || !b.thinking.trim() || typeof b.signature !== 'string') return false
  try {
    return atob(b.signature.slice(0, 80)).includes('narration')
  } catch {
    return false
  }
}

/** The thinking blocks ahead of each text and call, in order: the summary line, or nothing for real thinking. The rows show both as empty. */
function thinkingAhead(api: readonly ApiMessage[]): (m: Row) => (string | undefined)[] {
  const ahead = new Map<string, (string | undefined)[][]>()
  for (const m of api) {
    if (m.role !== 'assistant') continue
    let blocks: (string | undefined)[] = []
    for (const b of m.content) {
      if (b.type === 'thinking' || b.type === 'redacted_thinking') blocks.push(isSummary(b) ? String(b.thinking).trim() : undefined)
      else {
        const key = b.type === 'tool_use' ? String(b.id) : `text:${String(b.text)}`
        ahead.set(key, [...(ahead.get(key) ?? []), blocks])
        blocks = []
      }
    }
  }
  return (m) => ahead.get(m.toolUses[0]?.tool_use_id ?? `text:${m.text}`)?.shift() ?? []
}

const isEmpty = (m: Row): boolean => !m.text.trim() && !m.toolUses.length && !m.toolResults?.length

export function render(all: readonly Row[], api: readonly ApiMessage[], images: ReadonlyMap<string, string[]>): Doc {
  const attached = attachments(api, all)
  const ahead = thinkingAhead(api)
  const summaries = new Map<Row, string>()
  const rows: Row[] = []
  const hidden: Row[][] = []
  let waiting: Row[] = []
  for (const m of all) {
    if (isEmpty(m)) {
      waiting.push(m)
      continue
    }
    const blocks = m.role === 'assistant' ? ahead(m) : []
    if (blocks.length === waiting.length) {
      const empty = waiting
      waiting = []
      blocks.forEach((said, i) => {
        if (said === undefined) return void waiting.push(empty[i]!)
        summaries.set(empty[i]!, said)
        rows.push(empty[i]!)
        hidden.push(waiting)
        waiting = []
      })
    }
    rows.push(m)
    hidden.push(waiting)
    waiting = []
  }
  const entries = rows.map((m, i): Entry => ({
    id: `m${i + 1}`,
    role: m.role,
    ...(summaries.has(m) ? { summary: true as const, text: summaries.get(m)! } : m.text ? { text: m.text } : {}),
    ...(m.role === 'user' && !m.toolResults?.length && images.has(`text:${m.text}`) ? { images: images.get(`text:${m.text}`)! } : {}),
    ...(m.toolUses.length ? { tool_calls: m.toolUses.map((t) => ({ id: t.tool_use_id, tool: t.tool, input: t.input })) } : {}),
    ...(m.toolResults?.length
      ? { tool_results: m.toolResults.map((r) => ({
          id: r.tool_use_id,
          ...(r.isError ? { error: true as const } : {}),
          text: r.text,
          ...(attached.has(r.tool_use_id) ? { attached: attached.get(r.tool_use_id)! } : {}),
          ...(images.has(r.tool_use_id) ? { images: images.get(r.tool_use_id)! } : {}),
        })) }
      : {}),
  }))
  return { entries, rows, hidden, tail: waiting, groups: groupsOf(entries, api), text: serialize(entries) }
}

/** One response of the model and its results form a group; no note may go inside one. */
function groupsOf(entries: readonly Entry[], api: readonly ApiMessage[]): string[] {
  const batch = new Map<string, string>()
  api.forEach((m, i) => {
    if (m.role === 'assistant') for (const b of m.content) if (b.type === 'tool_use') batch.set(String(b.id), `r${i}`)
  })
  const of = (x: Entry): string | undefined => {
    const id = x.tool_calls?.[0]?.id ?? x.tool_results?.[0]?.id
    return id === undefined ? undefined : (batch.get(id) ?? id)
  }
  const out: string[] = []
  for (let i = entries.length - 1; i >= 0; i--) {
    const x = entries[i]!
    // Text and summary lines go with the call or text they precede.
    out[i] = of(x) ?? (x.role === 'assistant' && entries[i + 1]?.role === 'assistant' ? out[i + 1]! : x.id)
  }
  return out
}

/** One message per line, so a line number names a message. */
export const serialize = (entries: readonly Entry[]): string => `[\n${entries.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`
export const size = (entries: readonly Entry[]): number => entries.reduce((n, x) => n + JSON.stringify(x).length, 0)

/** Key order does not matter when two values are compared. */
function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join(',')}]`
  if (x && typeof x === 'object') return `{${Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`
  return JSON.stringify(x) ?? 'null'
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const isOptional = (x: unknown, type: 'string' | 'boolean'): boolean => x === undefined || typeof x === type
const isPaths = (x: unknown): boolean => x === undefined || (Array.isArray(x) && x.every((p) => typeof p === 'string'))
const MAX_PROBLEMS = 12

export type Checked = { ok: true; entries: Entry[]; isUnchanged: boolean } | { ok: false; problems: string[] }

const unknownKeys = (x: Record<string, unknown>, known: readonly string[], at: string): string[] => Object.keys(x).filter((k) => !known.includes(k)).map((k) => `${at}: unknown field "${k}"`)

function shapeProblems(x: unknown, at: string): string[] {
  if (!isRecord(x)) return [`${at}: not an object`]
  const out = unknownKeys(x, ['id', 'role', 'summary', 'text', 'images', 'tool_calls', 'tool_results'], at)
  if (typeof x.id !== 'string' || !x.id) out.push(`${at}: "id" must be a string`)
  if (x.role !== 'user' && x.role !== 'assistant' && x.role !== 'note') out.push(`${at}: "role" must be user, assistant or note`)
  if (!isOptional(x.text, 'string')) out.push(`${at}: "text" must be a string`)
  if (!isOptional(x.summary, 'boolean')) out.push(`${at}: "summary" must be true or left out`)
  if (!isPaths(x.images)) out.push(`${at}: "images" must be a list of paths`)
  if (x.tool_calls !== undefined) {
    if (!Array.isArray(x.tool_calls)) out.push(`${at}: "tool_calls" must be a list`)
    else for (const c of x.tool_calls) {
      if (!isRecord(c) || typeof c.id !== 'string' || typeof c.tool !== 'string' || !isRecord(c.input)) out.push(`${at}: a tool call must be { id, tool, input }, with "input" an object`)
      else out.push(...unknownKeys(c, ['id', 'tool', 'input'], at))
    }
  }
  if (x.tool_results !== undefined) {
    if (!Array.isArray(x.tool_results)) out.push(`${at}: "tool_results" must be a list`)
    else for (const r of x.tool_results) {
      if (!isRecord(r) || typeof r.id !== 'string' || typeof r.text !== 'string' || !isOptional(r.error, 'boolean') || !isOptional(r.attached, 'string') || !isPaths(r.images)) out.push(`${at}: a tool result must be { id, text } with optional "error", "attached" and "images"`)
      else out.push(...unknownKeys(r, ['id', 'error', 'text', 'attached', 'images'], at))
    }
  }
  return out
}

/** Structure only: whether the right things were removed is the fork's judgement. */
export function check(text: string, doc: Doc): Checked {
  let raw: unknown
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    return { ok: false, problems: [`not valid JSON: ${error instanceof Error ? error.message : String(error)}`] }
  }
  if (!Array.isArray(raw)) return { ok: false, problems: ['the file must hold one JSON array of messages'] }
  const shape = raw.flatMap((x, i) => shapeProblems(x, isRecord(x) && typeof x.id === 'string' ? x.id : `item ${i + 1}`))
  if (shape.length) return { ok: false, problems: shape.slice(0, MAX_PROBLEMS) }
  const entries = raw as Entry[]

  const problems: string[] = []
  const position = new Map(doc.entries.map((x, i) => [x.id, i]))
  const seen = new Set<string>()
  let last = -1
  for (const x of entries) {
    if (seen.has(x.id)) problems.push(`${x.id}: appears twice`)
    seen.add(x.id)
    const at = position.get(x.id)
    if (x.role === 'note') {
      if (at !== undefined) problems.push(`${x.id}: a note needs an id of its own, such as "note1"`)
      if (!x.text?.trim() || x.images || x.tool_calls || x.tool_results) problems.push(`${x.id}: a note holds non-empty "text" and nothing else`)
      continue
    }
    if (at === undefined) {
      problems.push(`${x.id}: no such message in the original; to add text use role "note"`)
      continue
    }
    if (at < last) problems.push(`${x.id}: out of order; messages keep their original order`)
    last = Math.max(last, at)
    const was = doc.entries[at]!
    if (x.role !== was.role) problems.push(`${x.id}: role was "${was.role}"`)
    if (!x.text?.trim() && !x.tool_calls?.length && !x.tool_results?.length) problems.push(`${x.id}: is empty; delete the whole message instead`)
    const calls = new Map((was.tool_calls ?? []).map((c) => [c.id, c.tool]))
    for (const c of x.tool_calls ?? []) if (calls.get(c.id) !== c.tool) problems.push(`${x.id}: tool call ${c.id} (${c.tool}) was not in this message`)
    const results = new Map((was.tool_results ?? []).map((r) => [r.id, r]))
    for (const r of x.tool_results ?? []) {
      const old = results.get(r.id)
      if (!old) problems.push(`${x.id}: tool result ${r.id} was not in this message`)
      else if (Boolean(old.error) !== Boolean(r.error)) problems.push(`${x.id}: "error" of tool result ${r.id} was changed`)
      else if (!r.text.trim() && canonical(r) !== canonical(old)) problems.push(`${x.id}: tool result ${r.id} was changed and has no text; leave a short stub saying what it held`)
    }
  }
  problems.push(...pairProblems(entries, doc))
  if (!entries.some((x) => x.role !== 'note')) problems.push('no message of the conversation is left')
  const isUnchanged = canonical(entries) === canonical(doc.entries)
  if (!problems.length && !isUnchanged && size(entries) >= size(doc.entries)) problems.push('the conversation is not smaller than before')
  return problems.length ? { ok: false, problems: problems.slice(0, MAX_PROBLEMS) } : { ok: true, entries, isUnchanged }
}

/** The API's rule: no result without its call, and no answered call without its result. */
function pairProblems(entries: readonly Entry[], doc: Doc): string[] {
  const ids = (list: readonly Entry[]) => ({
    calls: new Map(list.flatMap((x) => (x.tool_calls ?? []).map((c) => [c.id, x.id] as const))),
    results: new Map(list.flatMap((x) => (x.tool_results ?? []).map((r) => [r.id, x.id] as const))),
  })
  const was = ids(doc.entries)
  const now = ids(entries)
  const out: string[] = []
  for (const [id, at] of now.calls) if (was.results.has(id) && !now.results.has(id)) out.push(`${at}: tool call ${id} has lost its result; delete or keep both`)
  for (const [id, at] of now.results) if (was.calls.has(id) && !now.calls.has(id)) out.push(`${at}: tool result ${id} has lost its call; delete or keep both`)
  return out
}

/** What a question round looks like as text: a head line, then one line per question. The chat draws it as Claude Code draws the round itself (hooks/register.ts). */
export const QUESTIONS = /^(Answered Claude's questions|Claude asked):\n· /
type Round = { questions?: { question?: string; options?: { label?: string }[] }[]; answers?: Record<string, string>; annotations?: Record<string, { notes?: string }>; afkTimeoutMs?: number }

export function questionText(record: unknown): string | undefined {
  const { questions, answers = {}, annotations = {}, afkTimeoutMs } = (isRecord(record) ? record : {}) as Round
  if (!Array.isArray(questions) || !questions.length) return undefined
  const line = (s: unknown): string => String(s ?? '').replace(/\s+/g, ' ').trim()
  return [
    Object.keys(answers).length ? "Answered Claude's questions:" : 'Claude asked:',
    ...questions.map((q) => {
      const answer = answers[q.question ?? '']
      const notes = annotations[q.question ?? '']?.notes
      return `· ${line(q.question)}${answer === undefined ? ` (${(q.options ?? []).map((o) => line(o.label)).join(' / ')})` : ` → ${line(answer)}`}${notes ? ` (notes: ${line(notes)})` : ''}`
    }),
    ...(afkTimeoutMs ? [`No response after ${Math.round(afkTimeoutMs / 60_000)}m · continued without an answer`] : []),
  ].join('\n')
}

/**
 * Behind an edit the chat leaves out every call it has drawn before, and a round's own drawing needs a record that a
 * changed row loses. So each round goes back with its text beside the call. Answers the entries to use, by id.
 */
function withQuestions(entries: readonly Entry[], doc: Doc): Map<string, Entry> {
  const records = new Map(doc.rows.flatMap((m) => (m.toolResults ?? []).map((r) => [r.tool_use_id, questionText(r.result)] as const)))
  const out = new Map<string, Entry>()
  const written = new Set<string>()
  for (const x of entries) {
    const calls = (x.tool_calls ?? []).filter((c) => c.tool === 'AskUserQuestion' && records.get(c.id))
    for (const c of calls) written.add(c.id)
    if (calls.length) out.set(x.id, { ...x, text: [x.text, ...calls.map((c) => records.get(c.id))].filter(Boolean).join('\n\n') })
    // The result is rebuilt too, or a resumed session would draw the round twice.
    else if (x.tool_results?.some((r) => written.has(r.id))) out.set(x.id, x)
  }
  return out
}

/** The rows the engine is handed. */
export function build(edited: readonly Entry[], doc: Doc, archive: string): Row[] {
  const rounds = withQuestions(edited, doc)
  const entries = edited.map((x) => rounds.get(x.id) ?? x)
  const position = new Map(doc.entries.map((x, i) => [x.id, i]))
  const note = (text: string): Row => ({ role: 'user', text: `${NOTE_PREFIX}\n${text}`, toolUses: [] })
  const merged = splitResponses(entries, doc, position)
  // The API drops thinking behind the first change, summary lines with it: from there on they go back as text.
  const same = entries.findIndex((x, i) => rounds.has(x.id) || canonical(x) !== canonical(doc.entries[i]))
  const untouched = same < 0 ? entries.length : same
  const isTouched = (at: number): boolean => doc.groups.lastIndexOf(doc.groups[at]!) >= untouched
  const out: Row[] = []
  let group: string | undefined
  let groupStart = 0
  let notes: Row[] = []
  let isMarked = false
  let expected = 0
  const mark = (): void => {
    if (isMarked) return
    isMarked = true
    notes.unshift(note(`Parts of this conversation from here on were removed or shortened to free context. The full text is in ${archive} (JSON, one message per line). Search it when a detail is missing.`))
  }
  for (const x of entries) {
    const at = position.get(x.id)
    if (at === undefined) {
      mark()
      notes.push(note(x.text ?? ''))
      continue
    }
    const row = doc.rows[at]!
    const isSame = !rounds.has(x.id) && canonical(x) === canonical(doc.entries[at])
    if ((!isSame && !rounds.has(x.id)) || at !== expected) mark()
    expected = at + 1
    if (doc.groups[at] !== group) {
      group = doc.groups[at]
      groupStart = out.length
    }
    // A note that fell inside a group goes ahead of it.
    if (notes.length) {
      out.splice(groupStart, 0, ...notes)
      groupStart += notes.length
      notes = []
    }
    const response = x.role === 'assistant' ? merged.get(doc.groups[at]!) : undefined
    if (response) {
      if (response[0] === x) out.push(joined(response))
    } else if (doc.entries[at]!.summary && isTouched(at)) {
      out.splice(groupStart, 0, { role: 'assistant', text: x.text ?? '', toolUses: [] })
      groupStart++
    } else if (isSame) out.push(...doc.hidden[at]!, row)
    else out.push(rebuilt(x, row))
  }
  if (expected !== doc.entries.length) mark()
  out.push(...notes)
  if (expected === doc.entries.length) out.push(...doc.tail)
  // A call row also holds its result's text: keep the two the same.
  const final = new Map(out.flatMap((m) => (m.toolResults ?? []).map((r) => [r.tool_use_id, r.text] as const)))
  return out.map((m) => (!m.handle && m.toolUses.length ? { ...m, toolUses: m.toolUses.map((t) => (final.has(t.tool_use_id) ? { ...t, text: final.get(t.tool_use_id)! } : t)) } : m))
}

/**
 * Responses with several calls of which a row was changed. A changed row no longer belongs to the response it came
 * from, and the engine drops the results of calls so torn apart: these go back as one row.
 */
function splitResponses(entries: readonly Entry[], doc: Doc, position: ReadonlyMap<string, number>): Map<string, Entry[]> {
  const responses = new Map<string, Entry[]>()
  for (const x of entries) {
    const at = position.get(x.id)
    if (at !== undefined && x.role === 'assistant') responses.set(doc.groups[at]!, [...(responses.get(doc.groups[at]!) ?? []), x])
  }
  return new Map([...responses].filter(([, list]) => list.filter((x) => x.tool_calls?.length).length > 1 && list.some((x) => canonical(x) !== canonical(doc.entries[position.get(x.id)!]))))
}

const callsOf = (x: Entry): Row['toolUses'] => (x.tool_calls ?? []).map((c) => ({ tool_use_id: c.id, tool: c.tool, input: c.input }))
const joined = (response: readonly Entry[]): Row => ({ role: 'assistant', text: response.flatMap((x) => (x.text ? [x.text] : [])).join('\n\n'), toolUses: response.flatMap(callsOf) })
const imageLines = (paths: readonly string[] | undefined): string[] => (paths ?? []).map((p) => `[An image was here. It is saved at ${p}; read that file to see it again.]`)

function rebuilt(x: Entry, row: Row): Row {
  return {
    role: row.role,
    text: [x.text, ...imageLines(x.images)].filter(Boolean).join('\n\n'),
    toolUses: callsOf(x),
    ...(x.tool_results
      ? { toolResults: x.tool_results.map((r) => ({
          tool_use_id: r.id,
          isError: Boolean(r.error),
          text: [r.text, r.attached, ...imageLines(r.images)].filter(Boolean).join('\n\n'),
        })) }
      : {}),
  }
}

const LARGEST = 25
export function largest(doc: Doc): string {
  return doc.entries
    .map((x, i) => ({ x, line: i + 2, chars: JSON.stringify(x).length }))
    .sort((a, b) => b.chars - a.chars)
    .slice(0, LARGEST)
    .map(({ x, line, chars }) => {
      const what = x.tool_results ? `tool result${x.tool_results.some((r) => r.images) ? ' with an image' : ''}` : x.tool_calls ? `calls ${x.tool_calls.map((c) => c.tool).join(', ')}` : 'text'
      return `- ${x.id} (line ${line}): ${chars} characters, ${x.role}, ${what}`
    })
    .join('\n')
}

export function forkPrompt(path: string, original: string, doc: Doc): string {
  return `This is the self-editing-context plugin, which the user installed to keep this session's context small. The main session has paused and waits for you. You are a fork of it, and this message is your whole task: clear what is useless out of the session's transcript file. The main session does the user's work itself once you are done, so do not carry on with that work, and change no other file but this one:
${path}

It is a JSON array, one message per line. You already have the conversation in context, so do not read the whole file; go straight to the messages to change. The system prompt, tool definitions, skill lists and project instructions are not in it and stay as they are. An untouched copy is at ${original}

When you stop, the file is checked and becomes the main session's conversation. Rate everything in it from 1 to 10 for how useful it still is, for the open work and for what the user is likely to ask next, and from 1 to 10 for its size. Do this in your head: no tool calls, scripts or lists for the ratings. Then decide by both:
- Useless, of any size: drop it. That goes for finished, outdated and superseded things once their outcome is noted.
- Small and of any use: keep it.
- Medium: keep it if it is useful, rewrite it shorter if it is of little use.
- Large: rewrite it down to the part that is useful, with the exact paths, names and numbers still needed.

Most useful is the chat itself: the user's messages, and what you told the user in reply. The user scrolls back through it, and notes are hidden there, so a reply that lives on only in a note leaves a gap. Keep each answer to a message of the user's as a message of yours, in its place, also one you gave while still working (without the tool calls beside it): a short one whole, a long one shortened to what it answered, proposed or asked. Messages marked "summary" are lines the user saw in place of text you wrote between tool calls: keep the ones that answer the user or report a result. Mere announcements of the next step can go. Then come decisions with their reasons, findings and unfinished work. Least useful are old tool calls, their output and your remarks between them; a long stretch of old work, notes of earlier edits included, can become one short account of where things stand.

Newer is more useful than older: the last exchanges stay nearly as they are, and the further back something lies, the lower you rate it and the shorter it gets.

Rules:
- Your replies are shortened in place. Anything you write anew goes into notes, each on a line of its own: {"id":"note1","role":"note","text":"..."}
- Edit or delete a message the user wrote only if you are absolutely sure it is no longer relevant, or if it is a large paste. The user's rules and wishes stay in their own words. The same holds for user messages inside "attached".
- What the user answered to your questions (AskUserQuestion) belongs to the chat too: keep such a call and its result as long as you would keep an answer of the user's. When the file is taken back, the full questions, the answers and the user's notes are written into the "text" beside the call, so shorten the call's input and its result to what else is still needed. Such a text from an earlier edit begins "Answered Claude's questions:" or "Claude asked:" and is drawn as a list: keep its form, one line per question.
- Leave the newest messages alone. If nothing is useless, leave the file as it is.

Format:
- Valid JSON, original ids, original order. Notes are the only messages you may add.
- A tool call and its result go or stay together. A shortened result keeps some text saying what it held.
- "attached" is text that reached you together with a tool result: messages the user typed while you worked, task reports, a loaded skill. It is lost if you delete it.
- "images" lists saved copies of the images in a result or a user message, or pasted with a message in "attached". To take an image out of the context, change the "text" beside it and keep "images", so its path stays known.

Work with a short script (node or python) that loads the JSON, changes messages by id and writes it back; use Edit for small changes. Keep scripts and their output in the transcript file's own folder. Read and write UTF-8, and run python with -X utf8: the console cannot print every character. Only file tools and the shell are available to you here. ${doc.entries.length} messages, ${size(doc.entries)} characters. The largest:
${largest(doc)}

When the file is ready, reply with one or two plain sentences for the user: what you cut or shortened, and what you kept of it. They are shown at this point of the conversation.`
}

export const fixPrompt = (path: string, problems: readonly string[], attempt: number, of: number): string =>
  `The self-editing-context plugin checked ${path} (attempt ${attempt} of ${of}) and cannot use it yet. Fix this in the file, then stop again:\n${problems.map((p) => `- ${p}`).join('\n')}`
