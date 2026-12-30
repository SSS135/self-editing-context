/** The running edits: which attempt each conversation is at, by agent id or `main`. */
export type Progress = { attempts: Record<string, number>; of: number }

declare module 'claude-code' {
  interface PluginState {
    'self-editing-context': { edits: Progress }
  }
}
