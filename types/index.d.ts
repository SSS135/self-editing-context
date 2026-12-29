export type Progress = { isEditing: boolean; attempt: number; of: number }

declare module 'claude-code' {
  interface PluginState {
    'context-fork': { progress: Progress }
  }
}
