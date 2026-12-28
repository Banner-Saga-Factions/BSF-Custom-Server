# Deployment Guide

> For local development setup (running the server on your own machine), see [CONTRIBUTING.md](../CONTRIBUTING.md).

This runbook has been run on real machines twice. It was written on 2026-09-01 while rebuilding the production server, and on 2026-09-02 Steps 0 to 6 and the restore were run again from nothing — a different machine, a different Google account, a different cloud project. That second run is the one that matters, because a guide can pass on the machine it was written from and still fail everywhere else: the author's machine already has the state the guide forgot to mention. It found fifteen faults; the twelve that were mistakes in this guide are corrected here.

**What the second run did not cover.** It skipped Step 2 (pointing a name at the machine) on purpose, and with it the security certificate that depends on a name, and the upload half of Step 7. It follows that **Step 6 was not run exactly as written either**: its certificate check cannot pass on a machine that never asked for one, and its two outside probes were aimed at the test machine's own address over plain `http://` rather than at a name. So nothing here about certificates, a real upload, or the hostname form of those probes has been checked by doing it.

None of that is true of the *live* server, which has a name, a certificate and a nightly upload that runs on its own. "Not run" here means **not re-run on a second machine by somebody else**, which is the thing this guide is being judged on.

---

## SQLite Integration Status

| Item | Status |
|---|---|
| Database driver | `node:sqlite` (Node.js 22.5+ built-in — no npm package, no native binaries) |
| Schema init | Auto-runs from `src/db/connection.ts` on every startup (`CREATE TABLE IF NOT EXISTS`) |
| Required env vars | `DB_PATH` (default: `./data/bsf.db`) + `JWT_SECRET` |
| Docker volume | `db-data` mounted at `/data` — persists across container restarts |
| Test impact | None — the test suite mocks `src/db/connection.ts` entirely |

---

## Deploying to GCP e2-micro (Free Tier)

### What the free tier actually covers

Google's Always Free list for Compute Engine has exactly three entries relevant here (checked 2026-09-01 against [the Always Free page](https://docs.cloud.google.com/free/docs/free-cloud-features)):

- **one** non-preemptible `e2-micro` instance per month, in `us-west1`, `us-central1`, or `us-east1`
- **30 GB-months** of standard persistent disk
- **1 GB** of outbound traffic from North America per month

Three things people assume are covered but are **not**:

- **Disk snapshots.** The current Always Free list carries no snapshot allowance (checked 2026-09-01). Do not plan around it, and as with the IP address, confirm against your own billing rather than trusting this line. It is why the backup below uses a storage bucket rather than a snapshot schedule.
- **The external IP address.** Not listed, so it bills at standard rates. Check what yours actually costs in the billing console's cost table rather than trusting any figure quoted here.
- **Anything beyond one instance.** A second `e2-micro` running at the same time draws on the same monthly pool of hours, so both stop being free partway through the month.

> **"GB-months" is storage multiplied by time, not a monthly transfer quota.** Google's own gloss: *"5 GB-months of regional storage (US regions only) per month, which corresponds to the storage of 5 GB of data for a period of 1 month."* Holding 10 GB for two weeks costs the same as holding 5 GB all month. So **stored bytes that never exceed 5 GB at any moment cannot exceed 5 GB-months in that month** — no averaging needed. Two things that measurement has to account for, though: the allowance is per **billing account**, not per bucket, and by default a deleted object stays billed for another seven days while being hidden from listings. Step 7 turns that behaviour off so the check is honest.

### VM Specification

| Field | Value | Why it matters |
|---|---|---|
| Machine type | `e2-micro` (2 shared vCPUs, 1 GB RAM) | Custom machine types do not qualify for the free tier |
| Region | `us-central1`, `us-west1`, or `us-east1` | The free tier applies only in these three |
| Boot disk | Debian 12 (bookworm), 30 GB **standard** persistent disk (`pd-standard`) | Balanced (`pd-balanced`) and SSD disks are **not** free; premium OS images such as Windows Server carry licence fees |
| Network tier | **Standard** | Premium tier is not covered by the free allowance |
| Cost | **$0/month** for compute and disk (see the external IP note above) | |

The production VM as deployed:

| Field | Value |
|---|---|
| Name | `bsf-server-vm` |
| Zone | `us-central1-a` |
| External IP | `35.209.221.226` — **ephemeral**, see Step 2 |
| Hostname | `bsf-server.duckdns.org` |
| OS | Debian 12 (bookworm) |

> **This workstation's `gcloud` default zone is `us-central1-f`**, which is *not* where the VM lives. Always pass `--zone=us-central1-a` explicitly; a bare `gcloud compute ssh bsf-server-vm` looks in the wrong zone and fails.

### Architecture

```
Internet clients
     │ HTTPS :443 / HTTP :80
     ▼
┌──────────────────────────────────────────────┐
│  GCP e2-micro VM                             │
│  ┌────────────────────────────────────────┐  │
│  │  docker compose                        │  │
│  │  ┌─────────────┐  ┌─────────────────┐ │  │
│  │  │ caddy:2     │  │ app (node:24)   │ │  │
│  │  │ :80 / :443  │──▶ :8082 (internal)│ │  │
│  │  │ Let's Encrypt│  │ db-data volume  │ │  │
│  │  └─────────────┘  └─────────────────┘ │  │
│  └────────────────────────────────────────┘  │
└──────────────────────────────────────────────┘
         ▲
         │  --server https://your.domain.here/
   Game clients (Windows / Steam)
```

Port 8082 is **not** exposed externally. Only ports 80 and 443 are open; Caddy proxies all traffic to the app container.

---

### Know which machine you are on

Every step below runs either on **your workstation** or on **the VM**, and the same command in the wrong place fails in confusing ways. The shell prompt tells you which:

| Prompt looks like | You are on | Commands need |
|---|---|---|
| `PS C:\…>` | your Windows workstation | the `gcloud compute ssh …` wrapper |
| `rleyb@bsf-server-vm:~$` | the VM | no wrapper — run them bare |

Running `gcloud compute ssh` *from* the VM makes it try to connect to itself and fail with **"Request had insufficient authentication scopes"** — a message about permissions, for a problem that is really about location. (The VM's identity deliberately has no Compute Engine access.) This is the same class of mistake as pitfall #1 below, from the other direction.

To open a session:

```bash
gcloud compute ssh bsf-server-vm --zone=us-central1-a
```

**If the session times out on the test machine, your own internet address has probably changed.** The standing test machine lets SSH (port 22) and the game (port 80) in from one address only, so a new home address gets no answer at all. Look yours up with `curl https://api.ipify.org`, then point each of the machine's three rules at it: `default-allow-ssh`, `default-allow-http-https` and `bsf-dr-allow-http-ws`. On your workstation, in PowerShell:

```powershell
gcloud compute firewall-rules update default-allow-ssh --source-ranges=<your-address>/32 --project=bsf-test-servers --account=<you@example.com>
```

Measured on `bsf-guide-test` on 2026-11-18. Production let the same new address in, so this is how the test machine is set up, not a fault on both.

---

### Know which shell you are in

The other half of the same question, and it costs more than it looks. Every block below runs in one of two shells, and they are not interchangeable:

- **On your workstation that is PowerShell.** Blocks marked `powershell` are written for it.
- **On the VM that is a Linux shell.** Everything inside an SSH session is Bash.

The cloud commands in Steps 0 and 1 run on your **workstation**, as do Step 7's bucket setup commands (the rest of Step 7 runs on the VM). They are written for PowerShell — each on a single line, with commas quoted — because two Linux-style habits break when pasted into PowerShell:

- **A trailing `\` joins two lines in Bash and means nothing in PowerShell.** If you copy a multi-line command from Linux docs or wrap one with `\`, paste it as a single line, or the first line runs on its own and the rest runs as a separate, broken command.
- **A value containing commas must be quoted.** PowerShell reads a bare comma as its list-building operator, so it takes the comma-joined value apart and hands the tool one item where you meant several. The tool then complains that your list is invalid when the list is fine, and you go looking in the wrong place.

So the rule is: **quote every value that contains a comma** — no exceptions, and do not go looking for a list of which ones. Every such value below is written with its quotes already on and they must keep them. That covers the access-scope list, `--tags`, `--target-tags`, `--allow` and every `--format` expression, which is more places than anyone remembers, which is why the rule is stated instead of the list.

They fail differently and not one of the messages mentions quoting: the scope list is called invalid, a firewall rule is told it must be "of the form PROTOCOL[:PORT[-PORT]]", and a tag list is refused as an invalid value for one numbered item. A `--format` expression is worse still — the brackets make it a shell syntax error that stops the whole pasted block before anything runs. The first three were reproduced on a real machine on 2026-09-03.

---

### Know which project you are aimed at

**Most commands in this guide do not name a project** — only the handful that spell out `--project` do, and every other one uses whichever project your tools are currently pointed at. If you only ever have one, nothing here applies to you and you can skip this.

If you have more than one — a spare machine, a test rebuild, a second account — this becomes the most dangerous of the three questions on this page, because the other two fail loudly and **this one can succeed**. A command meant for a test machine, run while your tools are aimed at the live one, does what you asked to the wrong server.

So whenever more than one exists, name all three every time — which account, which project, which zone:

```bash
gcloud compute ssh <machine> --zone=<zone> --account=<you@example.com> --project=<project>
```

Two habits make that reliable:

- **Keep a separate named configuration per project** (`gcloud config configurations create …`) and never change which one is active. Naming the account and project on every command then means nothing depends on that setting at all.
- **Give the test machine a different name from the live one.** If a `--project` is ever forgotten, the command fails with "not found" instead of quietly succeeding against the live server. That safeguard is only worth anything while the names differ.

This is how a whole second server was built alongside the live one on 2026-09-02 without touching it.

---

### Step 0: Provision the VM

Skip this if the VM already exists.

**On a brand-new project, switch Compute Engine on first.** It is off until you turn it on, and the first command you run otherwise stops and asks you to enable it before you have created anything. Confirmed the hard way on a fresh project, 2026-09-02:

```powershell
gcloud services enable compute.googleapis.com --project=<PROJECT_ID>
```

Check in the billing console that a billing account is linked to the project as well. Free-tier usage still needs one.

One-time network setup next, only if the project has no default VPC network:

```powershell
gcloud compute networks create default --subnet-mode=auto
```

Then create the instance. Every flag here is load-bearing for the $0 outcome:

```powershell
gcloud compute instances create bsf-server-vm --zone=us-central1-a --machine-type=e2-micro --image-family=debian-12 --image-project=debian-cloud --boot-disk-type=pd-standard --boot-disk-size=30GB --network=default --network-tier=STANDARD --tags="http-server,https-server"
```

Confirm it came up as intended. This catches a silently upgraded disk type or network tier, which are the two easiest ways to leave the free tier without noticing:

```powershell
gcloud compute instances list --filter="name=bsf-server-vm"
gcloud compute disks describe bsf-server-vm --zone=us-central1-a --format="value(type.basename(),sizeGb)"
gcloud compute instances describe bsf-server-vm --zone=us-central1-a --format="value(networkInterfaces[0].accessConfigs[0].networkTier)"
```

Expect `pd-standard`, `30`, and `STANDARD`.

#### If the server will back up to Cloud Storage, widen its access now

Do this **before** DNS and before the first start, because it forces a restart that can change the machine's address. See Step 7 for what the backup does; this is only the permission half.

An **access scope** is a ceiling on what a VM's built-in identity may do, applied on top of ordinary permissions. A fresh VM gets read-only storage access, so backup uploads fail — and changing it requires the instance to be **stopped**:

```powershell
gcloud compute instances stop bsf-server-vm --zone=us-central1-a

gcloud compute instances set-service-account bsf-server-vm --zone=us-central1-a --scopes="https://www.googleapis.com/auth/devstorage.read_write,https://www.googleapis.com/auth/logging.write,https://www.googleapis.com/auth/monitoring.write,https://www.googleapis.com/auth/service.management.readonly,https://www.googleapis.com/auth/servicecontrol,https://www.googleapis.com/auth/trace.append"

gcloud compute instances start bsf-server-vm --zone=us-central1-a
```

> **Leave the middle command on one line, and leave the quotes on.** Both are load-bearing on Windows and neither can be tidied away. Unquoted, PowerShell takes the comma-joined list apart and hands the tool one item, which is then refused as *"One or more of the service account scopes are invalid"* — an accusation aimed at the part that is correct. Split across lines in the Linux style, the trailing `\` does nothing in PowerShell and the command runs in halves. Both were reproduced on 2026-09-02, and this is the worst possible place to meet them: the machine is **stopped** while you work it out.

That list swaps read-only storage for read-write. It is **not** a superset of what a fresh VM starts with — a new Debian 12 `e2-micro` has seven scopes and this list has six, so the message-queue scope is dropped. Nothing here uses it. Measured either side of the change, 2026-09-02. Use the full scope URLs — the short aliases are inconsistent (`storage-rw` is accepted, `trace-append` is not).

> **Note the address the instance comes back with.** `start` prints it on its last line — `Instance external IP is …` — so there is no need to look it up. Stopping a VM releases an ephemeral IP, and the replacement may differ. It happened to come back unchanged on 2026-09-01, but that is luck, not a rule.

### Step 1: Firewall Rules

Creating the VM with `--tags=http-server,https-server` only labels it; the rules that act on those labels must exist in the network. Check first:

```powershell
gcloud compute firewall-rules list --format="table(name,allowed[].map().firewall_rule().list(),sourceRanges.list(),targetTags.list())"
```

You need inbound SSH, and inbound HTTP/HTTPS aimed at those tags. If they are missing:

```powershell
gcloud compute firewall-rules create default-allow-ssh --network=default --allow=tcp:22 --source-ranges=0.0.0.0/0

gcloud compute firewall-rules create default-allow-http-https --network=default --allow="tcp:80,tcp:443" --target-tags="http-server,https-server" --source-ranges=0.0.0.0/0
```

Port 8082 does **not** need a rule — it is internal to the Docker network.

**If you later narrow the SSH rule, the deploy scripts still have to get in.** They run every command on the machine over `gcloud compute ssh` from your workstation (`scripts/deploy-common.ps1` → `Invoke-OnVm`), without `--tunnel-through-iap`. A rule limited to your own address works until that address changes; the test machine shows the symptom, a timeout (see *Know which machine you are on*). A rule limited to the address range of Google's Identity-Aware Proxy (IAP, a Google service that can carry SSH to a machine without opening it to the whole internet) needs the scripts, and every `gcloud compute ssh` in this guide, to pass `--tunnel-through-iap` first. Give the test machine the same rule and try a deploy to it before changing production's.

### Step 2: Point Your Domain at the VM

Create an **A record** — the DNS entry mapping a name to an address — pointing your hostname at the VM's external IP:

```
A   bsf-server.duckdns.org   →   35.209.221.226
```

Caddy cannot obtain a certificate until this resolves correctly, because the stock Caddy image uses the challenges where Let's Encrypt proves you control the name by connecting to it. (There is a DNS-based challenge that needs no A record at all, but it requires a Caddy build including your DNS provider's plugin, which `caddy:2-alpine` does not have.) Check from your own machine before going further:

```bash
nslookup bsf-server.duckdns.org 8.8.8.8
```

> **No domain yet?** A free [DuckDNS](https://www.duckdns.org/) subdomain works. Sign in, create a subdomain, enter the VM's external IP. When you buy a real domain later, update `BSF_DOMAIN` in `.env` and run `docker compose up -d --force-recreate caddy`.

#### The address is ephemeral — install the updater

**No static IP is reserved for this VM.** The address is ephemeral: stopping the instance *releases* it, and starting it again assigns a new one with no guarantee you get the same address back — including during the access change in Step 0. When that happens the hostname points at nothing while the server keeps running perfectly, so every check of the *server process* comes back healthy. That is what makes it slow to diagnose, and worth automating away.

The VM can still tell you, if you know to ask. Compare the address GCP thinks it has against what the hostname resolves to:

```bash
curl -H 'Metadata-Flavor: Google' \
  http://metadata.google.internal/computeMetadata/v1/instance/network-interfaces/0/access-configs/0/external-ip
getent hosts bsf-server.duckdns.org
```

> **Two commands both called "restart", with opposite consequences.** `gcloud compute instances stop` then `start` releases the address. `gcloud compute instances reset` keeps it (along with attached disks and machine type) — it is a hard power-cycle rather than a shutdown. A reboot issued from inside the guest OS also keeps the address, because the instance never leaves the running state, as does live migration during host maintenance.

The updater tells DuckDNS "whatever address this request came from is my address", every five minutes and on every boot. Nothing has to discover the VM's public IP, because the one machine that reliably knows it is the server being told.

It is a real file in the repository — [`deploy/duckdns-update.sh`](../deploy/duckdns-update.sh), with its schedule in [`deploy/duckdns.service`](../deploy/duckdns.service) and [`deploy/duckdns.timer`](../deploy/duckdns.timer), and the token helper beside them at [`deploy/duckdns-set-token`](../deploy/duckdns-set-token). All four are put in place by the install step at the end of Step 4, which is the earliest point they can be: the repository is not on the machine until then.

Once they are installed, three commands claim the name. The timer is deliberately **not** switched on by the installer, because switching it on is what claims the name:

```bash
sudo nano /etc/bsf-deploy.conf     # set DUCKDNS_DOMAIN — the label only, no .duckdns.org
sudo duckdns-set-token             # stores the token, then proves it works
sudo systemctl enable --now duckdns.timer
```

`duckdns-set-token` prompts without echoing, refuses anything that is not a 36-character identifier, writes it root-only to `/etc/duckdns/token`, and immediately tests it. The updater itself refuses to run while `DUCKDNS_DOMAIN` is empty rather than guessing a name — which is what stops a second machine quietly taking the address of the first.

**Validate at the point of entry, not at the point of use.** Without the shape check, a mis-paste is accepted silently and surfaces five minutes later as `curl: (3) URL using bad/illegal format` in a system log — an error from a different program that mentions neither DuckDNS nor tokens. This is the same principle as the server refusing to start without a `JWT_SECRET`.

> **Pasting into the SSH window:** `gcloud compute ssh` on Windows uses PuTTY, where **Ctrl+V does nothing**. Paste with **right-click** or **Shift+Insert**. When input is hidden, a failed paste looks identical to a program ignoring you.

> **Your first connection after any stop and start may refuse to go through, and it is the one place in this guide that stops and waits for an answer.** Addresses released by a stopped machine get handed out again, so your workstation may be remembering a *different* machine's key for the address yours has just picked up. On Windows that arrives as a red **"POTENTIAL SECURITY BREACH!"** followed by *Update cached key?* — which nothing can answer for you, and which sits there for ever in a script. Expected here rather than alarming: you changed which machine holds that address a minute ago. Clear the remembered entry for that address under `HKCU:\Software\SimonTatham\PuTTY\SshHostKeys` and reconnect. Met on 2026-09-03, immediately after the restart Step 0 forces.

> **Treat the token as a credential.** It can repoint any of your subdomains, so anyone holding it could aim your hostname at a machine of their own and receive your players' logins. If it is ever exposed — pasted into a chat window, committed, logged — recreate it at duckdns.org and set the new one.

### Step 3: Prepare the VM

```bash
# 2 GB swap — the Docker build needs more memory than this machine has.
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -m   # confirm ~2048 under Swap
```

Without swap the build exhausts the 1 GB of RAM and the SSH session freezes rather than reporting an error (pitfall #7). If `/swapfile` already exists **and swap is already on** — `free -m` shows about 2048 — the first four lines are done and will each refuse if you re-run them, saying in turn that the file is busy, that it is mounted, and that the device is busy. Harmless, but pointless. **Run the last line anyway**: it is what makes swap come back after a reboot, it is safe to run twice, and somebody who turned swap on by hand has almost certainly never run it. If the file exists but swap is *off*, `sudo swapon /swapfile` first (pitfall #8).

The check on the boot-configuration line is there so that running this step twice is harmless. Without it, a second pass silently adds a second copy of the same line.

Then install Docker **from Docker's own package repository**:

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

sudo usermod -aG docker $USER
exit   # the group only applies to a new login session — reconnect
```

**Why Docker's repository and not the distribution's?** `docker-compose-plugin` is Docker's own package name, and neither Debian nor Ubuntu publishes anything called that — so `apt-get install docker.io docker-compose-plugin` fails on both. Ubuntu *does* ship Compose v2, under the different name `docker-compose-v2` (in the *universe* component); Debian ships no Compose v2 package at all. Using Docker's repository means both distributions follow identical steps and both track upstream versions. On Ubuntu, substitute `ubuntu` for `debian` in the two URLs above; everything else is the same.

After reconnecting, `docker ps` must work without `sudo`. If it reports *permission denied … docker.sock*, the group has not taken effect — exit and reconnect again (pitfall #6).

### Step 4: Clone and Configure

```bash
git clone https://github.com/Banner-Saga-Factions/BSF-Custom-Server.git
cd BSF-Custom-Server/bsf-server
cp .env.example .env
```

> **The path has two levels.** `docker-compose.yml`, `Dockerfile`, `Caddyfile` and `.env.example` all live in `bsf-server/` inside the repository, **not** at its root. Running compose from the root fails with "no configuration file provided".
>
> The directory name also sets Compose's project name, and therefore the prefix of every volume it creates. That is what caused pitfall #10; the `db-data` volume now pins `name: bsf-server_db-data` so a future move cannot strand the data.

Set these two values in `.env`:

```
JWT_SECRET=<output of: openssl rand -hex 32>
BSF_DOMAIN=bsf-server.duckdns.org
```

Generate the secret **on the VM** so it never passes through a chat window, a shell history, or a clipboard. Run `chmod 600 .env` afterwards.

**Then check it really changed**, because nothing else will:

```bash
grep -q 'replace-with-a-strong-random-secret' .env && echo "STOP - the signing key is still the published placeholder"
```

The server refuses to start when this value is *missing*, and that check is the only one there is. The placeholder it ships with is not missing — it is a real string, published in a public repository — so a server left holding it starts perfectly and signs every player's session with a key anyone can look up. Nothing anywhere tests the value's strength.

**A third value turns on the check of Steam sign-ins (#326), and a public server should have it:**

```
STEAM_WEB_API_KEY=<your key>
```

When the game signs in through Steam it sends a Steam number and a proof that the player owns it. With this key the server asks Steam whether the proof is genuine and whose it is, and refuses a real Steam number that fails. **Without the key the server still starts, and checks nothing.** The key is free: sign in at `https://steamcommunity.com/dev/apikey` with a Steam account and type the server's domain. It needs no publisher rights (measured 2026-10-12). Treat it like the signing key: paste it on the VM, never into a chat.

When the server starts, the log says which state it is in, on one line starting `[CONFIG] Steam proof check:`:

| The line goes on | Meaning |
|---|---|
| `ON` | Real Steam numbers are checked, and Steam accepted the key. |
| `ON -- but Steam could not be reached to test the key.` | Real Steam numbers are checked, but the key is not proven until a real Steam player signs in. |
| `OFF -- ...` | No key is set. Nothing is checked. |
| `KEY REJECTED -- ...` | Steam does not accept the key. **Every real Steam player is turned away**, and told to try again later (#391), until it is corrected. |

When a deploy replaces the container, the deploy scripts read that line; a deploy that leaves the server running does not trust its start-up lines and prints "not checked". With the check on they also try a made-up proof and expect it to be refused, and warn when Steam could not be asked during the check itself (#391), or could not be reached at start-up, since the key is then not proven; with no key they print "not checked"; a rejected key fails the deploy check. Two limits are in [`security.md`](./security.md) → *What is NOT protected today*: made-up small numbers are never checked, and while Steam itself is unreachable real Steam players cannot sign in.

Three values you do **not** need to set:

- **`DB_PATH`** — `docker-compose.yml` sets it to `/data/bsf.db` in its `environment:` block, and a Compose `environment:` entry overrides anything from `env_file:`. The `DB_PATH` line inherited from `.env.example` is therefore ignored, which is harmless.
- **`NODE_ENV`** — the `Dockerfile` bakes in `production`. Do not add it to `.env`; setting it to anything else enables the debug routes (see Step 6).
- **`TRUST_PROXY`** — `docker-compose.yml` sets it to `true` in the same `environment:` block, and for the same reason it overrides `.env`. It tells the server that Caddy takes the traffic first, so the cap of five sign-ins a minute counts each player rather than counting everybody as Caddy (#284). It belongs in the Compose file because that file is what puts Caddy there; setting it by hand is only for somebody running the server a different way, behind a proxy of their own. Do **not** set it where nothing is in front — the forwarded address is an ordinary header, so a player could then choose which cap they are counted under.

#### Install the scheduled jobs

The nightly backup, the address updater, the helper that stores the naming-service token and the four schedule files are real files in the repository, at [`deploy/`](../deploy/README.md). Install them from the checkout you just made rather than typing them out:

```bash
sudo ./deploy/install.sh
```

It works out where the checkout is from its own location, so there is no path to edit. **It switches nothing on.** That is a safety decision rather than tidiness — enabling the address updater is what claims the public name, and an installer that did it automatically could point every player at the wrong machine. The reasoning is in [`deploy/README.md`](../deploy/README.md).

Then open `/etc/bsf-deploy.conf` and set `BUCKET` to the bucket **this** server should upload to. Leave `DUCKDNS_DOMAIN` empty unless this machine genuinely owns the public name.

> **This is why the two steps that use these files sit either side of it.** Step 2 above describes the address updater but cannot install it, because the repository is not on the machine until this step. Step 7 below enables the backup. Both point back here.

### Step 5: Build and Start

```bash
docker compose up -d --build
```

The first run builds the image and takes 2–4 minutes on this hardware. Subsequent starts are instant (`docker compose start`).

> **Build from source; do not pull the published image.** The workflow that publishes `docker.pieloaf.com/bsf-server:latest` sits at `bsf-server/.github/workflows/`, but GitHub only runs workflows from `.github/workflows/` at the **repository root** — so it has not run since **2 May 2026**, the day before the reorganisation moved it out of the root. Worse, every one of its 29 recorded runs was a pull-request run, and the workflow blocks pushing except on `main` — so nothing is known to have published that image from this repository at all. Treat the tag's contents as *unknown*, not merely old. Tracked as [#228](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/228).

### Step 6: Verify

On the VM:

```bash
docker compose ps                                   # app and caddy both Up
docker compose logs app | grep BOOT
docker compose logs caddy | grep -i "certificate obtained"
docker compose exec -T app sh -c 'ls -la "$DB_PATH"'
```

What good looks like:

- **`docker compose ps`** → both `app` and `caddy` show **Up**.
- **`[BOOT] NODE_ENV=production trust_proxy=1`, and *no* line reading "debug routes are ENABLED".** `trust_proxy=1` is the part that says the server is using the address Caddy forwards, so the cap of five sign-ins a minute counts each player rather than counting everybody as Caddy (#284). `trust_proxy=false` behind Caddy means every player shares one cap of five sign-ins a minute.
- **No `[BOOT]` line at all, straight after a start, means the app never started**, not that the log is quiet. On a server that has been running a while it proves nothing: the log is capped at five files of 10 MB and the oldest lines, the start-up among them, are dropped (`docker-compose.yml`, #377), so check `docker compose ps` instead. It refuses to start when the signing key is missing, or when the proxy setting has a value it does not recognise, and that refusal happens before the `[BOOT]` line is printed. Read `docker compose logs app` without the filter — the reason is the line beginning `Error:`, above the stack trace and the closing `Node.js` version banner.
- **The debug-routes line is a security check, not a health check.** Outside production the server exposes routes that cap how many units enter a battle, shorten turn clocks, and adjust renown. Two of the three require **no session at all** — not an expired one, not any — so a server booted in the wrong mode hands those controls to anonymous callers on the internet while looking completely healthy.
- **`certificate obtained successfully`** from Caddy. The lines just before it mentioning "no account … is known to us" are normal first-run noise, not errors.
- **`bsf.db` exists** at `/data/bsf.db`.

Then from your **workstation**, confirming the whole public path — DNS, TLS, proxy, app.

> **Put your own address in both of the commands below.** They used to name the live server. Left as they were, a second person checking their own rebuild would have been sending both probes to *ours*, getting correct answers back, and learning nothing about the machine they had just built — a pass that proves nothing, which is worse than a failure. If your machine has no certificate, use `http://<its address>/` instead and skip the certificate check above.

```powershell
Invoke-RestMethod -Method Post -Uri "https://your.domain.here/services/auth/login/11" `
  -ContentType "application/json" -Body '{"steam_id":"123456"}'
```

A reply containing a `session_key` means the full stack works. Use `Invoke-RestMethod` in PowerShell, not `curl` — PowerShell passes backslash escaping through literally, so the JSON body arrives malformed.

Finally, check the debug gate from outside as well. Do **both** checks, because they fail in different directions: a 404 cannot distinguish "the routes are off" from "the request never reached this container", and the log line cannot distinguish "this container" from "whichever container is actually serving port 443".

```powershell
try {
    Invoke-WebRequest -Method Post -Uri "https://your.domain.here/debug/party-limit" -UseBasicParsing
    Write-Host "FAIL - the debug routes answered. They must not be reachable."
} catch {
    Write-Host "Status: $($_.Exception.Response.StatusCode.value__)"   # want 404
}
```

This **must** print 404.

> **The `try`/`catch` is what makes this check mean anything.** `Invoke-WebRequest` treats any non-success reply as an error and stops, so written plainly this security check shows a red error message whether the debug routes are shut or the request never arrived at all. Both look like a failure, and neither tells you which. Catching the error turns it back into a number you can read.

> **It has to be a POST.** These routes are POST-only, so a GET returns 404 whether the debug block is enabled or not — checking the URL in a browser passes the test on a wide-open server. The same applies to the login endpoint below: `wget` and a browser both issue GET and get a 404, which is not a fault.

### Step 7: Back Up Off the Machine

**The database must be copied somewhere the VM's own destruction cannot reach.** On 2026-09-01 the production VM was deleted by accident. It held the only copy of every account, rating and battle record — including the backup archives an earlier version of this guide told you to write to `~/bsf-backups`, a backup living on the machine it protects. There were no snapshots, nothing was recoverable, and the player base restarted from empty.

A compressed copy of this database is a few kilobytes, so a Cloud Storage bucket holds a fortnight of history well inside the free allowance.

**Create the bucket**, pinned to `us-central1` (inside the free-tier region list), and expire objects after 14 days so stored bytes stay bounded:

```powershell
gcloud storage buckets create gs://bsf-community-server-db-backups --location=us-central1 --default-storage-class=STANDARD --uniform-bucket-level-access

[System.IO.File]::WriteAllText("$env:TEMP\lifecycle.json", '{"rule":[{"action":{"type":"Delete"},"condition":{"age":14}}]}')
gcloud storage buckets update gs://bsf-community-server-db-backups --lifecycle-file "$env:TEMP\lifecycle.json"

# Turn OFF soft delete. It is ON by default with a 7-day retention, which keeps
# deleted objects billed for a week AND hides them from listings -- so the size
# check below would under-report what you are actually paying for.
gcloud storage buckets update gs://bsf-community-server-db-backups --clear-soft-delete
```

**Give the VM's identity permission to write to it.** Both an access scope and an IAM role must allow the write, and the error message does not say which one refused. Check what the service account already has before adding anything — Google often grants the default Compute Engine service account the project-wide **Editor** role, which covers object writes on its own:

```powershell
gcloud projects get-iam-policy <PROJECT_ID> --flatten="bindings[].members" --filter="bindings.members:<PROJECT_NUMBER>-compute@developer.gserviceaccount.com" --format="value(bindings.role)"
```

If that prints `roles/editor`, the scope change in Step 0 was all you needed. This deployment adds a narrower binding anyway, so backups keep working if the Editor grant is ever removed:

```powershell
gcloud storage buckets add-iam-policy-binding gs://bsf-community-server-db-backups --member=serviceAccount:<PROJECT_NUMBER>-compute@developer.gserviceaccount.com --role=roles/storage.objectAdmin
```

**The nightly job** is [`deploy/bsf-backup.sh`](../deploy/bsf-backup.sh), put in place at `/usr/local/bin/` by the install step at the end of Step 4. It asks the database software itself for one consistent copy, compresses it, checks the result really is a database before uploading anything, and keeps three recent copies on the machine. Its schedule — [`deploy/bsf-backup.timer`](../deploy/bsf-backup.timer), 03:15 UTC nightly with `Persistent=true` so a missed run catches up after downtime — is installed but not switched on:

```bash
sudo systemctl enable --now bsf-backup.timer
sudo /usr/local/bin/bsf-backup.sh      # run one now to prove it works
systemctl list-timers bsf-backup.timer
```

The script refuses to run while `BUCKET` in `/etc/bsf-deploy.conf` is still the placeholder it ships with. That is deliberate. A **missing** setting fails loudly, but a **wrong** one succeeds: it puts this machine's data into another server's history, where the file names say only when they were made and not which machine made them — so a later restore can pick up the wrong server's database without complaint.

#### Do not back this database up by copying its files

**The obvious approach is wrong, and it fails silently.** SQLite keeps recent writes in a separate write-ahead log beside the database, folding them in periodically. An archiver reads the two files at two different instants — and if a fold happens in between, the archive pairs an **old** database with a **newer** log. Restoring that replays the log onto the wrong base. The result opens without complaint and is quietly incorrect, which is worse than a backup that obviously failed.

That is not a remote possibility here. Measured on this server on 2026-09-01: `bsf.db` was **4,096 bytes** and `bsf.db-wal` was **193,672 bytes** — the log was forty-seven times the size of the database, so essentially all the data was in the part most likely to move.

Nor is it hypothetical any longer. The one archive still in our bucket that was made this way holds a database with no tables in it whatsoever; see *To restore* below for what it took to notice.

`VACUUM INTO` avoids this because SQLite does the copying and knows what a consistent moment looks like. It is one of the three methods SQLite documents as safe on a database that is in use, alongside the backup API and `sqlite3_rsync`; see [How To Corrupt An SQLite Database File](https://www.sqlite.org/howtocorrupt.html).

> **A trap worth knowing if you rewrite this.** Mounting the volume read-only (`:ro`) sounds like the safe choice and actively prevents the safe method: a write-ahead-log database cannot be opened *even for reading* on a read-only filesystem, because SQLite has to create an index file next to it. A read-only mount therefore leaves file-copying as the only option available — which is the unsafe one. Going through the container that already holds the database open sidesteps this entirely.

**Confirm you are inside the free allowance:**

```bash
gcloud storage du -s --readable-sizes gs://bsf-community-server-db-backups
```

Because the allowance is storage multiplied by time, a total that never exceeds 5 GB is sufficient — no averaging required. Two caveats on that number, though. It counts **one bucket**, while the allowance is per **billing account**, so add up every bucket you own in the free-tier regions. And it counts only what a listing can see: with soft delete enabled (the default, which the bucket creation above turns off) deleted objects keep billing for seven days while being invisible here. At a few kilobytes per night the headroom is enormous either way, but the check is only honest with soft delete off.

**To restore**, fetch the object and unpack it — it is a complete database file, so there is nothing to replay.

> **The bucket holds two shapes of archive with near-identical names, and only one of them is what this section describes.** A name ending `.db.gz` is a single compressed database file: that is what the nightly job makes, and what follows. A name ending `.tgz` is a copy of a whole folder, made by an older and unsafe method, and it needs different handling. Check the ending before you start.

```bash
gcloud storage ls gs://bsf-community-server-db-backups/
gcloud storage cp gs://bsf-community-server-db-backups/bsf-db_<TIMESTAMP>.db.gz /tmp/
cd /tmp
gzip -t bsf-db_<TIMESTAMP>.db.gz && echo "compressed stream: intact"
gzip -dc bsf-db_<TIMESTAMP>.db.gz > /tmp/restored.db
chmod 600 /tmp/restored.db          # these are real player records
sha256sum /tmp/restored.db          # note this — you will compare it after the swap
```

`chmod 600` is not optional politeness. Unpacked without it, every account on the machine can read every player's record until you tidy up.

**Check it before trusting it, on a scratch copy, while the live database is still untouched.** A restore is the wrong moment to discover an unreadable archive:

```bash
cd ~/BSF-Custom-Server/bsf-server
docker compose cp deploy/inspect-db.mjs app:/tmp/inspect-db.mjs
docker compose cp /tmp/restored.db app:/tmp/candidate.db
docker compose exec -T app node /tmp/inspect-db.mjs /tmp/candidate.db
docker compose exec -T app rm -f /tmp/candidate.db /tmp/candidate.db-wal /tmp/candidate.db-shm
```

[`deploy/inspect-db.mjs`](../deploy/inspect-db.mjs) prints two things nothing else will tell you.

- **Where this copy came from.** Two bytes near the front of the file record which of two ways the database keeps its recent changes. The nightly job always writes `1 1`, so `1 1` tells you this came from the backup job and needs nothing beside it. `2 2` is the way a running server keeps them, so a `2 2` file was taken out of a live folder — and if the companion log that belonged beside it was left behind, everything since the last fold is missing. *Read it as where the file came from, not as whether it is damaged: a `2 2` file that was closed properly is complete. Measured 2026-09-03.*
- **That the health check cannot answer that question.** A database whose log is missing reports itself perfectly healthy and is silently empty. That is not hypothetical: the oldest archive in our own bucket is exactly this. Its database file is 4,096 bytes and contains **no tables at all** — all 164,832 bytes of real data are in the log beside it, and it survives only because the folder copy happened to catch that log too. Luck, not a property of the method. Measured 2026-09-02.

Then swap it in, following *Restore from a backup* below.

**Wipe the copies when you are done**, on whichever machine you used: after the swap, or straight away if you only checked the archive. A restored backup holds every player's data, and nothing deletes it for you ([privacy-data-map.md](./privacy-data-map.md#checks-only-the-live-server-can-answer)).

```bash
rm -f /tmp/restored.db /tmp/bsf-db_*.db.gz
```

On a test machine, also remove its database volume if it holds the restore. If that machine runs the nightly backup (`systemctl is-enabled bsf-backup.timer`), its copies in `/var/backups/bsf` and in its storage bucket hold the restore too: delete them.

---

## Can somebody other than the owner rebuild this server?

Most of it, yes — and that was measured rather than assumed. On 2026-09-02 Steps 0 to 6 ran under a second Google account, on a project the usual credentials cannot even see — every step except Step 2, which was skipped so the test machine could not claim the live name — and finished with a real player signing in over the public internet, from the operator's own address. Exactly one command in the entire run needed the owner: downloading a backup.

**What a second person can do today.** Create the machine, open the firewall, install Docker, clone, build, start and verify — all of it, on their own account and in their own project. Install the scheduled jobs, and run a backup by hand; the installer works out where the checkout is from its own location, so there is no path for them to edit. And run the address updater safely without owning the name, because it starts out empty and refuses to run rather than guessing.

**What only the owner can do today.**

- **Read a backup.** The store belongs to one Google account. Without a copy of the database there is nothing to restore, so this is the one blocker that stops a second person recovering anything at all. Tracked as [#236](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/236).
- **Answer on the public name.** The naming-service token is held by one person. Without it a second server cannot take over `bsf-server.duckdns.org`, or obtain a certificate for it. Tracked as [#237](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/237).

Both are decisions rather than faults — sharing a storage bucket and sharing a naming token each carry a real security cost — so they are recorded as issues rather than settled here.

One habit is worth copying whichever way those go. Every command in the 2026-09-02 run named its account and its project explicitly, so nothing depended on which of them happened to be active at the time. That is what kept the live server untouched while a second one was built beside it. The commands in this guide name no project; supply your own.

---

## Connecting Game Clients

Our Windows setup file from 1.14.0 needs no launch options and goes to the community server by itself. With the original game, players launch the client with the `--server` flag pointing at the domain:

```
"The Banner Saga Factions.exe" --server https://your.domain.here/ --steam true --factions
```

### Connecting to the production server

```
"The Banner Saga Factions.exe" --server https://bsf-server.duckdns.org/ --steam true --factions
```

### Connecting to a server with no certificate

A test machine built with `BSF_DOMAIN=:80` has no name and no certificate, so the address is the machine's own and the protocol is plain:

```
"The Banner Saga Factions.exe" --server http://<the machine's address>/ --steam true --factions
```

Three things differ from the form above, and all three are needed:

- **`http://`, not `https://`.** Nothing is listening on the secure port and no certificate exists.
- **The trailing `/` is optional.** The game adds one if you leave it off, so both forms work. It is written here because every other example has it.
- **The machine's address, not a name**, because pointing a name at it (Step 2) is a separate job that a test machine does not need.

The pages that use cookies, signing in with Discord, `/account/delete` and `/account/computers`, do not work on such a machine: browsers keep those cookies only over https, or on `http://localhost` (#438).

> **The address changes.** It is handed out fresh each time the machine starts, so read it from `gcloud compute instances list` after any restart rather than reusing the one you had. And if the machine's firewall was narrowed to one address while testing, only that one connection can reach it — a second player will not get through until their address is added.

> **This has been done, not merely reasoned about.** On 2026-09-03 the real game client was launched against a server set to `:80` — a bare address, plain `http://`, trailing slash — and connected. Before that it was an inference from two separately proven halves, which is worth less than one run.

For a 2-player test with two real Steam accounts:

```
"The Banner Saga Factions.exe" --server https://your.domain.here/ --steam true --factions --versus_start
```

Each player runs this on their own machine. Both will enter the matchmaking queue and be matched automatically.

The PowerShell scripts (`launch-game-2p.ps1`, `launch-game-2p-quickbattle.ps1`) run both players on the same machine. They also work around two faults in the game that otherwise stop a two-player battle starting there, which is why typing the command by hand is not an equivalent test; see [`Development.md`](Development.md#two-player-local-test-same-machine). The quick-battle one needs a local server, because it relies on a debug route that a server in production mode does not have. To play against the test machine instead, use `launch-game-test-server.ps1`, which looks up the machine's current address for you.

---

## Deploying Code Changes

Every time you push a fix or new feature, follow this workflow: push to GitHub from your local machine, then **back up the database** and pull/rebuild on the VM. Always take the backup *before* rebuilding — it costs a few seconds and is your only undo button if a migration or WAL replay goes wrong.

**Two scripts run Part 2 for you, from your workstation.** `.\deploy-test.ps1` sends any branch that is on GitHub to the test machine (it defaults to the branch you are on). `.\deploy-production.ps1` sends `main`, and nothing else, to the live one. Both read the machine, project and account from `deploy-targets.local.psd1`, a file kept off GitHub; copy `deploy-targets.example.psd1` to make yours. Both show what is about to change and wait for your answer before touching anything. For production, that answer is the machine's name typed out. Production stops, unchanged, if its checkout is not on `main`, has edited files or holds commits that GitHub's `main` does not, or if the backup fails. The steps below are what the scripts do, with one difference: instead of `git pull`, they move the checkout to the exact commit they showed you. On the test machine that leaves the checkout on no branch, so Step 1's branch check and Step 3's `git pull` do not apply there. Each script's closing line says whether the rebuild put a new server in place: Docker leaves the running one alone when a deploy changes nothing inside it, such as docs or scripts. These steps are still the way to finish by hand if a script stops part-way.

### Part 1 — Local: push your changes to GitHub

```bash
git add <changed-files>
git commit -m 'description of what changed and why'
git push origin main
```

### Part 2 — VM: back up, pull, rebuild, verify

SSH into the VM first (run this from your local machine):

```bash
gcloud compute ssh bsf-server-vm --zone=us-central1-a --account=<you@example.com> --project=<project>

# For example, against the standing test machine rather than the live one:
gcloud compute ssh bsf-guide-test --zone=us-central1-a --account=<you@example.com> --project=bsf-test-servers
```

Name the zone, the account and the project every time, even where they look like
they ought to be the defaults — on this workstation they are not, and a command
left to pick for itself can quietly aim at the wrong machine. See
[Know which machine you are on](#know-which-machine-you-are-on) and
[Know which project you are aimed at](#know-which-project-you-are-aimed-at).

**Step 1 — Pre-flight check (read-only).** Confirm what's checked out and that the working tree is clean, so `git pull` fast-forwards without conflict:

```bash
cd ~/BSF-Custom-Server/bsf-server
git fetch
git branch --show-current             # must print "main" — see below if it doesn't
git log --oneline -1                  # the commit checked out right now
git log --oneline HEAD..origin/main   # what you're about to deploy (empty = already up to date)
git status --short                    # expect only untracked .env files, nothing tracked
```

If `git status` shows tracked modifications, stop and resolve them first — a dirty tree can turn the pull into a merge conflict mid-deploy.

**If the branch isn't `main`, stop before running `git pull` in Step 3.** A checkout left on some other branch — from an earlier review, an experiment, anything — makes `git pull` fast-forward *that* branch against *its own* tracked remote, not against `main`. It will happily report "Already up to date" even while the `git log HEAD..origin/main` line above shows real commits waiting, because it was never asked about `main` at all. This is not hypothetical — see pitfall #11. Fix it before continuing:

```bash
git switch main                       # or: git switch -c main --track origin/main
                                       # if this checkout has no local main branch yet
```

**Step 2 — Back up the database (no downtime).**

Run the same job the nightly timer runs. It asks the database software for one safe copy *and* sends that copy off the machine, so a deploy that goes wrong stays recoverable even if the VM itself is lost:

```bash
sudo /usr/local/bin/bsf-backup.sh
gcloud storage ls -l gs://bsf-community-server-db-backups/ | tail -3
```

If that job is not installed yet, install it now — one command, at the end of Step 4 — rather than copying the database folder by hand. Copying the folder is not safe on a database that is in use, and it is why the oldest archive still sitting in our bucket is empty; see *Do not back this database up by copying its files* in Step 7.

**Step 3 — Pull and rebuild.**

```bash
git pull                       # expect a clean fast-forward
docker compose up -d --build
```

The `--build` flag is required — without it, Docker reuses the old image and your code changes are silently ignored. The rebuild takes 2–4 minutes on e2-micro; the old container keeps serving during the build, so downtime is only the few seconds of the container swap at the end.

### How your player data survives a rebuild

A rebuild swaps the **code**, never the **data**. Three separate Docker objects are in play:

| Object | What it holds | Replaced by `up -d --build`? |
|---|---|---|
| **Image** | the compiled server code | ✅ Yes — rebuilt from your new source |
| **Container** | a running instance of the image | ✅ Yes — old one destroyed, new one created |
| **Named volume** `bsf-server_db-data` | the live `bsf.db` database file | ❌ **No — never touched** |

The database does **not** live inside the image or the container. It lives in the **named volume** — a slice of the VM's own disk that sits *outside* any container. When `docker compose up -d --build` recreates the app container, the new container re-attaches that same volume, because `docker-compose.yml` declares it:

```yaml
volumes:
  - db-data:/data        # plug the bsf-server_db-data volume in at /data
```

That one line is what preserves your data. Docker unplugs the volume from the old container and plugs it into the new one — `bsf.db` and its WAL are exactly as they were.

Think of the volume as a USB stick and the image/container as a game console: upgrading the console doesn't erase the USB stick; you just move it to the new console. **The backup from Step 2 is never read by the rebuild** — it's a photocopy of that stick in a drawer, restored by hand only if the live volume is ever damaged (see "Restore from a backup" below).

> **Mount-path changes are safe too.** If the volume's mount path changes between versions (e.g. the historical `/app/db` → `/data` move in pitfall #9), the *same* volume simply appears under a different folder inside the new container. The files never move on disk — only the in-container path label changes, and `DB_PATH` is set to match it in the compose `environment:` block.

### Verify the new version is running

```bash
docker compose ps                                      # both app and caddy should show "Up"
docker compose logs app --tail=50                      # startup health (see below)
docker compose exec -T app sh -c 'ls -la "$DB_PATH"'   # DB present at the expected path
```

What good looks like:
- `docker compose ps` → both `app` and `caddy` are **Up**.
- The app log contains **`Express server listening on port 8082`**, shows any pending migrations applied, and has **no** `Cannot find module` or `WAL mode not active` lines.
- `ls -la "$DB_PATH"` → `bsf.db` exists and is at least as large as before the deploy (it usually grows as the WAL folds in on startup — that confirms your player data made the move).

Then, from your **local machine**, confirm the full path end-to-end with the sign-in check in Step 6. A reply containing a `session_key` means the deploy is healthy.

> **`docker compose restart` does NOT pick up code changes.** It only restarts the existing container from the same image. Always use `docker compose up -d --build` after a `git pull`.

### Restore from a backup

Needed if the live database is lost or damaged. The nightly job produces one complete database file, so there is nothing to unpack into place and no log to replay — you are putting one file where another one was.

**Fetch and check the archive first**, following *To restore* in Step 7. Read it on a scratch copy inside the running container before you delete anything. Then write down what the live database holds now — the account count is enough — so that afterwards you can tell whether the swap actually happened.

Everything below assumes the checked file is at `/tmp/restored.db`, where Step 7 left it.

```bash
cd ~/BSF-Custom-Server/bsf-server
docker compose stop app                    # the proxy keeps running and will answer 502

docker run --rm -v bsf-server_db-data:/v -v /tmp:/in:ro alpine sh -c '
  set -e
  ls -ln /v                                # what is there before
  rm -f /v/bsf.db /v/bsf.db-wal /v/bsf.db-shm
  cp /in/restored.db /v/bsf.db
  chown 0:0 /v/bsf.db
  chmod 644 /v/bsf.db
  sha256sum /v/bsf.db                      # must match what you noted in Step 7
' &&

# forget every remembered computer in the restored file (#397); do not skip this
docker compose run --rm --no-deps -T app node -e '
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(process.env.DB_PATH);
  const table = db.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get("remembered_computer");
  const gone = table ? db.prepare("DELETE FROM remembered_computer").run().changes : 0;
  console.log(`${process.env.DB_PATH}: ${gone} remembered computer(s) deleted`);
' </dev/null &&

docker compose start app                   # runs only if both steps above worked
docker compose logs app --since 30s | grep -aE "migration|BOOT|listening"
```

Five things in that sequence are the whole of it.

- **Stop only the application.** The proxy stays up, so an outside check gets a clear 502 rather than a dead connection.
- **Delete the two companion files, not just the database.** This is the step people miss. Leave the old log behind and the database software replays it on top of the file you just restored, silently undoing the restore.
- **The container runs as root, so `0:0` is the correct owner and there is nothing else to change.** Confirmed on 2026-09-02 with `docker compose exec -T app id`, which answers `uid=0(root) gid=0(root)`. There is no other user in this image.
- **Compare the fingerprint on both sides.** Matching `sha256sum` output before and after is what turns "the file appears to be there" into proof that the live database is byte-for-byte the archive. The commands run straight through without waiting for you, so compare the printed line afterwards; the step after it changes the file. If the two differ, stop the app again.
- **Forget the remembered computers before the app starts.** The backup may list computers a player has since forgotten, and players who have since deleted their account. Emptying the table costs a Discord player one trip through the browser. A backup from before migration `008` has no such table, and the line then says 0. No such line means the step failed and the app is still stopped: find out why before starting it. *Tried on throwaway databases on a workstation on 2026-12-26, not yet on a server.*

**Then prove it through the running server, not by reading the file.** Sign in as an account that came from the backup — one that never existed on this machine. Send that account's stored display name back in the request, or signing in will overwrite it.

> **The server may upgrade a restored database on first start.** Note its recorded schema version before and after — that is what the `migration` lines in the log above are for. On 2026-09-02 an archive already at the current version was restored and nothing ran, which is what to expect from a recent backup. An older one will be upgraded in place, which is normal and is not reversible.

**A restore brings deleted accounts back.** Any player who deleted their account (#412) after the backup was made is in the restored file again, and nothing records who they were: keeping such a list would defeat the deletion. The privacy policy tells players to delete again if this happens, so **post in the community Discord** once the server is back: "The server was restored from a backup made on <date>. If you deleted your account after that, please delete it again."

For the harder case of merging two *split* volumes, see pitfall #10.

---

## Ongoing Operations

| Task | Command |
|---|---|
| View logs | `docker compose logs -f app` |
| Restart server (same image) | `docker compose restart app` |
| Reload `.env` changes | `docker compose up -d --force-recreate <service>` |
| Pull latest code and redeploy | `git pull && docker compose up -d --build` |
| Inspect the database | `docker compose cp deploy/inspect-db.mjs app:/tmp/` then `docker compose exec -T app node /tmp/inspect-db.mjs` — the image has no `sqlite3` command, only Node. The live database always reports coming from a running server's folder; that is normal here, and only worth acting on for a file you are about to restore |
| See how many people played this week | The same two commands as *Inspect the database*, with `--numbers` added to the end of the second: `docker compose exec -T app node /tmp/inspect-db.mjs --numbers`. That prints the player numbers alone; without it the script prints every account's id and name first, which must not be shared. What each number means, and what the numbers cannot tell you: [`observability.md`](observability.md#player-numbers) → *Player numbers* |
| Back up the database now | `sudo /usr/local/bin/bsf-backup.sh` — takes one safe copy of the database and uploads it off the machine |
| List available backups | `gcloud storage ls -l gs://bsf-community-server-db-backups/` |
| Check backup storage stays free | `gcloud storage du -s --readable-sizes gs://bsf-community-server-db-backups` — must stay under 5 GB |
| Check the backup timer | `systemctl list-timers bsf-backup.timer` |
| Check the DNS updater | `journalctl -u duckdns.service -n 5` — expect `duckdns: OK` |
| Stop everything | `docker compose down` (data volume preserved) |

### The message of the day

Each player who signs in sees one line the operator chooses, such as "Battle Hour is Saturday, 20:00 UTC": first as a `[server]` line in chat, and for 30 seconds as the game's red notice in the lower part of the screen. The text is the title of the newest post in one category of this project's [GitHub Discussions](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/discussions), so changing it needs nothing on the server machine, and works from a phone.

**Once: create the category.** GitHub can only do this on its web page.

1. Open the repository's **Discussions** tab, click the pencil beside **Categories**, then **New category**.
2. Name it **In-game**. Give it any emoji and a description such as "The message players see when they sign in".
3. Choose the **Announcement** format, so only maintainers can start a post in it, and click **Create**.
4. Open the new category and check that its web address ends in `/categories/in-game`.

A category with another name works too, if the server's `.env` sets `MOTD_DISCUSSION_CATEGORY` to the last part of its web address.

**Set, change and remove the message.**

- **Set it:** start a new discussion in **In-game**. The title is the message. Keep it short. About 125 characters fit on a line of the red notice in a full-size window, and about half that in a half-size one. The server cuts anything past 200, ending it with "…". The characters `<` and `>` are removed, and so are codes such as `&#10;` (a line break). A title that is exactly one of the game's own text words, such as `news` or `quit`, shows in the red notice as the game's own wording for it; the chat line is not affected.
- **Change it:** edit the title of the current post, or start a newer post **and close the older ones**. An older post that is still open comes back as the message when the newer one is closed or deleted.
- **Remove it:** close or delete **every** open post in the category, which can be undone by reopening one. With no open post in the category, players see no message. A post that was locked to stop replies still counts as open, so locking alone does not remove it; one that was closed first and then locked stays removed.

**How long a change takes.** The server reads the category when it starts and every 10 minutes after, so a change reaches players within about 10 minutes. It reaches each player when they next sign in. Players already in the game are not sent it again. The red notice is cleared 30 seconds after sign-in, so a player whose game has stopped polling for longer than that may never see it; the chat line stays.

**What the server will not show.** It shows a post only from the project's owners, members and collaborators, in case the category is ever opened to everyone, and only from **this project's** discussions: there is no switch to turn it off. When GitHub cannot be reached, it keeps the last message it read while the server is running; after a restart there is none until the first read succeeds. It reads without signing in to GitHub, which allows 60 requests an hour from one address. The server uses about 18, plus up to 3 each time it starts, so do not run anything else from the server machine that reads GitHub without signing in.

To check what the server is showing, look for the latest `[MOTD]` line in `docker compose logs app` ([`observability.md`](observability.md#log-channels)). The log is capped by size (#377), so on a busy server that line may have been dropped; it is printed again at the next read that finds a change, or at the next start.

*Technical:* `src/services/messageOfTheDay.ts` (`refreshMessage`, `startMessageRefresh` from `src/index.ts`, `sendMessageOfTheDay` from every sign-in); `GET /repos/Banner-Saga-Factions/BSF-Custom-Server/discussions`, which lists oldest first, so the server reads the last page (measured 2026-10-14; this list is not in GitHub's published API, so the order could change without notice); the notice is `tbs.srv.util.SystemMsg`, cleared with an empty one. #269.

### Repairing saved units (#409)

Units promoted before #410 kept the numbers of the class they came from. A Strongarm promoted from a Shieldbanger, for example, still has the Shieldbanger's `RANGE` of 1, where a Strongarm is allowed 2 to 4. The game corrects each such number when it loads the unit, so nothing changes in play. For each one except the ability level, which the game resets from the unit's rank without a word, it also writes an error line to the player's log at every sign-in. A script in the server image brings the saved numbers up to what the game expects, with the same rule a promotion uses.

**What it will and will not change.** It only ever raises a number. A number the rule would lower is kept as stored and listed. `RANK` is never changed. A unit whose rank is missing or outside its class's range, whose class the server's table does not know, or whose numbers are not stored as expected, is left whole and listed, and so is a roster that cannot be read. The report names each account by its in-game account number and each unit by its id, never by Steam or Discord id or username, so it can be pasted into the issue.

**Why the app must be stopped first.** A signed-in player's roster is held in the server's memory and written back whole the next time the server saves it, over whatever the repair wrote. Stopping the app signs everyone out, so nothing is left in memory to write back.

Every command below runs **on the server machine's bash, in `~/BSF-Custom-Server/bsf-server`** (the folder holding `docker-compose.yml`), and runs the script inside the app's container, where the image has it at `/app/tools/repairUnitStats.js`. The database is the live one in the `bsf-server_db-data` volume, at `/data/bsf.db`.

**1. Rehearse on the test machine.** Restore the newest production backup on `bsf-guide-test` (see [Restore from a backup](#restore-from-a-backup)), run steps 2 to 6 there, and note the counts. Check there that `docker compose run` picks up `DB_PATH` from `docker-compose.yml`: the count printed at the start of step 5 should equal the count from step 2. **When the rehearsal is done, wipe the restored copy**, following *Wipe the copies when you are done* in [Step 7](#step-7-back-up-off-the-machine).

**2. Count (reads the live database, writes nothing).** Post this report on #409.

```bash
docker compose exec -T app node tools/repairUnitStats.js
```

**3. Take an off-machine backup.** The backup job needs the app running, so it comes before the stop.

```bash
sudo /usr/local/bin/bsf-backup.sh
```

**4. Stop the app.** Everyone is signed out until step 6. Pick a quiet hour; `--numbers` under *Inspect the database* above shows the busiest ones.

```bash
docker compose stop app
```

**5. Repair (writes the live database).** It prints the count and asks you to type `yes` in full. It then copies the database to `/data/before-unit-repair-<UTC time>.db`, opens that copy to check it reads and holds every account, and stops without writing if any of that fails. Then it writes every change in one transaction and counts again; that second count should say 0 accounts would change. If the changes it would make are no longer the ones it counted, it writes nothing.

```bash
docker compose run --rm --no-deps app node tools/repairUnitStats.js --apply
```

**6. Start the app, and look at one account.** `--account` prints that account's units as stored and what the repair would still change, which should be nothing.

```bash
docker compose start app
docker compose exec -T app node tools/repairUnitStats.js --account <account number>
```

**7. Clean up.** Once the next nightly backup has uploaded, delete the snapshot: `docker compose exec -T app rm /data/before-unit-repair-<UTC time>.db`. It holds every account until you do.

*Technical:* `src/tools/repairUnitStats.ts`, built to `build/tools/repairUnitStats.js`, which the `Dockerfile` copies to `/app/tools/` with the rest of `build/`. The rule is `planUnitRepair` in `src/unitStats.ts`, built on the promotion rules `statsForClass` and `withAbilityRanks` beside it and the ranges in `src/classRanks.ts`. The snapshot is `VACUUM INTO`, checked with `PRAGMA quick_check` and an account count; the write is one `BEGIN IMMEDIATE` transaction that reads every roster again first and refuses if the result differs from the count. Tests: `src/unitStats.test.ts`, `test/tools/repairUnitStats.test.ts`. #409.

---

## Notes

- **WAL mode**: The server enables SQLite WAL mode on startup. On ext4 (GCP persistent disk), this works correctly. If `docker compose logs app` shows `WAL mode not active`, the volume filesystem doesn't support WAL — this is uncommon on standard GCP disks.
- **Single instance only**: In-memory sessions and battle state cannot be shared across multiple instances. Do not run more than one app container pointing at the same DB.
- **Let's Encrypt rate limits**: Caddy caches certificates in the `caddy-data` volume. Destroy and recreate that volume and a fresh certificate is requested. Three separate limits matter, and they are easy to confuse: **5 certificates per week for an identical set of hostnames** (this is the one volume-cycling hits), **50 per week per registered domain**, and — while DNS is still wrong — **5 failed validations per hostname per hour**, which is what you actually run into during first setup. See [Let's Encrypt's rate limits](https://letsencrypt.org/docs/rate-limits/).
- **`caddy-data` is not name-pinned, `db-data` is.** The fix from pitfall #10 protects the database volume only, so a future move of `docker-compose.yml` would still abandon Caddy's certificate store under its old project-prefixed name. The stack keeps working — it just requests new certificates, against the limits above.

---

## Common Deployment Pitfalls

Lessons learned from running a first live deployment session.

### 1. Run `docker compose` on the VM, not Cloud Shell

GCP Cloud Shell is a separate machine from your Compute Engine VM. Running `docker compose up` in Cloud Shell starts containers on Cloud Shell's own Docker daemon — not on your VM. The VM's existing stack continues running untouched.

**Rule**: Always `gcloud compute ssh <vm-name> --zone=<zone>` first, then run `docker compose` commands inside that SSH session.

### 2. `docker compose restart` does not reload `.env`

`docker compose restart` reuses the baked-in environment from when the container was created. Changes to `.env` are silently ignored.

```bash
# Wrong — old env vars still in effect
docker compose restart caddy

# Correct — container is recreated and picks up the new .env
docker compose up -d --force-recreate caddy
```

### 3. `BSF_DOMAIN` must be a hostname, not a bare IP address

If `BSF_DOMAIN` is set to an IP address (e.g. `136.115.19.14`), Caddy cannot request a Let's Encrypt certificate — ACME does not issue certs for bare IPs. Caddy will silently fall back to a local self-signed cert, and all game clients will get a TLS error.

Always set `BSF_DOMAIN` to a real hostname (e.g. `bsf-server.duckdns.org` or `play.yourdomain.com`). Verify the cert was issued by checking:
```bash
docker compose logs caddy | grep "certificate obtained"
```

**If you deliberately want a server with no certificate at all — a test machine, say — the value is `:80`.** A bare port with no name in front of it is one of the documented conditions under which the certificate machinery is never *started*, as opposed to started and failing. That is the difference from a bare IP address above, which starts it and gets you a self-signed certificate nobody trusts. Confirm with one line that must appear and one that must not:

```bash
docker compose logs caddy | grep "no automatic HTTPS"      # expect one line
docker compose logs caddy | grep -Ei "acme|obtaining certificate|challenge|letsencrypt"   # expect nothing
```

Do not grep for the bare word *certificate*: an unrelated routine-maintenance line contains it. Clients then connect over `http://` — see *Connecting to a server with no certificate* above. Used on the test machine on 2026-09-02 and again on 2026-09-03.

### 4. The `--server` value must match how the server is set up

The game client is strict about these launch values:

| Mistake | Symptom |
|---|---|
| `--server bsf-server.duckdns.org/` (no protocol) | IOError #2032, connection refused |
| `--server http://bsf-server.duckdns.org/` against a server that **has** a name and a certificate | Caddy answers port 80 with a 308 redirect to the secure address, and the client may not follow it |
| `--steam false` **with no `--steam_id`** | The game has no player identity and never gets past signing in; it logs "NO STEAM ID" on the way. Pass `--steam_id <number>` alongside it and there is no problem — the id replaces Steam entirely, which is what local testing does. |

**The protocol is not always `https://` — it has to match the server.** A server with a name in `BSF_DOMAIN` redirects plain requests to the secure address, so clients need `https://`. A server set to `:80` has no certificate and issues no redirect, so clients need `http://` and `https://` cannot connect at all. Getting this backwards is the same failure in both directions: a refused connection with nothing in the server's log.

Against the production server:
```
"The Banner Saga Factions.exe" --server https://your.domain.here/ --steam true --factions
```

### 5. Source code directory missing — containers still running

If the `BSF-Custom-Server` folder is gone but `docker ps -a` shows the containers are up, they are running from their cached images. The source code can be deleted without stopping containers.

**Fix**: Re-clone, recover env vars from the running container, and rebuild:

```bash
# Recover env vars from the running container. Find its name first rather than
# assuming one: Compose builds the name from the folder it was started in, so it
# changes whenever that folder is renamed.
docker ps --format '{{.Names}}'
docker inspect <the app container> --format '{{.Config.Env}}'

# Re-clone and redeploy
cd ~
git clone https://github.com/Banner-Saga-Factions/BSF-Custom-Server.git
cd BSF-Custom-Server/bsf-server
git checkout <your-branch>   # if not building from main
cp .env.example .env
nano .env                    # paste JWT_SECRET and BSF_DOMAIN from inspect output
docker compose up -d --build
```

> **The path has two levels here too.** Everything Compose needs lives in `bsf-server/` inside the repository, so this recipe has to change into that folder and not the repository root. Written the other way, `cp .env.example .env` and `docker compose up` both fail — which is the very mistake Step 4 warns about.

The `bsf-server_db-data` Docker volume is not affected by the missing source — all account and battle data is preserved.

### 6. `permission denied` connecting to Docker socket

Fresh SSH sessions may not have Docker access even after `sudo usermod -aG docker $USER`.

```
permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock
```

**Fix**: The group change only applies to a new login session, and `newgrp` is unavailable on minimized Ubuntu images (Debian 12 does ship it) — the portable fix is to exit and reconnect:

```bash
sudo usermod -aG docker $USER
exit
# Re-SSH from your local machine, then retry docker commands
```

### 7. Build freezes on e2-micro — PuTTY shows "(inactive)"

The `yarn install --production` step during `docker compose up --build` can exhaust the 1 GB RAM on e2-micro, freezing the build. PuTTY's title bar changes to "(inactive)" when the SSH session dies.

**Fix**: Add swap before building (this runbook now provisions 2 GB in Step 3):

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
free -h   # confirm ~2.0Gi shown under Swap
```

Then retry `docker compose up -d --build`.

### 8. `fallocate: fallocate failed: Text file busy` — swapfile already exists

If a previous build attempt already created `/swapfile`, `fallocate` will refuse to overwrite it.

**Fix**: Skip the creation steps and just activate the existing swapfile:

```bash
sudo swapon /swapfile
swapon --show   # confirm it is listed and active
```

### 9. `db-data` volume overlays compiled code — RESOLVED in Batch 2

**Historical issue:** until the Batch 2 fix, the `db-data` volume was mounted at `/app/db` — the same directory where the TypeScript compiler writes database module files (`account.js`, `ranking.js`, etc.). Docker only auto-populates a named volume from the image on **first creation**, so if a new `src/db/*.ts` module was added after the volume first existed, the new compiled file existed in the image but was shadowed by the volume at runtime. Symptom: `Error: Cannot find module '../../db/ranking'` (or any other `db/*` module) after `docker compose up -d --build`, with the app container immediately crashing.

**Resolution:** the volume now mounts at `/data` and `DB_PATH` is `/data/bsf.db`. The `/data` directory is reserved for the database; no compiled code is written there, so the overlay can no longer happen. New `src/db/*.ts` modules are now picked up cleanly on rebuild without any volume gymnastics. See the entry "Prevent new database modules from crashing the server on upgrade" in the [changelog archive](changelog-archive/CHANGELOG-2026-H1.md) for the full story.

### 10. Moving `docker-compose.yml` silently renames the data volume — stranding all player data

Docker Compose's project name defaults to the folder the compose file sits in, and the project name becomes part of every volume name (`<project>_<volume>`). If `docker-compose.yml` is moved to a different directory (e.g. a repo reorganization), the volume name changes too. The next `docker compose up` can't find the volume under its new name, **silently creates a fresh empty one**, and starts the server against it — every player sees their account reset. The original volume still exists on disk, just abandoned (no longer attached to any running container).

This actually happened on 2026-06-06: the reorg into `bsf-server/` shifted the project name from `bsf-custom-server` to `bsf-server`, abandoning `bsf-custom-server_db-data`.

**Permanent prevention (already applied):** the `db-data` volume in `docker-compose.yml` has `name: bsf-server_db-data` pinned. The volume name no longer depends on the parent directory, so a future folder move can't strand the data.

**Detect the split** (read-only, safe while the server is live):

```bash
cd ~/BSF-Custom-Server/bsf-server
docker volume ls | grep db-data   # two rows = data is stranded somewhere
docker inspect "$(docker compose ps -q app)" -f '{{range .Mounts}}{{.Name}}{{"\n"}}{{end}}'
# Any db-data volume NOT printed by the second command is the abandoned one.
```

To see how many accounts and how much renown each volume holds:

```bash
for V in $(docker volume ls -q | grep db-data); do
  echo "===== $V ====="
  docker run --rm -v "$V":/v:ro alpine sh -c '
    apk add --no-cache sqlite >/dev/null
    cp -a /v/bsf.db /tmp/c.db
    [ -f /v/bsf.db-wal ] && cp -a /v/bsf.db-wal /tmp/c.db-wal
    sqlite3 /tmp/c.db "SELECT COUNT(*) accounts, COALESCE(SUM(renown),0) renown FROM accounts;" 2>&1
  '
done
```

This mounts each volume read-only (`:ro` makes it impossible to accidentally write back), then runs `sqlite3` against a copy of the database inside a throwaway `alpine` container. The script also copies the `bsf.db-wal` file — SQLite stores recent writes there before folding them into the main `bsf.db`, so without that copy you'd undercount by everything written since the last fold. The volume with the higher account/renown numbers is the one to recover from.

**Recovery runbook** (used 2026-06-06; preserves data on both sides — the abandoned volume wins on any `user_id` present in both, accounts that exist only in the live DB are kept):

```bash
cd ~/BSF-Custom-Server/bsf-server

# Set these to the two volume names from the detection step above.
# ORPHAN is the abandoned volume — the one with the higher account/renown
# numbers (the real lost data). LIVE is the one the running app is using.
ORPHAN=bsf-custom-server_db-data
LIVE=bsf-server_db-data

# Phase 1 — back up both volumes (tarballs kept outside any Docker volume).
# These are undo copies for the surgery below, not backups in the ordinary
# sense: the live one is taken with the app still running, which is the
# unsafe folder-copy method described in Step 7. That is deliberate here —
# you want every file exactly as it lies, including the change log, because
# the merge below reads both. Do not restore one of these on its own.
mkdir -p ~/bsf-backups; TS=$(date +%Y%m%d-%H%M%S)
for V in "$ORPHAN" "$LIVE"; do
  docker run --rm -v "$V":/v:ro -v ~/bsf-backups:/out alpine \
    tar czf "/out/${V}_${TS}.tgz" -C /v .
done

# Phase 2 — stop the app so nothing can write to the database (brief downtime starts here)
docker compose stop app

# Phase 3 — write the merge SQL to a file. Writing it to a file avoids
# tricky punctuation problems when the same SQL is pasted into a shell.
mkdir -p ~/bsf-recovery
cat > ~/bsf-recovery/merge.sql <<'SQL'
ATTACH '/work/old.db' AS old;
INSERT OR REPLACE INTO accounts
  (user_id, username, renown, daily_login_streak, login_count,
   completed_tutorial, roster_rows, roster_json, party_ids_json,
   created_at, updated_at)
  SELECT user_id, username, renown, daily_login_streak, login_count,
         completed_tutorial, roster_rows, roster_json, party_ids_json,
         created_at, updated_at FROM old.accounts;
-- The legacy `battles` table was dropped in migration 003 and held no data any
-- code reads, so it is intentionally not merged.
DETACH old;
SQL
# If the abandoned DB also has `ranking` and/or the post-M1 rich `battle`
# table, add the corresponding INSERT blocks before the DETACH. Use
# INSERT OR REPLACE for `ranking` (primary key account_id+tourney_id)
# and INSERT OR IGNORE for `battle` (primary key battle_id). Column
# lists live in `src/db/migrations/001_ranking_and_battle.sql`.

# Phase 4 — build a merged DB on a scratch copy and verify (nothing irreversible yet)
docker run --rm \
  -v "$ORPHAN":/old:ro -v "$LIVE":/live:ro -v ~/bsf-recovery:/work alpine sh -c "
  set -e; apk add --no-cache sqlite >/dev/null
  cp -a /old/bsf.db /work/old.db
  [ -f /old/bsf.db-wal ] && cp -a /old/bsf.db-wal /work/old.db-wal || true
  [ -f /old/bsf.db-shm ] && cp -a /old/bsf.db-shm /work/old.db-shm || true
  sqlite3 /work/old.db 'PRAGMA wal_checkpoint(TRUNCATE);'
  rm -f /work/old.db-wal /work/old.db-shm
  cp -a /live/bsf.db /work/merged.db
  [ -f /live/bsf.db-wal ] && cp -a /live/bsf.db-wal /work/merged.db-wal || true
  [ -f /live/bsf.db-shm ] && cp -a /live/bsf.db-shm /work/merged.db-shm || true
  sqlite3 /work/merged.db 'PRAGMA wal_checkpoint(TRUNCATE);'
  rm -f /work/merged.db-wal /work/merged.db-shm
  echo '== live BEFORE merge =='
  sqlite3 /work/merged.db 'SELECT COUNT(*), COALESCE(SUM(renown),0) FROM accounts;'
  sqlite3 /work/merged.db < /work/merge.sql
  echo '== merged AFTER =='
  sqlite3 /work/merged.db 'SELECT COUNT(*), COALESCE(SUM(renown),0) FROM accounts;'
  sqlite3 -header -column /work/merged.db 'SELECT user_id, username, renown FROM accounts ORDER BY renown DESC;'
"
# STOP HERE and read the numbers. Continue only if they look correct.

# Phase 5 — swap the merged DB into the live volume.
# CRITICAL: delete the stale WAL/SHM files. If you leave the WAL behind,
# SQLite will replay it on top of the merged file and silently undo the
# restore. The container runs as root, so 0:0 is the right owner and there
# is no other user to hand the file to.
docker run --rm -v "$LIVE":/live -v ~/bsf-recovery:/work:ro alpine sh -c "
  cp -a /work/merged.db /live/bsf.db
  chown 0:0 /live/bsf.db
  chmod 644 /live/bsf.db
  rm -f /live/bsf.db-wal /live/bsf.db-shm
"

# Phase 6 — restart and verify
docker compose start app
sleep 3
docker compose logs --tail=30 app
# Expect: "Express server listening on port 8082" and no "Cannot find module" errors.
```

**Do NOT** `docker volume rm` the abandoned volume until at least several days after recovery has been confirmed by real player logins — it is the only copy of the pre-incident data.

### 11. The VM's checkout can drift onto a stray branch, and `git pull` won't tell you

Anything that leaves a different branch checked out on the VM — reviewing a PR by hand, testing a doc change, anything other than the deploy workflow above — leaves it there until someone switches back. Nothing forces a return to `main`, and the symptom looks exactly like a healthy pull:

```
$ git log --oneline HEAD..origin/main
0528a5d Add a script to bulk-set every account's renown for testing (#243)
4918707 Add a script to bulk-set every account's renown for testing
8ef702b Bump bsf-client submodule for the new launch-flag docs (#242)
edfeca5 Update the game client folder to include the new launch-flag documentation
$ git pull
Already up to date.
```

Both lines are true and they still contradict each other, because they answer different questions. `git log HEAD..origin/main` always compares against `main` by name, no matter what is checked out — so it correctly listed four commits `main` has that this checkout doesn't. `git pull` with no arguments compares against *this branch's own* tracked remote branch, whatever that is — here, a leftover `fix/post-review-corrections` with nothing new on it. Reproduced 2026-09-03 on `bsf-dr-vm`, checked out on that branch from an earlier review session and never switched back.

**Fix:**

```bash
git branch --show-current   # confirm what it actually is
git switch main
git pull
```

If this checkout has no local `main` branch yet: `git switch -c main --track origin/main`.

**Prevention:** Step 1's pre-flight check above now starts with `git branch --show-current` for exactly this reason — run it before every deploy, not just when a pull looks suspicious.

---

*Last Updated: 2026-09-21*
