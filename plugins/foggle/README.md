# Foggle plugin

Ask your AI how your app is doing. This plugin connects Cursor, Grok Build, Grok Bot, Claude, ChatGPT, Codex, and OpenCode to the remote Foggle MCP server at `https://mcp.foggle.turinglamarr.xyz/mcp`.

After you connect and sign in with OAuth 2.1, your AI can read your Foggle event catalog, daily rollups, budgeted queries, and product health overview, then explain the results in plain English. No API key is needed.

## What is inside

- `mcp.json` declares the remote server for Cursor, Grok Build, Grok Bot, and OpenAI.
- `.mcp.json` declares the same remote server for Claude.
- `skills/use-foggle-analytics/SKILL.md` teaches the assistant which Foggle tool answers which question.
- `server.json` is the Official MCP Registry entry `xyz.turinglamarr/foggle`.
- `opencode/` is the native OpenCode v2 plugin. It defaults to the production MCP URL and can be pointed at another HTTPS server with the `foggleMcpServerUrl` plugin option or `FOGGLE_MCP_SERVER_URL`.

## Support

Publisher: Turing Lamarr. Questions go to june@turinglamarr.com. Documentation lives at https://foggle.turinglamarr.xyz/docs/.

## License

The files in this plugin folder are licensed under the MIT License. See `LICENSE` in this folder. The rest of the `turinglamarr/foggle` repository stays under MITNC-1.0.
