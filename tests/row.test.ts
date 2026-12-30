import { expect, test } from 'claude-code/testing'
import { TOOL } from '../src/reminder'

const row = (tool: string, isErrored = false, isExpanded = false) =>
  ({ plugin: 'claude-code', surface: 'terminal', component: 'ToolResult', requestId: 't1', props: { tool_use_id: 't1', tool, output: 'Requested.', isErrored, isExpanded } }) as const

test('the answer to an accepted call is not drawn; a refusal, ctrl+o and other tools are', async ($, on) => {
  on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, null, 'drawn below') as never)
  const isDrawn = async (r: ReturnType<typeof row>): Promise<boolean> => {
    const ui = await $.ui.mount(r)
    const found = await ui.find({ type: 'Text' })
    await ui.unmount()
    return found !== undefined
  }
  expect(await isDrawn(row(TOOL))).toEqual(false)
  expect(await isDrawn(row(TOOL, true))).toEqual(true)
  expect(await isDrawn(row(TOOL, false, true))).toEqual(true)
  expect(await isDrawn(row('mcp__other__tool'))).toEqual(true)
})
