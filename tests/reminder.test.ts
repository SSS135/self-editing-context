import { expect, test } from 'claude-code/testing'
import { isDue, messageText, stepText } from '../src/reminder'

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

test('at 60%, then at 85% or with 32k left, whichever is later', async () => {
  expect(reminders(380_000)).toEqual([228, 348])
  expect(reminders(180_000)).toEqual([108, 153])
  expect(reminders(108_000)).toEqual([65, 92])
  expect(reminders(80_000)).toEqual([48, 68])
})

test('one step past both sizes brings one reminder', async () => {
  expect(isDue({ tokens: 100_000, window: 108_000 }, 33_000, 0.6)).toBe(true)
  expect(isDue({ tokens: 101_000, window: 108_000 }, 100_000, 0.6)).toBe(false)
})

test('after an edit only the sizes above the new one come', async () => {
  expect(reminders(108_000, 51_000)).toEqual([65, 92])
  expect(reminders(108_000, 80_000)).toEqual([92])
})

test('the texts name size and room, and are clearer when the context is nearly full', async () => {
  const mild = stepText({ tokens: 70_000, window: 108_000 })
  expect(mild.includes('70k tokens, 65% of what fits; after about 38k more')).toBe(true)
  expect(mild.includes('If much of it')).toBe(true)
  expect(stepText({ tokens: 92_000, window: 108_000 }).includes('now, unless you are about to finish')).toBe(true)
  expect(messageText({ tokens: 70_000, window: 108_000 }, 'x').includes('If the message starts something')).toBe(true)
  expect(messageText({ tokens: 100_000, window: 108_000 }, 'x').includes('unless the message needs only a few steps')).toBe(true)
})
