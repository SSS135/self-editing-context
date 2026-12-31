import type { EngineInterface } from 'claude-code'

/** The tools a fork can edit the transcript with. */
export const EDITORS: ReadonlySet<string> = new Set(['Bash', 'PowerShell', 'Read', 'Edit', 'Write'])
export const NO_EDITORS = 'there is no tool to edit a file with'

export const canEditFiles = (tools: ReadonlySet<string>): boolean => tools.has('Bash') || tools.has('PowerShell') || (tools.has('Read') && (tools.has('Edit') || tools.has('Write')))

/** Why no fork can edit a context in this session (`claude --tools` for example), else undefined. */
export async function sessionLacks($: EngineInterface): Promise<string | undefined> {
  const tools = new Set((await $.tool.list()).map((t) => t.name))
  if (!canEditFiles(tools)) return NO_EDITORS
  if (tools.has('Agent')) return undefined
  // Denied to the model, the Agent tool still works for a mod; left out by `--tools`, the call throws. The list shows neither. An unknown parent is refused, so nothing starts.
  return $.agent.spawn({ subagentType: 'fork', description: 'Edit context', prompt: 'Stop.', parentAgentId: 'none' }).then(() => undefined, () => 'there is no Agent tool to start a fork with')
}
