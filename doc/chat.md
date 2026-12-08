# Chat Assistant

A per-baby AI assistant (💬 in the nav bar) that answers short questions through [OpenRouter](https://openrouter.ai/). Optionally it can look up (and, if allowed, log) the baby's data through the MCP server and search a list of trusted health sites. Endpoints are in `doc/rest-api.md`, tables in `doc/db.md`, the UI in `doc/client.md`, and the tools it calls in `doc/mcp-server.md`; this file covers how the pieces fit together.

## Stack
- **LLM**: OpenRouter chat completions (`OPENROUTER_API_KEY`), with `stream: true` for replies
- **Streaming**: NDJSON over a normal `POST` (not SSE), read with `fetch` + `ReadableStream` on the client
- **Tools**: the server is an MCP client (`@modelcontextprotocol/sdk`, SSE transport) to `mcp-server`
- **Web search**: OpenRouter `openrouter:web_search` server tool restricted to approved domains
- **Rendering**: `react-markdown`; every URL becomes a compact favicon link

## File Structure
```
common/types/chat.ts               # TChatConversation, TChatMessage, TChatSettings, TChatStreamEvent, TChatDataSource
server/src/
  routes/chat.ts                    # /api/chat/:babyId/... incl. the NDJSON /stream endpoints
  services/chatService.ts            # limits, settings, send/regenerate (persist-first), toolkit wiring
  services/openRouterClient.ts       # CHAT_MODELS, request/stream loop, tool rounds, system prompts
  services/mcpClient.ts               # openMcpSession(), SOURCE_TOOLS / SOURCE_WRITE_TOOLS, isAllowedTool()
  services/webSearchConfig.ts         # WEB_SEARCH_DOMAINS (.no first), prompts, general-search tool
  repositories/chatRepository.ts      # conversations, messages, chat_settings (the only SQL)
mcp-server/src/tools/todo.ts          # get/create/set-done/reorder/delete-done todo tools
client/src/
  pages/ChatPage/                     # chat manager: list, new, flag, delete
  pages/ChatConversationPage/         # bubbles, streaming, edit/delete/regenerate, recovery
  components/ChatSettingsEditor/      # Settings → Chat tab
  components/ChatMessageText/         # markdown + compact link rendering
  utils/chatStream.ts                  # chatStream(): NDJSON reader with one 401 refresh retry
```

## Conversations & Limits
| Limit | Value | Where |
|---|---|---|
| Conversations per baby | 7 (oldest unflagged are pruned when a new one is created or one is unflagged) | `MAX_CONVERSATIONS_PER_BABY` |
| Flagged conversations | 2; never pruned, always listed first | `MAX_FLAGGED_CONVERSATIONS` |
| Messages per conversation | 20 (a send needs room for 2) | `MAX_MESSAGES_PER_CONVERSATION` |
| Message length | 2000 characters | `MAX_MESSAGE_LENGTH` |

The list is ordered flagged first, then newest first. Any user or assistant message can be edited or deleted; assistant messages can be regenerated in place from the messages before them.

## Settings
Stored per baby in `chat_settings` (`GET/PUT /api/chat/:babyId/settings`, edited in **Settings → Chat**).

| Setting | Default | Meaning |
|---|---|---|
| `model` | `OPENROUTER_MODEL` or the first `CHAT_MODELS` entry | Must be one of `availableModels` |
| `maxTokens` | 256 | 64 / 128 / 256 / 512; with `reasoning` on, extra headroom is added for thinking |
| `reasoning` | off | Ask the model to think and store the thinking text on the message |
| `babyData` | off | Master switch for tools that read the baby's data |
| `dataSources` | all | **Read** access per source: `milk`, `sleep`, `nappy`, `pumping`, `medicine`, `milestones`, `todo` |
| `writeSources` | none | **Write** access per source; only effective when the source is also in `dataSources` |
| `webSearch` | off | Trusted-site web search plus a general-search fallback for non-baby topics |

Write is off for every source by default, and unchecking Read in the UI also removes Write.

## Sending a Message
`POST /api/chat/:babyId/conversations/stream` (new chat) or `.../conversations/:id/messages/stream`:
1. `chatService.send()` validates the text and the message limit, then **saves the user message first**.
2. It emits `start` (with `conversationId`) and runs the model; text arrives as `delta` events.
3. If the model calls tools, the text streamed so far is discarded with a `reset` event and the loop continues (max 4 tool rounds, `MAX_TOOL_ROUNDS`).
4. The assistant message is saved and a final `done` (`reply`, `model`) is sent. Failures become an `error` event, and the assistant message holds `⚠️ <error>` so it can be regenerated or deleted.

`regenerate/stream` works the same on an existing assistant message. The non-streaming `POST` endpoints still exist for API users.

The server never aborts a run when the client disconnects, so the reply is saved even if nobody is listening.

### Phone lock / dropped connection
When the connection drops (for example the phone is locked mid-reply) `chatStream()` returns `ok: false` without a status. `ChatConversationPage` then polls the saved conversation every 3 s (up to 40 attempts) until it ends in the assistant reply, instead of showing an error. A `visibilitychange` listener also triggers this when the app comes back to the foreground. A brand-new chat that never got `start` is found via the conversation list.

## Tools (MCP)
`openMcpSession()` connects to `MCP_URL`, lists the tools, and keeps only those allowed by the baby's settings. `isAllowedTool(name, dataSources, writeSources)` is also checked on every call.

| Source | Read tools | Write tools |
|---|---|---|
| `milk` | `get_drank_milk`, `get_current_prediction` | `create_drank_milk`, `log_milk_waste` |
| `sleep` | `get_sleep`, `get_latest_sleep` | `start_sleep`, `end_sleep` |
| `nappy` | `get_pee`, `get_poop` | `log_pee`, `log_poop` |
| `pumping` | `get_pumping`, `get_latest_pumping` | `log_pumping` |
| `medicine` | `get_medicines` | `log_medicine_dose` |
| `milestones` | `get_milestones`, `get_milestone` | `create_milestone`, `update_milestone` |
| `todo` | `get_todos` | `create_todo`, `set_todo_done`, `reorder_todos`, `delete_done_todos` |

- Large dumps (`get_all_data`, `get_all_medicines`, `get_prediction_logs`, `get_mcp_build_time`) and other delete tools are never exposed. Results are truncated at 8000 characters.
- When write tools are enabled the system prompt tells the model to act only on a clear request, ask when time/amount/item is unclear, and say briefly what it changed.
- Tool calls run with the user's own JWT, so the normal per-baby scoping applies.

## Web Search
With `webSearch` on, `openRouterClient` adds `WEB_SEARCH_TOOL` restricted to `WEB_SEARCH_DOMAINS` (5 results per search, 10 total). Norwegian sites (`helsenorge.no`, `fhi.no`, `helsedirektoratet.no`, `bufdir.no`, `helsebiblioteket.no`, `ammehjelpen.no`, `lub.no`, `nhi.no`) are listed first and the prompt tells the model to search in Norwegian and prefer them; `who.int`, `unicef.org`, `nhs.uk` and `cdc.gov` are the fallback. The model must end with the full source URLs it used. For baby/health topics the model always starts with the verified sites; if they do not fully answer (e.g. missing details, specific products, practical advice) it must fall back to `search_general_web` for the missing part instead of refusing, give the verified part first, and add a short warning that the rest comes from an unverified general search. Topics unrelated to babies/health use `search_general_web` directly, with the same warning. The system prompt also asks for a friendlier tone and forbids refusing questions only because they involve the baby.

## Client UI Notes
- Bubbles are max 90% wide; the edit textarea is sized to the original message (`rowsFor()`).
- `ChatMessageText` merges runs of link-only lines (a "sources" list) into one paragraph so the favicons fill the line before wrapping.
- All strings use `CHAT_*` keys in `client/src/i18n/translations.json` (`en` and `nb`).

## Configuration
| Variable | Default | Purpose |
|---|---|---|
| `OPENROUTER_API_KEY` | — | Required for replies (a missing key shows as a `⚠️` assistant message) |
| `OPENROUTER_MODEL` | first `CHAT_MODELS` entry | Default model slug |
| `MCP_URL` | `http://localhost:3001/sse` | MCP endpoint used for tools |

## Adding a Model
Append the OpenRouter slug to `CHAT_MODELS` in `server/src/services/openRouterClient.ts` (currently `nvidia/nemotron-3-ultra-550b-a55b:free`, `nvidia/nemotron-3.5-lightning:free`, `deepseek/deepseek-v4.1-flash`). Free models are the default; paid ones are only used when selected in settings.

## Errors
`400` invalid input, `401`, `403` wrong baby, `404` unknown conversation/message, `409` conversation full or flag limit. Model failures while sending still succeed (the error is stored as the assistant message); regenerate returns `429`/`500`/`502`.
