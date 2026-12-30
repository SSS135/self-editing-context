/** When Claude is told how full its context is, and in which words. */

export const TOOL = 'mcp__context-fork__trim_context'

/** `window`: the size at which Claude Code compacts by itself. */
export type Fill = { tokens: number; window: number }

/** The second reminder: at this share of `window` or with this many tokens left, whichever is later. */
const NEARLY_FULL = 0.85
const TOKENS_LEFT = 32_000

const thousands = (n: number) => `${Math.round(n / 1000)}k`
const nearlyFull = (window: number) => Math.max(NEARLY_FULL * window, window - TOKENS_LEFT)
export const isNearlyFull = (f: Fill) => f.tokens >= nearlyFull(f.window)

/** Whether one of the two sizes was passed since `base`, the size after the last edit or at the last reminder. `first`: the share of `window` for the first one. */
export function isDue(f: Fill, base: number, first: number): boolean {
  return [first * f.window, nearlyFull(f.window)].some((at) => at > base && at <= f.tokens)
}

const fill = (f: Fill) => `Your context holds ${thousands(f.tokens)} tokens, ${Math.round((100 * f.tokens) / f.window)}% of what fits`
const room = (f: Fill) => `after about ${thousands(Math.max(1000, f.window - f.tokens))} more Claude Code replaces it with a summary`

/** Between two steps of a turn. Clearer once the context is nearly full. */
export function stepText(f: Fill): string {
  return isNearlyFull(f)
    ? `${fill(f)}; ${room(f)}. Call ${TOOL} now, unless you are about to finish: it keeps what the work still needs.`
    : `${fill(f)}; ${room(f)}. If much of it is no longer needed, call ${TOOL} at the next point where a piece of work is finished.`
}

/** With a message of the person's. */
export function messageText(f: Fill, plugin: string): string {
  return `Note from the ${plugin} plugin, not from the user: ${fill(f).replace(/^Y/, 'y')}, from the work before this message; ${room(f)}. ${
    isNearlyFull(f)
      ? `Call ${TOOL} first, before you begin, unless the message needs only a few steps.`
      : `If the message starts something that does not need the details of that work, call ${TOOL} first, before you begin.`
  }`
}
