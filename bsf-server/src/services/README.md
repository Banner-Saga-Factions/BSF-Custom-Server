# `src/services/` — Service layer

Each file or subfolder here handles one part of the game backend. Every request
from the game client comes in under `POST/GET /services/*`, has its session
checked in `src/index.ts`, and is then handed to the matching handler in this
folder. See [`ARCHITECTURE.md`](../../docs/ARCHITECTURE.md#component-architecture)
for the subsystem overview and
[`serverEndpoints.md`](../../docs/serverEndpoints.md) for the route map.

| Path | Role |
|---|---|
| `auth/` | Session model, login, Discord OAuth, the 30-minute session reaper, and the count of players online. |
| `activityStats.ts` | Counts sign-ins, match searches and players online into hourly totals (#267); its once-a-minute sampler is started from `src/index.ts`. |
| `battle/` | Battle lifecycle, Elo, and renown — see [`battle/README.md`](battle/README.md). |
| `account.ts` | `/account/info` and `/account/tutorial`. |
| `roster.ts` | Roster changes: arrange / promote / rename / retire / hire / stats / unlock; save, list and delete named parties. |
| `queue.ts` | Matchmaking — the queue, the 5-second re-check, and the power/Elo windows. **A single file, not a `queue/` directory.** |
| `game.ts` | The `/services/game` long-poll that delivers pushed data to clients. |
| `lobby.ts` | The 8 lobby endpoints (invite / uninvite / exit / join / decline / options / ready / unready) — kept in memory only. |
| `chat.ts` | Chat message relay. |
| `download.ts` | Game-client download routes, which no request can reach (#308). |
| `downloadPage.ts` | The official download page at `/download` (#465), and the newest setup file's version at `/download/version` (BSF-Client #139), both outside `/services`. |
| `*.test.ts` | `activityStats.test`, `matchmaker.test`, `matchmaker0058.test`, `matchmakerTick.test`, `queue.test`. |

> **#82 deviation:** the doc-gaps issue originally listed a `src/services/queue/README.md`, but queue is the single file `queue.ts`, so its orientation lives here instead.

**More detail:** [`gameFlow.md`](../../docs/gameFlow.md) (battle + matchmaking lifecycle) · [`serverEndpoints.md`](../../docs/serverEndpoints.md) (every route).

**Gotchas** (full list in [`docs/FAQ.md`](../../docs/FAQ.md)):

- Express strips the `/services` prefix inside the routers — match on `/session/...`, not `/services/session/...`.
- The session key is the **last** part of the URL path (the unit-colour and Steam-overlay addresses put something after it — `docs/client-contract.md` -> R5). The sign-in address needs none: the `11` in `/auth/login/11` is the game's protocol version, not a key.
- Only one long-poll runs per session at a time (`pollingActive`).
