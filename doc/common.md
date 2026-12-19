# Common Package

## Package Name
`baby-statistic-common`

## Purpose
Holds TypeScript types and shared runtime utilities used across `client` and `server`. No build step required.

## File Structure
```
common/
  types/
    index.ts        # barrel re-export of all types
    auth.ts         # auth types (TUser, TBaby, TBabyProfile, TBabySex, TJwtPayload, TLoginRequest, TLoginResponse, ...)
    servedMilk.ts   # served_milk types (TServedMilkDb, TServedMilk, TPostServedMilk)
    drankMilk.ts    # drank_milk types (TDrankMilkDb, TDrankMilk, TPostDrankMilk)
    sleep.ts        # sleep types (TSleepDb, TSleep, TPostSleep)
    pee.ts          # pee types (TPeeDb, TPee, TPostPee)
    poop.ts         # poop types (TPoopDb, TPoop, TPostPoop)
    pumping.ts      # pumping types (TPumpingDb, TPumping, TPostPumping)
    milestone.ts    # milestone types (TMilestoneDb, TMilestone, TPostMilestone, TUpdateMilestone)
    todo.ts         # to-do types (TTodoDb, TTodo, TPostTodo, TUpdateTodo)
    chat.ts         # chat types (TChatRole, TChatMessageDb, TChatMessage, TChatConversation, TPostChat, TChatReply)
    summaries.ts    # summary types (TDrankMilkSummary, TDrankMilkTodayStats, TSleepSummary, TNappySummary, TPumpingSummary)
    home.ts         # aggregated Home/always-on-display types (THomeSummary, TAlwaysOnDisplayData)
    appEvents.ts    # app_events types (TAppEventId, TAppEventDb, TAppEvent, TBackupStatus, TPostBackupStatus)
    apiKey.ts       # api_keys types (TApiKeyDb, TApiKey, TCreateApiKeyRequest, TCreateApiKeyResponse)

    TUtils.ts       # shared utility types (TDataOrError)
  util/
    index.ts      # barrel re-export of all utilities
    fetch.ts      # fetch2 — typed fetch wrapper
  package.json    # "types": "./types/index.ts", "exports" for subpaths
  tsconfig.json   # extends base, noEmit: true
```

## Importing
```ts
// types
import type { TServedMilk } from 'baby-statistic-common';
import type { TDataOrError } from 'baby-statistic-common';

// utilities
import { fetch2 } from 'baby-statistic-common/util';
```
Always use `import type` for type-only imports.

## Exported Types

Each DB table has its own type file with three types:
- `TXxxDb` — snake_case fields matching the DB row
- `TXxx` — camelCase fields for use in app/client code
- `TPostXxx` — `Omit<TXxx, 'id' | 'createdAt'>` for POST request bodies


### `servedMilk.ts`
| Type | Description |
|---|---|
| `TServedMilkStatus` | `'FRIDGE' \| 'FREEZER' \| 'USED' \| 'EXPIRED'` |
| `TServedMilkDb` | DB row — `id`, `amount`, `original_amount`, `status`, `expiry_date`, `created_at` |
| `TServedMilk` | App type — camelCase: `amount`, `originalAmount`, `status`, `expiryDate`, `createdAt` |
| `TPostServedMilk` | Internal type — `amount`, `originalAmount`, `status`, `expiryDate` (used by service/repository) |
| `TCreateServedMilk` | Client POST body — `amount`, `status` (other fields auto-computed) |
| `TServedMilkTotal` | `{ fridge: number; freezer: number; total: number }` — returned by `/api/served-milk/total` |

### `auth.ts`
| Type | Description |
|---|---|
| `TUserRole` | `'user' \| 'admin'` |
| `TUser` | App type — `id`, `username`, `name`, `role`, `babyId`, `config`, `createdAt` |
| `TLoginRequest` / `TLoginResponse` | `POST /api/auth/login` request/response |
| `TRefreshResponse` | `POST /api/auth/refresh` response |
| `TJwtPayload` | Access token claims (`sub`, `username`, `role`, `babyId`, `authTime`) |
| `TAdminCreateUser` | `POST /api/admin/users` body — `username`, `password`, `role`, `babyId?` |
| `TAdminUpdateUser` | `PATCH /api/admin/users/:id` body — `username?`, `password?`, `babyId?`, `name?` (admin-only, no current-password check) |
| `TUpdateMeRequest` | `PATCH /api/auth/me` body — `name?`, `username?`, `currentPassword?`, `newPassword?` (self-service; password change requires `currentPassword`) |
| `TAdminCreateBaby` | `POST /api/admin/babies` body — `name` |


### `drankMilk.ts`
| Type | Description |
|---|---|
| `TDrankMilkSource` | `'FRIDGE' \| 'FREEZER' \| 'BOOB'` |
| `TDrankMilkDb` | DB row — snake_case fields |
| `TDrankMilk` | App type — camelCase fields including `source` |
| `TPostDrankMilk` | POST body — `amount`, `source`, `isNewBottle` (required boolean: `true` = new record, `false` = add to latest) |

### `sleep.ts`
| Type | Description |
|---|---|
| `TSleepDb` | DB row — snake_case fields |
| `TSleep` | App type — `start: string`, `end: string \| null`, `createdAt` |
| `TPostSleep` | POST body — `start`, `end` |

### `pee.ts`
| Type | Description |
|---|---|
| `TPeeDb` | DB row — snake_case fields |
| `TPee` | App type — `id`, `createdAt` |
| `TPostPee` | POST body — `{}` (no fields; timestamp created server-side) |

### `poop.ts`
| Type | Description |
|---|---|
| `TPoopDb` | DB row — snake_case fields |
| `TPoop` | App type — `id`, `createdAt` |
| `TPostPoop` | POST body — `{}` (no fields; timestamp created server-side) |

### `pumping.ts`
| Type | Description |
|---|---|
| `TPumpingDb` | DB row — snake_case fields |
| `TPumping` | App type — `id`, `createdAt` |
| `TPostPumping` | POST body — `{}` (no fields; timestamp created server-side) |

### `milestone.ts`
| Type | Description |
|---|---|
| `TMilestoneDb` | DB row — `id`, `title`, `description`, `occurred_at`, `baby_id`, `created_by`, `created_at` |
| `TMilestone` | App type — camelCase: `id`, `title`, `description`, `occurredAt` (`YYYY-MM-DD`), `createdAt` |
| `TPostMilestone` | POST body — `title`, `description?`, `occurredAt?` (`YYYY-MM-DD`, defaults to today's date if omitted) |
| `TUpdateMilestone` | PUT body — `title?`, `description?`, `occurredAt?` (`YYYY-MM-DD`, partial update) |

### `todo.ts`
| Type | Description |
|---|---|
| `TTodoDb` | DB row — `id`, `text`, `is_done` (0/1), `baby_id`, `created_by`, `created_at` |
| `TTodo` | App type — `id`, `text`, `isDone`, `createdAt` |
| `TPostTodo` | POST body — `text` |
| `TUpdateTodo` | PUT body — optional `isDone`, optional `text` |

### `chat.ts`
| Type | Description |
|---|---|
| `TChatRole` | `'user' \| 'assistant'` |
| `TChatMessageDb` / `TChatMessage` | DB row / app message (`id`, `conversationId`, `role`, `content`, `reasoning`, `createdAt`) |
| `TChatConversation` | `id`, `babyId`, `createdAt`, `messageCount`, `isFlagged`, `preview` |
| `TChatSettings` / `TChatSettingsResponse` | `model`, `maxTokens`, `reasoning`, `babyData`, `dataSources` (`TChatDataSource[]`: `milk`, `sleep`, `nappy`, `pumping`, `medicine`, `milestones`), `webSearch` (+ `availableModels`, `availableMaxTokens`, `availableDataSources`) |
| `TPostChat` | POST body — `message` (baby/conversation come from the URL) |
| `TChatReply` | Response — `conversationId`, `reply` (`TChatMessage`), `model` |
| `TChatConversationWithMessages` | `conversation`, `messages` |
| `TUpdateChatMessage` | PUT body — `content` |
| `TChatRegenerateReply` | Response — `message`, `model` |

### `TUtils.ts`
| Type | Description |
|---|---|
| `TDataOrError<T>` | Tagged union: `{ ok: true; data: T }` \| `{ ok: false; error: string; responseCode?: number }` |

### `summaries.ts`
| Type | Description |
|---|---|
| `TDrankMilkSummary` | `GET /api/drank-milk/summary` response — `count`, `totalMl`, `avgPerDay` (over the queried date range, divided by active days), `hasBoob` |
| `TDrankMilkTodayStats` | `GET /api/drank-milk/today-stats` response — `todayMl` (drunk so far today), `avgPerDayLast10` (avg ml/day over the 10 days before today, divided by active days), `hasBoob` |
| `TSleepSummary` | `count`, `totalMs`, `avgMs`, `totalAwakeMs`, `avgAwakeMs` |
| `TNappySummary` | `poopCount`, `peeCount` |
| `TPumpingSummary` | `count`, `avgPerDay` |

### `home.ts`
| Type | Description |
|---|---|
| `THomeSummary` | `GET /api/home/summary` response — `latestSleep`, `latestDrank`, `suggestedAmount`, `latestPumping`, `latestNappy`, `medicines` (everything the Home page needs, combined into one call) |
| `TAlwaysOnDisplayData` | `GET /api/home/always-on-display` response — `latestSleep`, `latestPumping`, `latestDrank`, `drankToday` (`TDrankMilkTodayStats`), `medicines` (`TMedicineWithLatestLog[]`) — lightweight subset shown on every page's black-screen readout |

### `appEvents.ts`
| Type | Description |
|---|---|
| `TAppEventId` | `'BACKUP'` — the only `app_events.id` currently in use |
| `TAppEventDb` | DB row — `id`, `value`, `updated_at` |
| `TAppEvent` | App type — camelCase: `id`, `value`, `updatedAt` |
| `TBackupStatus` | `GET /api/app-events/backup` response — `{ lastBackupAt: string \| null }` |
| `TPostBackupStatus` | `POST /api/app-events/backup` body — `{ timestamp?: string }` (defaults to now) |


### `apiKey.ts`
| Type | Description |
|---|---|
| `TApiKeyDb` | DB row — `id`, `name`, `key_hash`, `created_by`, `created_at` |
| `TApiKey` | App type — camelCase, never includes the key or its hash: `id`, `name`, `createdBy`, `createdAt` |
| `TCreateApiKeyRequest` | `POST /api/admin/api-keys` body — `{ name: string }` |
| `TCreateApiKeyResponse` | `POST /api/admin/api-keys` response — `TApiKey & { key: string }`; `key` is the raw value, returned only once |


## Exported Utilities (`util/`)

### `fetch2<T>(url, options?): Promise<TDataOrError<T>>`
Typed wrapper around the browser `fetch` API. Returns `TDataOrError<T>` — never throws. Use in client code only.

```ts
import { fetch2 } from 'baby-statistic-common/util';
import type { TDataOrError, TServedMilk } from 'baby-statistic-common';

const result: TDataOrError<TServedMilk[]> = await fetch2<TServedMilk[]>('/api/served-milk');
if (result.ok) {
  console.log(result.data);
} else {
  console.error(result.error, result.responseCode);
}
```

## Adding New Types
1. Create or extend a file in `common/types/`
2. Re-export from `common/types/index.ts`
3. No build step — changes are immediately available to both packages

## Adding New Utilities
1. Create a file in `common/util/`
2. Re-export from `common/util/index.ts`
3. Client-side utilities may use browser APIs (`fetch`, `localStorage`, etc.); server-safe utilities must not

## Workspace Setup
- Listed in root `package.json` workspaces: `["common", "client", "server"]`
- Both `client/package.json` and `server/package.json` declare `"baby-statistic-common": "*"` in `dependencies`
- npm workspaces symlinks it into `node_modules/baby-statistic-common`


| `TChatStreamEvent` | Streamed chat event — `start`, `delta`, `reset`, `done` (`reply`, `model`), `error`; `TChatSettings.writeSources` lists write-enabled sources; `TChatDataSource` includes `todo` |

| `TReorderTodos` | Request — `ids` (todo ids, top first) |
