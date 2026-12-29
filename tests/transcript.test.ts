import { expect, test } from 'claude-code/testing'
import { attachments, build, check, pictures, render, serialize, type ApiMessage, type Entry } from '../src/transcript'

const row = (role: 'user' | 'assistant', text: string, more: object = {}) => ({ role, text, toolUses: [], handle: `h-${role}-${text}-${JSON.stringify(more).length}`, ...more }) as any
const call = (id: string, input: object = { path: id }) => row('assistant', '', { toolUses: [{ tool_use_id: id, tool: 'Read', input }], handle: `call-${id}` })
const result = (id: string, text: string) => row('user', '', { toolResults: [{ tool_use_id: id, text, isError: false }], handle: `result-${id}` })
const thinking = (n: number) => row('assistant', '', { handle: `think-${n}` })
const LONG = 'x'.repeat(4000)
const ROWS = [row('user', 'do it'), thinking(1), call('a'), result('a', LONG), thinking(2), row('assistant', 'both now'), call('b'), result('b', LONG), call('c'), result('c', ''), row('assistant', 'done')]
const API: ApiMessage[] = [
  { role: 'user', content: [{ type: 'text', text: 'do it' }] },
  { role: 'assistant', content: [{ type: 'thinking' }, { type: 'tool_use', id: 'a' }] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content: `${LONG}\n\n<system-reminder>\nThe user sent a new message while you were working:\nuse tabs\n</system-reminder>` }, { type: 'text', text: '<system-reminder>\n5 tokens left\n</system-reminder>' }] },
  { role: 'assistant', content: [{ type: 'thinking' }, { type: 'text', text: 'both now' }, { type: 'tool_use', id: 'b' }, { type: 'tool_use', id: 'c' }] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'b', content: LONG }, { type: 'tool_result', tool_use_id: 'c', content: [{ type: 'image', source: { data: 'QUJD', media_type: 'image/png' } }] }, { type: 'text', text: 'Base directory for this skill: /s\nrule' }] },
]
const doc = () => render(ROWS, API, new Map([['c', ['/tmp/c.png']]]))
const edit = (f: (x: Entry[]) => Entry[]) => { const d = doc(); return { d, text: serialize(f(JSON.parse(d.text))) } }
const ids = (rows: any[]) => rows.map((m) => m.handle ?? m.text.split('\n').at(-1)!.slice(0, 20) ?? 'built')
const problems = (f: (x: Entry[]) => Entry[]) => { const { d, text } = edit(f); const r = check(text, d); return r.ok ? [] : r.problems }

test('the file shows attached text and image paths, and hides thinking', async () => {
  const d = doc()
  expect(d.entries.length).toBe(9)
  expect(d.entries[2]!.tool_results![0]!.attached!.includes('use tabs')).toBe(true)
  expect(d.entries[2]!.tool_results![0]!.attached!.includes('tokens left')).toBe(false)
  expect(d.entries[7]!.tool_results![0]!.images).toEqual(['/tmp/c.png'])
  expect(attachments(API, ROWS).get('c')!.includes('rule')).toBe(true)
  expect(pictures(API)).toEqual([{ id: 'c', base64: 'QUJD', extension: 'png' }])
})

test('an untouched file is valid and hands every row back', async () => {
  const { d, text } = edit((x) => x)
  const r = check(text, d)
  expect(r.ok && r.isUnchanged).toBe(true)
  expect(build(d.entries, d, '/o').filter((m) => m.handle).length).toBe(ROWS.length)
})

test('a shortened result is the only row rebuilt, with its attached text', async () => {
  const { d, text } = edit((x) => { x[2]!.tool_results![0]!.text = 'stub'; return x })
  const r = check(text, d)
  expect(r.ok).toBe(true)
  if (!r.ok) return
  const rows = build(r.entries, d, '/o')
  const changed = rows.filter((m) => !m.handle)
  expect(changed.length).toBe(2)
  expect(changed[0]!.text.includes('/o')).toBe(true)
  expect(changed[1]!.toolResults![0]!.text.startsWith('stub\n\n<system-reminder>')).toBe(true)
  // The archive note stands ahead of the response whose result changed, thinking included.
  expect(ids(rows).slice(0, 5).map((x) => x.slice(0, 6))).toEqual([ROWS[0].handle.slice(0, 6), ids(rows)[1]!.slice(0, 6), 'think-', 'call-a', ids(rows)[4]!.slice(0, 6)])
})

test('a note inside a parallel batch goes ahead of the whole response', async () => {
  const { d, text } = edit((x) => { x[5]!.tool_results![0]!.text = 'stub'; x.splice(6, 0, { id: 'note1', role: 'note', text: 'finding' }); return x })
  const r = check(text, d)
  if (!r.ok) throw new Error(r.problems.join())
  const rows = build(r.entries, d, '/o')
  const at = rows.findIndex((m) => m.text.endsWith('finding'))
  expect(rows[at + 1]!.handle).toBe('think-2')
  expect(rows[at - 1]!.text.includes('/o')).toBe(true)
})

test('a changed image result names the saved file', async () => {
  const { d, text } = edit((x) => { x[7]!.tool_results![0]!.text = 'a chart, all green'; x[2]!.tool_results![0]!.text = 's'; return x })
  const r = check(text, d)
  if (!r.ok) throw new Error(r.problems.join())
  expect(build(r.entries, d, '/o').find((m) => m.toolResults?.[0]?.tool_use_id === 'c')!.toolResults![0]!.text.includes('/tmp/c.png')).toBe(true)
})

test('user messages may be changed or deleted', async () => {
  expect(problems((x) => x.slice(1))).toEqual([])
  const { d, text } = edit((x) => x.slice(1))
  const r = check(text, d)
  if (r.ok) expect(build(r.entries, d, '/o')[0]!.role).toBe('user')
})

test('each structural fault is named', async () => {
  const d = doc()
  const said = (text: string) => { const r = check(text, d); return r.ok ? 'ok' : r.problems.join(' | ') }
  expect(said('[{]')).toMatch(/not valid JSON/)
  expect(said('{}')).toMatch(/one JSON array/)
  expect(problems((x) => [x[1]!, x[0]!, ...x.slice(2)]).join()).toMatch(/out of order/)
  expect(problems((x) => x.filter((y) => y.id !== 'm2')).join()).toMatch(/lost its call/)
  expect(problems((x) => x.filter((y) => y.id !== 'm3')).join()).toMatch(/lost its result/)
  expect(problems((x) => [...x, x[0]!]).join()).toMatch(/twice/)
  expect(problems((x) => [...x, { id: 'z', role: 'user', text: 'hi' }]).join()).toMatch(/no such message/)
  expect(problems((x) => { x[2]!.tool_results![0]!.text = ' '; return x }).join()).toMatch(/no text/)
  expect(problems((x) => { (x[0] as any).summary = 1; return x }).join()).toMatch(/unknown field/)
  expect(problems((x) => { x[0]!.role = 'assistant'; return x }).join()).toMatch(/role was/)
  expect(problems((x) => { x[0]!.text = LONG; return x }).join()).toMatch(/not smaller/)
  expect(problems((x) => { x[1]!.tool_calls![0]!.tool = 'Bash'; return x }).join()).toMatch(/was not in this message/)
  expect(problems(() => [{ id: 'n', role: 'note', text: 'all gone' }]).join()).toMatch(/no message/)
})
