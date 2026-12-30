import { expect, test } from 'claude-code/testing'
import { TOOL } from '../src/reminder'

test('trim_context is offered to the main conversation and to listed subagents, not to agents of a workflow', async ($, on) => {
  on('agent.list', () => ({ value: [{ id: 'a1' }] }) as never)
  on('tool.offer', () => ({ isOffered: true }))
  const isOffered = async (agentId?: string): Promise<boolean> =>
    (await $.tool.offer({ tool: TOOL, provider: { plugin: 'self-editing-context', tier: 'user' }, for: 'list', ...(agentId ? { agentId } : {}) } as never)).isOffered
  expect(await isOffered()).toEqual(true)
  expect(await isOffered('a1')).toEqual(true)
  expect(await isOffered('w1')).toEqual(false)
  const called = await $.tool.call({ tool: TOOL, agentId: 'w1' } as never)
  expect(called.deny ?? called.text ?? '').toMatch(/workflow/)
})
