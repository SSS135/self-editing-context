/** When Claude is told how full its context is, and in which words. */

export const TOOL = 'mcp__self-editing-context__trim_context'

/** `window`: the size at which Claude Code compacts by itself. */
export type Fill = { tokens: number; window: number }

/** Claude is told the size each time the context has grown by this much. */
const STEP = 16_000
/** The warning comes while this many tokens are left, never fewer. */
const TOKENS_LEFT = 32_000

const thousands = (n: number) => `${Math.round(n / 1000)}k`
export const isNearlyFull = (f: Fill) => f.tokens >= f.window - TOKENS_LEFT

/** What Claude is told now. `base`: the size after the last edit or at the last line. The warning comes once, on the way past its size. */
export function lineDue(f: Fill, base: number): 'size' | 'warning' | undefined {
  if (isNearlyFull(f)) return base < f.window - TOKENS_LEFT ? 'warning' : undefined
  return f.tokens - base >= STEP ? 'size' : undefined
}

/** Only the facts: when to edit is up to Claude. */
export const sizeText = (f: Fill): string => `Context: ${thousands(f.tokens)} tokens; at ${thousands(f.window)} it is cut automatically.`

const fill = (f: Fill) => `our context holds ${thousands(f.tokens)} tokens, ${Math.round((100 * f.tokens) / f.window)}% of what fits`
const room = (f: Fill) => `after about ${thousands(Math.max(1000, f.window - f.tokens))} more it is cut automatically, wherever you are in the work`

/** Between two steps of a turn. */
export const warningText = (f: Fill): string => `Y${fill(f)}; ${room(f)}. Call ${TOOL} now, unless you are about to finish: it keeps what the work still needs.`

/** With a message of the person's. */
export const messageText = (f: Fill, plugin: string): string =>
  `Note from the ${plugin} plugin, not from the user: y${fill(f)}, from the work before this message; ${room(f)}. Call ${TOOL} first, before you begin, unless the message needs only a few steps.`

/** After a call of the tool that edited nothing. */
export function notEditedText(why: string, isRepeated: boolean): string {
  return `Your context was not edited: ${why}. ${isRepeated ? "The edit starts again by itself with the user's next message" : 'It is as large as before'}. Go on with the work.`
}
