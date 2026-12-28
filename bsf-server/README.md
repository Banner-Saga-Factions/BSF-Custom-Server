# Banner Saga Factions — Community Server

A Node.js / TypeScript reimplementation of the Banner Saga Factions multiplayer backend. Reverse-engineered from Fiddler captures of the original Stoic servers in 2022. Supports Steam authentication, matchmaking, 2-player battle synchronization, and Proving Grounds roster management.

**Status:** 🟢 Operational — Steam auth, matchmaking, battle sync, renown awards, and Proving Grounds are functional on a single GCP e2-micro instance.

---

## 🗺️ Start Here

| If you want to… | Read |
|---|---|
| Run a local server | The [Quick Start](#-quick-start) below |
| Start our rebuilt game against that server | `bsf-client/README.md` → "How to launch the rebuilt game" ([local](../bsf-client/README.md#how-to-launch-the-rebuilt-game) \| [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/README.md#how-to-launch-the-rebuilt-game)) |
| Contribute code, run tests, push a PR | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Understand how the server is built | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Understand the game client this server talks to | `bsf-client/docs/client-overview.md` ([local](../bsf-client/docs/client-overview.md) \| [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/client-overview.md)) |
| Deploy to GCP / Docker / Caddy | [docs/Deployment.md](docs/Deployment.md) |
| Set up the server's nightly backup and address updater | [deploy/README.md](deploy/README.md) |
| Work out why something is behaving oddly | [docs/FAQ.md](docs/FAQ.md) |
| **Anything else** — the shape of a message, a database column, an HTTP code, the security model, whether an idea has been looked at | **[docs/README.md](docs/README.md)** says which of the 32 documents answers which question |

---

## 🛠️ Tech Stack

| Layer | Choice |
|---|---|
| Runtime | **Node.js ≥ 24** (see `package.json` → `engines`) |
| Language | TypeScript 4.8 |
| Web framework | Express.js 4 |
| Database | **`node:sqlite`** (Node built-in — no native binaries) |
| Real-time messaging | HTTP long-polling (`async-mqtt` is installed for a planned MQTT migration but not yet wired into runtime paths) |
| Reverse proxy / TLS | Caddy 2 (production only, via `docker-compose.yml`) |
| Target host | GCP e2-micro (1 GB RAM, free tier) |

---

## ⚡ Quick Start

### Prerequisites

- Node.js **24 or newer** — `node --version` must report `v24.0.0+`
- Yarn — `npm install -g yarn`
- Git

> No database server to install. SQLite is built into Node 22.5+ via `node:sqlite`; the DB file is created automatically on first run.

### 1. Install

```bash
git clone https://github.com/Banner-Saga-Factions/BSF-Custom-Server.git
cd BSF-Custom-Server/bsf-server
yarn install
```

### 2. Configure

```bash
cp .env.example .env
```

Open `.env` and set **`JWT_SECRET`** — the server will refuse to start without it. Generate one with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

`.env.example` is the canonical list of every variable the server reads. Other variables (`DB_PATH`, `BSF_DOMAIN`, `DISCORD_*`) are optional for local dev.

### 3. Run

**Windows:**

> **Path note:** Replace `$env:USERPROFILE\Code\BSF\bsf-server` with your actual clone path if different.

```powershell
cd $env:USERPROFILE\Code\BSF\bsf-server ; yarn build ; .\start-server.bat
```

**Linux / macOS:**
```bash
yarn build
node ./build/index.js
```

The server listens on `http://localhost:8082` and creates `./data/bsf.db` (SQLite, WAL mode) on first request.

### 4. Verify

```powershell
cd $env:USERPROFILE\Code\BSF\bsf-server ; yarn test
```

All tests pass. If they fail in a fresh checkout, your environment is wrong — check Node version and `yarn install` output before continuing.

For an end-to-end smoke test (login → queue → match), with the server running:

```bat
test-2p-match.bat
```

---

## What Works Today

<details>
<summary>Click to expand</summary>

**✅ Implemented**
- Steam authentication & 32-bit `account_id` derivation
- HTTP long-polling data delivery (5 s timeout, `/services/game/:session_key`)
- Matchmaking on power and rating, with each waiting player's tolerance widening the longer they wait
- Battle lifecycle: ready → deploy → sync → move → action → kill → exit
- Endgame: kill tracking, Elo rating, renown awards (WIN + per-kill + situational bonuses), `battle` table persistence
- Proving Grounds: party arrangement, unit promote/rename/retire/hire, stat upgrades, barracks expansion
- Idle session eviction (30 min) and queue eviction (5 min)
- `/health` liveness endpoint
- Docker + Caddy production stack
- Signing in through Discord when Steam is not available (server side done in #251: the game shows a code, the player confirms it in the browser and signs in to Discord; our rebuilt Windows game ships with it, BSF-Client #2)

**🔴 Not yet**
- Explicit user registration (accounts auto-created on first Steam login)
- Full achievement tracking (placeholder deltas only)
- MQTT real-time transport (library installed; not yet integrated)

</details>

---

## 🤝 Community

- **Discord:** [Banner Saga Discord](https://discord.gg/Jf3FNpV8gv) — `@Pieloaf#1999`
- **Issues:** [GitHub Issues](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues) · **Roadmap:** [What's coming](https://github.com/orgs/Banner-Saga-Factions/projects/3/views/8) on the BSF Roadmap board
- **Windows installer, with our changes (pick this for most players):** [our download page](https://bsf-server.duckdns.org/download), which also shows the setup file's fingerprint so you can check your copy. It does not need Steam — you can sign in with Discord.
- **Original game download (for players who own it on Steam and want the unpatched game):** [client-v1.0.1 on BSF-Client](https://github.com/Banner-Saga-Factions/BSF-Client/releases/tag/client-v1.0.1) (Adobe AIR runtime bundled — no separate install; Steam must be running, signed in to an account that owns the game).

---

*Last updated: 2026-09-09*
