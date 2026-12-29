---
name: use-foggle-analytics
description: Answer product analytics questions with the Foggle MCP server. Use when someone asks how their app is doing, which events or properties Foggle tracks, how usage changed day to day, or wants a funnel, sequence, or product health overview.
---

# Use Foggle analytics

Foggle is a remote MCP server at `https://mcp.foggle.turinglamarr.xyz/mcp`. The host signs in with OAuth 2.1, so never ask the user for an API key.

## Pick the tool

| Question | Tool |
| --- | --- |
| Which events and properties does this project track? | `foggle_get_catalog` |
| How did usage change day to day? | `foggle_get_rollups` |
| How many users completed a funnel or sequence, or how do events break down? | `foggle_query_events` |
| How healthy is the product overall? | `foggle_get_overview` |
| Which new fields are waiting for the owner's approval? | `foggle_list_pending_properties` |
| Approve or dismiss pending fields (owner only). | `foggle_approve_properties` |
| Create a new Foggle project (owner only). | `foggle_create_project` |

## How to answer

1. Start with `foggle_get_catalog` when you do not yet know the project's event names.
2. Prefer `foggle_get_rollups` or `foggle_get_overview` for broad "how is it doing" questions, and `foggle_query_events` for a specific funnel, sequence, or breakdown.
3. Answer in plain English. Name the numbers you used and the time range they cover. Do not invent numbers the tools did not return.
4. Queries and the overview count against a daily query budget. Say so when a tool reports the budget is used up, and do not retry in a loop.

## Ask before changing anything

`foggle_approve_properties`, and `foggle_create_project` change the user's Foggle account. Describe the change and get the user's confirmation before calling either one. `foggle_create_project` returns a one-time ingest write key: show it to the user once and never repeat it in later answers or logs.

## Privacy

Never ask for or repeat raw emails, raw user ids, or other personal data in queries or answers.
