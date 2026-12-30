import { expect, test } from 'claude-code/testing'
import { lineDue, messageText, notEditedText, sizeText, warningText } from '../src/reminder'

/** The lines that come while a conversation grows from `base`, its size at the start or after an edit: sizes in thousands, the warning with a "!". */
function lines(window: number, base: number): string[] {
  const at: string[] = []
  for (let tokens = base; tokens < window; tokens += 1000) {
    const due = lineDue({ tokens, window }, base)
    if (!due) continue
    at.push(`${tokens / 1000}${due === 'warning' ? '!' : ''}`)
    base = tokens
  }
  return at
}

test('the size after every 16k of growth, and one warning 32k before the cut', async () => {
  expect(lines(167_000, 33_000)).toEqual(['49', '65', '81', '97', '113', '129', '135!'])
  expect(lines(95_000, 33_000)).toEqual(['49', '63!'])
  expect(lines(67_000, 33_000)).toEqual(['35!'])
})

test('after an edit the growth counts from the new size', async () => {
  expect(lines(167_000, 90_000)).toEqual(['106', '122', '135!'])
})

test('the first request of a session brings its size, one step past everything only the warning', async () => {
  expect(lineDue({ tokens: 33_000, window: 367_000 }, 0)).toBe('size')
  expect(lineDue({ tokens: 80_000, window: 95_000 }, 33_000)).toBe('warning')
  expect(lineDue({ tokens: 94_000, window: 95_000 }, 65_000)).toBe(undefined)
})

test('the size line states facts, the warning asks for a call', async () => {
  expect(sizeText({ tokens: 175_000, window: 367_000 })).toBe('Context: 175k tokens; at 367k it is cut automatically.')
  expect(warningText({ tokens: 92_000, window: 108_000 }).startsWith('Your context holds 92k tokens, 85% of what fits; after about 16k more')).toBe(true)
  expect(messageText({ tokens: 100_000, window: 108_000 }, 'x').includes('not from the user: your context holds 100k')).toBe(true)
})

test('Claude is told when nothing was edited, and whether that comes again by itself', async () => {
  expect(notEditedText('it was stopped', true).includes('not edited: it was stopped. The edit starts again by itself')).toBe(true)
  expect(notEditedText('it was stopped', false).includes('starts again')).toBe(false)
})
