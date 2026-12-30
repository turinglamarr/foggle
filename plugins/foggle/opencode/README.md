# Foggle OpenCode plugin

Connect OpenCode to the remote Foggle MCP server at `https://mcp.foggle.turinglamarr.xyz/mcp`. After OAuth 2.1 sign-in, OpenCode can read your Foggle event catalog, daily rollups, budgeted queries, and product health overview.

## Load the plugin

Point a local OpenCode config at this folder:

```json
{
  "plugins": [
    {
      "package": "./plugins/foggle/opencode"
    }
  ]
}
```

The plugin registers the remote `foggle` MCP server, the shared `use-foggle-analytics` skill, and the `/foggle-overview` command. Desktop also adds **Foggle: Show connection** and `/foggle-connection`.

## Override the MCP server URL

The production URL is the default. Highest precedence wins:

1. An existing `mcp.servers.foggle` entry in OpenCode config, including `disabled: true`. The plugin leaves that entry unchanged.
2. Environment variable `FOGGLE_MCP_SERVER_URL`.
3. Plugin option `foggleMcpServerUrl`.
4. Production default `https://mcp.foggle.turinglamarr.xyz/mcp`.

Blank or whitespace-only option and environment values are ignored. Non-HTTPS URLs are rejected.

Keep any local override in your own OpenCode config or shell environment. Do not commit a development server URL into this repository.

## License

The files in this folder are licensed under the MIT License. See `LICENSE` in this folder.
