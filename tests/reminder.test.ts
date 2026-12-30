import { expect, test } from 'claude-code/testing'
import { isDue, messageText, notEditedText, stepText } from '../src/reminder'

/** The sizes at which reminders come while a conversation grows from `base`, its size at the start or after an edit. */
function reminders(window: number, base = 33_000): number[] {
  const at: number[] = []
  for (let tokens = base; tokens < window; tokens += 1000) {
    if (!isDue({ tokens, window }, base, 0.6)) continue
    at.push(tokens / 1000)
    base = tokens
  }
  return at
}

test('at 60% and 32k before the summary', async () => {
  expect(reminders(367_000)).toEqual([221, 335])
  expect(reminders(167_000)).toEqual([101, 135])
  expect(reminders(95_000)).toEqual([57, 63])
})

test('in a small window only the second one', async () => {
  expect(reminders(67_000)).toEqual([35])
})

test('one step past both sizes brings one reminder', async () => {
  expect(isDue({ tokens: 80_000, window: 95_000 }, 33_000, 0.6)).toBe(true)
  expect(isDue({ tokens: 81_000, window: 95_000 }, 80_000, 0.6)).toBe(false)
})

test('after an edit only the sizes above the new one come', async () => {
  expect(reminders(95_000, 45_000)).toEqual([57, 63])
  expect(reminders(95_000, 60_000)).toEqual([63])
})

test('the texts name size and room, and are clearer when the context is nearly full', async () => {
  const mild = stepText({ tokens: 70_000, window: 108_000 })
  expect(mild.includes('70k tokens, 65% of what fits; after about 38k more')).toBe(true)
  expect(mild.includes('If much of it')).toBe(true)
  expect(stepText({ tokens: 92_000, window: 108_000 }).includes('now, unless you are about to finish')).toBe(true)
  expect(messageText({ tokens: 70_000, window: 108_000 }, 'x').includes('If the message starts something')).toBe(true)
  expect(messageText({ tokens: 100_000, window: 108_000 }, 'x').includes('unless the message needs only a few steps')).toBe(true)
})

test('Claude is told when nothing was edited, and whether that comes again by itself', async () => {
  expect(notEditedText('it was stopped', true).includes('not edited: it was stopped. The edit starts again by itself')).toBe(true)
  expect(notEditedText('it was stopped', false).includes('starts again')).toBe(false)
})
