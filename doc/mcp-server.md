# MCP Server

A [Model Context Protocol](https://modelcontextprotocol.io/) server that exposes the Baby Statistic REST API as tools for AI agents. Uses **SSE** (Server-Sent Events) transport.

## Stack
- **Runtime**: Node.js 22
- **Framework**: Express 5 (for SSE transport)
- **MCP SDK**: `@modelcontextprotocol/sdk`
- **Schema**: Zod (converted to JSON Schema for tool definitions)

## File Structure
```
mcp-server/
  src/
    index.ts            # SSE server entry point (port 3001)
    apiClient.ts        # HTTP helper — calls the Express API
    types.ts            # ToolDefinition type
    utils.ts            # jsonResponse helper
    descriptions.json   # All tool descriptions (single source of truth)
    tools/
      index.ts          # Aggregates all tool modules
      time.ts           # get_current_time
      drankMilk.ts      # Drank milk tools
      sleep.ts          # Sleep tools (start/end)
      pee.ts            # Pee event tools
      poop.ts           # Poop event tools
      medicine.ts       # Medicine dose logging
      pumping.ts        # Pumping tools
      milestone.ts      # Milestone (baby firsts) CRUD tools
      backup.ts         # Full data dump for analysis
```

## Running

```bash
npm run dev:mcp                # dev with auto-reload (port 3001)
npm run start -w mcp-server    # production (requires build first)
npm run build -w mcp-server    # compile TypeScript
```

In production, the MCP server is started automatically by `index.js` in SSE-only mode.


## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `BABY_API_URL` | `http://localhost:3000` | Base URL of the Express API server |
| `MCP_PORT` | `3001` | Port for the MCP SSE server |
| `MCP_MODE` | (unset, falls back to argv or `'both'`) | `sse`, `stdio`, or `both` |
| `MCP_API_KEY` | — | Baby-scoped API key the MCP server authenticates with (required) |

### Authentication (`apiClient.ts`)

Every REST endpoint used by the tools (`/api/sleep`, `/api/drank-milk`, `/api/pee`, ...) is baby-scoped and gated by `requireUser`, which **rejects the `admin` role** — so a plain admin-issued API key (as used by `backup-lambda`) does **not** work here. Instead, the MCP server uses a **baby-scoped API key**: a key created either by the baby owner (`POST /api/baby/api-keys`) or by an admin on the baby's behalf (`POST /api/admin/api-keys` with a `babyId`). A baby-scoped key authenticates every request as a regular `user` restricted to exactly that baby (see `server/src/middleware/authenticate.ts`) — it never expires and needs no login/refresh flow, and can be revoked at any time (`DELETE /api/baby/api-keys/:id`), instantly invalidating it. Set the raw key as `MCP_API_KEY`; without it, every tool call fails with `"Missing or invalid Authorization header"`.


## Transport (SSE)

- `GET /sse` — establishes an SSE connection (one client at a time)
- `POST /messages` — sends JSON-RPC messages to the server

## Connecting from MCP Clients

Configure your MCP client (Claude Desktop, Cursor, etc.) with:

```json
{
  "mcpServers": {
    "baby-statistic": {
      "url": "http://localhost:3001/sse"
    }
  }
}
```

## Descriptions

All tool descriptions are stored in `src/descriptions.json` as a flat key-value map (`tool_name` → `description text`). Each tool module imports from this file. To update a description, edit the JSON file — no code changes needed.

## Available Tools

### Time
| Tool | Description |
|---|---|
| `get_current_time` | Returns current time (Europe/Oslo timezone) |

### Drank Milk
| Tool | Description |
|---|---|
| `get_drank_milk` | List drank milk records (optional date filter) |
| `create_drank_milk` | Record baby drank milk (source: FRIDGE/FREEZER default FRIDGE, or BOOB) |
| `log_milk_waste` | Subtract wasted milk from latest record (FRIDGE/FREEZER) |
| `get_current_prediction` | Get server-side suggested next bottle amount (`/api/drank-milk/suggested`) |
| `get_prediction_logs` | List stored prediction logs (returns only linked predictions). The MCP tool validates the response using Zod, and enriches each prediction with `actualAmount` (predicted vs actual) by fetching linked `drank_milk` rows in a single call. The enrichment avoids per-prediction API calls and returns a compact `[{ id, predictedAmount, actualId, createdAt, actualAmount, ...debug }]` array suitable for downstream agents. |

### Sleep
| Tool | Description |
|---|---|
| `get_sleep` | List sleep records |
| `get_latest_sleep` | Check if baby is currently sleeping |
| `start_sleep` | Record baby fell asleep (start = now) |
| `end_sleep` | Record baby woke up (ends latest open sleep) |

### Pee & Poop
| Tool | Description |
|---|---|
| `get_pee` / `get_poop` | List diaper events |
| `log_pee` / `log_poop` | Log diaper events |

### Medicine
| Tool | Description |
|---|---|
| `get_medicines` | List active medicines with latest dose timestamp (discover IDs here) |
| `get_all_medicines` | List ALL medicines including inactive ones |
| `set_medicine_active` | Enable (`isActive: true`) or disable (`isActive: false`) a medicine |
| `log_medicine_dose` | Record a dose was given |

### Pumping
| Tool | Description |
|---|---|
| `get_pumping` | List pumping entries |
| `get_latest_pumping` | Get most recent pumping |
| `log_pumping` | Log a pumping event |

### Milestones
| Tool | Description |
|---|---|
| `get_milestones` | List milestones/firsts (optional date filter on `occurredAt`) |
| `get_milestone` | Get one milestone by ID |
| `create_milestone` | Log a new milestone (`title`, optional `description`, `occurredAt` defaults to now) |
| `update_milestone` | Update a milestone's title, description, and/or `occurredAt` |
| `delete_milestone` | Delete a milestone by ID |

### Backup / Analysis
| Tool | Description |
|---|---|
| `get_all_data` | Full dump of all tables for broad analysis |


## Use by the chat assistant

The server's chat feature (`server/src/services/mcpClient.ts`) is also an MCP client. When a baby's chat setting **Baby data** is on, it connects over SSE to `MCP_URL` (default `http://localhost:3001/sse`) with the requesting user's own bearer token, so the assistant only sees that user's baby. Only read-only `get_*` tools are offered (`get_all_data`, `get_all_medicines`, `get_prediction_logs` and `get_mcp_build_time` are excluded). The connection is opened per request; if it fails, the chat answers without tools.


**Todo tools:** `get_todos`, `create_todo`, `set_todo_done`, `delete_done_todos`.

`reorder_todos` rearranges todos (`PUT /api/todos/order`).

See `doc/chat.md` for how the chat assistant uses these tools.
