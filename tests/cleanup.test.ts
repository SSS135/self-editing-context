import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'
import { removeFolder, sweep } from '../src/cleanup'

const DAY = 24 * 60 * 60_000
const NOW = 1_800_000_000_000
const PROJECT = 'c:/home/projects/p'
const TEMP = 'c:/temp/self-editing-context'
const HOUR = 60 * 60_000

/** A disk in memory behind the parts of `$` the cleanup uses: file paths with their age in milliseconds; `link` marks a link. */
function disk(files: Record<string, number | 'link'>, days?: unknown): { $: EngineInterface; left: () => string[] } {
  const left = new Map(Object.entries(files))
  const dirs = new Set(Object.keys(files).flatMap((f) => f.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'))))
  const inside = (path: string): string[] => [...new Set([...left.keys(), ...dirs].filter((f) => f.startsWith(`${path}/`)).map((f) => f.slice(path.length + 1).split('/')[0]!))]
  const kind = (path: string): string => (dirs.has(path) ? 'dir' : left.get(path) === 'link' ? 'other' : 'file')
  const need = (path: string): void => {
    if (!left.has(path) && !dirs.has(path)) throw new Error('ENOENT')
  }
  const $ = {
    settings: { read: async () => days },
    clock: { now: async () => NOW },
    fs: {
      exists: async (path: string) => left.has(path) || dirs.has(path),
      stat: async (path: string) => {
        need(path)
        const age = left.get(path)
        return { kind: kind(path), size: 1, mtimeMs: typeof age === 'number' ? NOW - age : NOW, isLink: age === 'link' }
      },
      list: async (path: string) => {
        need(path)
        return inside(path).map((name) => ({ name, kind: kind(`${path}/${name}`), size: 0, mtimeMs: 0, isLink: left.get(`${path}/${name}`) === 'link' }))
      },
      remove: async (path: string) => {
        need(path)
        if (inside(path).length) throw new Error('ENOTEMPTY')
        left.delete(path)
        dirs.delete(path)
      },
    },
  }
  return { $: $ as unknown as EngineInterface, left: () => [...left.keys()].sort() }
}

test('a folder goes with its subfolders; a link goes, what it leads to and the neighbours stay', async () => {
  const { $, left } = disk({ 't/a/transcript.json': 0, 't/a/scripts/x.py': 0, 't/a/link': 'link', 't/ab/transcript.json': 0, 'elsewhere/kept.txt': 0 })
  await removeFolder($, 't/a')
  expect(left()).toEqual(['elsewhere/kept.txt', 't/ab/transcript.json'])
})

test('originals go with the age of the transcript, never those of this session, a resumed one or another mod', async () => {
  const own = (id: string): string => `${PROJECT}/${id}/self-editing-context/1700000000000/original.json`
  const { $, left } = disk({
    [`${PROJECT}/this.jsonl`]: 90 * DAY, [own('this')]: 90 * DAY,
    [`${PROJECT}/old.jsonl`]: 31 * DAY, [own('old')]: 31 * DAY, [`${PROJECT}/old/subagents/a.jsonl`]: 31 * DAY, [`${PROJECT}/old/context-fork/1/original.json`]: 31 * DAY,
    [`${PROJECT}/resumed.jsonl`]: DAY, [own('resumed')]: 90 * DAY,
    [own('gone')]: 2 * DAY, [`${PROJECT}/gone/self-editing-context/log.jsonl`]: 2 * DAY,
    [own('new')]: HOUR, [`${PROJECT}/new/self-editing-context/log.jsonl`]: HOUR,
  })
  await sweep($, `${PROJECT}/this.jsonl`, TEMP, 'this')
  expect(left()).toEqual([
    `${PROJECT}/this.jsonl`, own('this'), `${PROJECT}/old.jsonl`, `${PROJECT}/old/subagents/a.jsonl`, `${PROJECT}/old/context-fork/1/original.json`,
    `${PROJECT}/resumed.jsonl`, own('resumed'), own('new'), `${PROJECT}/new/self-editing-context/log.jsonl`,
  ].sort())
})

test('cleanupPeriodDays counts', async () => {
  const file = `${PROJECT}/old/self-editing-context/1/original.json`
  const { $, left } = disk({ [`${PROJECT}/old.jsonl`]: 31 * DAY, [file]: 31 * DAY }, 60)
  await sweep($, `${PROJECT}/this.jsonl`, TEMP, 'this')
  expect(left()).toContain(file)
})

test('a value that is no number of days deletes nothing', async () => {
  const file = `${PROJECT}/old/self-editing-context/1/original.json`
  const { $, left } = disk({ [`${PROJECT}/old.jsonl`]: 900 * DAY, [file]: 900 * DAY }, 'never')
  await sweep($, `${PROJECT}/this.jsonl`, TEMP, 'this')
  expect(left()).toContain(file)
})

test('working copies a crash left go after a day, a running edit and unknown folders stay', async () => {
  const running = `${TEMP}/agent-${NOW - HOUR}/transcript.json`
  const { $, left } = disk({ [`${TEMP}/${NOW - 2 * DAY}/transcript.json`]: 2 * DAY, [`${TEMP}/a1-${NOW - 2 * DAY}/transcript.json`]: 2 * DAY, [running]: HOUR, [`${TEMP}/mine/notes.txt`]: 90 * DAY })
  await sweep($, undefined, TEMP, 'this')
  expect(left()).toEqual([running, `${TEMP}/mine/notes.txt`].sort())
})
