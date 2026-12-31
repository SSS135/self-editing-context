import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import { TOOL } from '../src/reminder'

/** A session with these tools and one subagent, `a1`. `isAgentGone`: `--tools` left the Agent tool out, so a mod cannot call it either. */
function session(on: On, tools: string[], isAgentGone = false): { spawned: () => number } {
  let spawned = 0
  on('tool.list', () => ({ value: tools.map((name) => ({ name })) }) as never)
  on('agent.list', () => ({ value: [{ id: 'a1' }] }) as never)
  on('tool.offer', () => ({ isOffered: true }))
  on('agent.spawn', () => {
    spawned++
    if (isAgentGone) throw new Error('no tool named "Agent" in this session')
    return { deny: 'No transcript found for agent ID: none' }
  })
  return { spawned: () => spawned }
}
const offer = (tool: string, agentId?: string) => ({ tool, provider: { plugin: 'self-editing-context', tier: 'user' }, for: 'list', ...(agentId ? { agentId } : {}) }) as never

test('trim_context is offered to the main conversation and to subagents, not to agents of a workflow', async ($, on) => {
  session(on, ['Agent', 'Read', 'Edit'])
  expect((await $.tool.offer(offer(TOOL))).isOffered).toEqual(true)
  expect((await $.tool.offer(offer(TOOL, 'a1'))).isOffered).toEqual(true)
  expect((await $.tool.offer(offer(TOOL, 'w1'))).isOffered).toEqual(false)
  const called = await $.tool.call({ tool: TOOL, agentId: 'w1' } as never)
  expect(called.deny ?? called.text ?? '').toMatch(/workflow/)
})

test('a subagent that can only read is left alone', async ($, on) => {
  session(on, ['Agent', 'Read', 'Edit'])
  await $.tool.offer(offer('Read', 'a1'))
  expect((await $.tool.offer(offer(TOOL, 'a1'))).isOffered).toEqual(false)
  await $.tool.offer(offer('Bash', 'a1'))
  expect((await $.tool.offer(offer(TOOL, 'a1'))).isOffered).toEqual(true)
})

test('without a tool to edit files the mod is off', async ($, on) => {
  session(on, ['Agent', 'Read'])
  expect((await $.tool.offer(offer(TOOL))).isOffered).toEqual(false)
})

test('an Agent tool denied to the model still serves the mod; one left out by --tools does not', async ($, on) => {
  const { spawned } = session(on, ['Read', 'Edit'])
  expect((await $.tool.offer(offer(TOOL))).isOffered).toEqual(true)
  expect((await $.tool.offer(offer(TOOL))).isOffered).toEqual(true)
  expect(spawned()).toEqual(1)
})

test('without an Agent tool the mod is off', async ($, on) => {
  session(on, ['Read', 'Edit'], true)
  expect((await $.tool.offer(offer(TOOL))).isOffered).toEqual(false)
})
