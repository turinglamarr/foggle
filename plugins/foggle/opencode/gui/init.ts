import plugin from "@opencode/plugin"
import ui from "@opencode/ui"

const DEVELOPMENT_FOGGLE_MCP_SERVER_URL = "https://mcp.dev.foggle.turinglamarr.xyz/mcp"
const WRAPPED_DIALOG_TEXT = { wrap: true } as const
const WEAK_WRAPPED_DIALOG_TEXT = { color: "text-weak", wrap: true } as const

function configuredServerUrl(options: Readonly<Record<string, unknown>>): string {
  const optionUrl = options.foggleMcpServerUrl
  if (typeof optionUrl !== "string") return DEVELOPMENT_FOGGLE_MCP_SERVER_URL
  return optionUrl.trim() === "" ? DEVELOPMENT_FOGGLE_MCP_SERVER_URL : optionUrl.trim()
}

export default plugin.defineWindow((ctx) => {
  const Dialog = ctx.GetService("Dialog")
  const serverUrl = configuredServerUrl(ctx.options)

  ctx.AddDialog({
    id: "connection",
    title: "Foggle connection",
    render: () =>
      ui.col({ pad: 16, gap: 8, w: "full" }, [
        ui.text("MCP server: foggle", WRAPPED_DIALOG_TEXT),
        ui.text(`Server URL: ${serverUrl}`, WEAK_WRAPPED_DIALOG_TEXT),
        ui.text("Without a plugin option, FOGGLE_MCP_SERVER_URL is used when set.", WEAK_WRAPPED_DIALOG_TEXT),
        ui.text("Open /mcps to see whether foggle is connected or needs sign-in.", WEAK_WRAPPED_DIALOG_TEXT),
      ]),
  })

  ctx.AddCommand({
    id: "connection",
    title: "Foggle: Show connection",
    description: "Show which Foggle MCP server this OpenCode connects to",
    keywords: "foggle analytics mcp",
    slash: { name: "foggle-connection" },
    run: () => Dialog.Open("connection"),
  })
})
