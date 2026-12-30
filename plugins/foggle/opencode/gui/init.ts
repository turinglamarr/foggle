import plugin from '@opencode/plugin'
import ui from '@opencode/ui'
import { foggleConnectionDialogLines } from './connection.ts'

export default plugin.defineWindow((ctx) => {
  const Dialog = ctx.GetService('Dialog')
  const dialogLines = foggleConnectionDialogLines(ctx.options)

  ctx.AddDialog({
    id: 'connection',
    title: 'Foggle connection',
    render: () =>
      ui.col(
        { pad: 16, gap: 8 },
        dialogLines.map((line, index) => ui.text(line, index === 0 ? undefined : { color: 'text-weak' })),
      ),
  })

  ctx.AddCommand({
    id: 'connection',
    title: 'Foggle: Show connection',
    description: 'Show which Foggle MCP server this OpenCode connects to',
    keywords: 'foggle analytics mcp',
    slash: { name: 'foggle-connection' },
    run: () => Dialog.Open('connection'),
  })
})
