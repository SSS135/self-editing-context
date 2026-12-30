/** When Claude is told how full its context is, and in which words. */

export const TOOL = 'mcp__context-fork__trim_context'

/** `window`: the size at which Claude Code compacts by itself. */
export type Fill = { tokens: number; window: number }

/** The second reminder comes while this many tokens are left, never fewer. */
const TOKENS_LEFT = 32_000

const thousands = (n: number) => `${Math.round(n / 1000)}k`
export const isNearlyFull = (f: Fill) => f.tokens >= f.window - TOKENS_LEFT

/** Whether one of the two sizes was passed since `base`, the size after the last edit or at the last reminder. `first`: the share of `window` for the first one; in a small window the second would come before it and stands alone. */
export function isDue(f: Fill, base: number, first: number): boolean {
  const second = f.window - TOKENS_LEFT
  return [Math.min(first * f.window, second), second].some((at) => at > base && at <= f.tokens)
}

const fill = (f: Fill) => `Your context holds ${thousands(f.tokens)} tokens, ${Math.round((100 * f.tokens) / f.window)}% of what fits`
const room = (f: Fill) => `after about ${thousands(Math.max(1000, f.window - f.tokens))} more it is cut automatically, wherever you are in the work`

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

/** After a call of the tool that edited nothing. */
export function notEditedText(why: string, isRepeated: boolean): string {
  return `Your context was not edited: ${why}. ${isRepeated ? "The edit starts again by itself with the user's next message" : 'It is as large as before'}. Go on with the work.`
}
