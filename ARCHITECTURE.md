# PesaLN — System Architecture

> Decentralized mobile money gateway powered by Lightning and the Pontmore Protocol.

## System Overview

PesaLN consists of two main components that work together:

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         TELEGRAM (Client)                                │
│                                                                         │
│  ┌──────────────────────┐         ┌──────────────────────────────────┐  │
│  │   Telegram Bot UX    │◄────────│   React WebApp (Onboarding)      │  │
│  │   (Node.js + grammy) │  WebApp │   (React + Vite + Nostrify)      │  │
│  │                      │  Data   │                                  │  │
│  │  • /start menu       │────────►│  • Kiosk name, currency, float   │  │
│  │  • Withdraw flow     │         │  • Generate Nostr keypair         │  │
│  │  • Deposit flow      │         │  • Compile PIP-01 + PIP-00       │  │
│  │  • Agent registration│         │  • Publish to Nostr relays        │  │
│  │  • Swap creation     │         │  • Send identity to bot           │  │
│  └──────┬───────────────┘         └──────────────┬───────────────────┘  │
│         │                                        │                      │
└─────────┼────────────────────────────────────────┼──────────────────────┘
          │                                        │
          │           ┌────────────┐               │
          ├──────────►│  SQLite DB │◄──────────────┤
          │           │  (agents,  │               │
          │           │   swaps)   │               │
          │           └────────────┘               │
          │                                        │
          ▼                                        ▼
  ┌────────────────┐              ┌────────────────────────────┐
  │   LND Node     │              │     Nostr Relays            │
  │   (Hold        │              │  • PIP-00 (Kind 30360)     │
  │   Invoices)    │              │  • PIP-01 (Kind 30361)     │
  │                │              │  • PIP-02 (Kind 7300)      │
  └────────────────┘              └────────────────────────────┘
```

## Component Details

### 1. React Web App (Onboarding Dashboard)

**Location:** `/src/pages/Onboarding.tsx` + `/src/lib/pontmore/`
**Deployment:** Static site (Vercel, Netlify, Cloudflare Pages, nsite)

The onboarding dashboard runs as a Telegram Mini App (WebApp). It:

1. **Collects** kiosk name, currency, and float deposit from the new agent
2. **Generates** a fresh Nostr keypair using `nostr-tools` (secp256k1)
3. **Derives** a unique 6-digit agent number from the pubkey (SHA-256 → mod 1M)
4. **Compiles** the PIP-01 Escrow Descriptor (Kind 30361) with default parameters
5. **Signs & publishes** PIP-01 to Nostr relays
6. **Builds** the naddr reference for PIP-01
7. **Compiles** the PIP-00 Agent Definition (Kind 30360) referencing PIP-01
8. **Signs & publishes** PIP-00 to Nostr relays
9. **Displays** credentials (npub, nsec, agent number, naddrs)
10. **Transmits** the `AgentIdentity` payload to the bot via `Telegram.WebApp.sendData()`

**Key files:**
- `src/lib/pontmore/types.ts` — All TypeScript interfaces for PIPs
- `src/lib/pontmore/pip00.ts` — Agent Definition compiler
- `src/lib/pontmore/pip01.ts` — Escrow Descriptor compiler
- `src/lib/pontmore/pip02.ts` — Swap State Machine compiler
- `src/lib/pontmore/agent.ts` — Keypair generation & agent number derivation
- `src/lib/telegram.ts` — Telegram WebApp SDK integration
- `src/hooks/useAgentOnboarding.ts` — Orchestrates the onboarding pipeline
- `src/hooks/useAgentSwaps.ts` — Queries agent swaps from Nostr
- `src/pages/Onboarding.tsx` — Multi-step onboarding wizard
- `src/pages/AgentDashboard.tsx` — Agent monitoring dashboard
- `src/pages/Index.tsx` — Landing page

### 2. Node.js Telegram Bot

**Location:** `/bot/`
**Deployment:** Requires a Node.js runtime (Railway, Fly.io, Render)

The bot is the conversational UX wrapper. It:

1. **Handles `/start`** with an inline keyboard (Withdraw, Deposit, Become an Agent)
2. **Opens the WebApp** when "Become an Agent" is tapped
3. **Intercepts `web_app_data`** — receives the `AgentIdentity` payload and registers the agent in an operational SQLite database (nsec encrypted at rest with AES-256-GCM)
4. **Handles Withdraw flow** — prompts for amount, creates a Lightning hold invoice (escrow), compiles a PIP-02 Swap Request, signs it with the agent's key, and publishes to Nostr
5. **Handles Deposit flow** — prompts for amount, creates a regular Lightning invoice, compiles a PIP-02 Swap Request, signs and publishes
6. **Queries swap history** from both the local DB and Nostr

**Key files:**
- `bot/index.ts` — Entry point
- `bot/bot.ts` — Core bot logic (commands, callbacks, flows, WebApp data)
- `bot/db.ts` — SQLite database (agent registration, swap records, encrypted nsec storage)
- `bot/lightning.ts` — LND connector (hold invoices for escrow, regular invoices for deposits)
- `bot/.env.example` — Environment configuration template

## Protocol Flow Diagrams

### Agent Onboarding Flow

```
Customer                Telegram Bot           React WebApp          Nostr Relays
   │                        │                      │                     │
   │  /start                │                      │                     │
   ├───────────────────────►│                      │                     │
   │                        │  Inline keyboard     │                     │
   │◄───────────────────────┤                      │                     │
   │                        │                      │                     │
   │  "Become an Agent"     │                      │                     │
   ├───────────────────────►│                      │                     │
   │                        │  Open WebApp URL     │                     │
   │◄───────────────────────┤                      │                     │
   │                        │                      │                     │
   │  WebApp opens          │                      │                     │
   ├──────────────────────────────────────────────►│                     │
   │                        │                      │  Generate keypair    │
   │                        │                      │  Compile PIP-01     │
   │                        │                      │  Publish PIP-01     │
   │                        │                      ├────────────────────►│
   │                        │                      │  Compile PIP-00     │
   │                        │                      │  Publish PIP-00     │
   │                        │                      ├────────────────────►│
   │                        │                      │  Display credentials│
   │                        │  sendData(identity)  │                     │
   │                        │◄─────────────────────┤                     │
   │                        │                      │                     │
   │                        │  Register agent in DB│                     │
   │                        │  (encrypt nsec)      │                     │
   │                        │                      │                     │
   │  "Agent registered!"   │                      │                     │
   │◄───────────────────────┤                      │                     │
```

### Withdrawal Flow (PIP-02 Swap Request)

```
Customer                Telegram Bot           LND Node           Nostr Relays
   │                        │                    │                    │
   │  "Withdraw"            │                    │                    │
   ├───────────────────────►│                    │                    │
   │                        │  "Enter amount"    │                    │
   │◄───────────────────────┤                    │                    │
   │                        │                    │                    │
   │  "5000" (KES)          │                    │                    │
   ├───────────────────────►│                    │                    │
   │                        │  Create hold       │                    │
   │                        │  invoice           │                    │
   │                        ├───────────────────►│                    │
   │                        │  payment_hash      │                    │
   │                        │◄───────────────────┤                    │
   │                        │                    │                    │
   │                        │  Compile PIP-02    │                    │
   │                        │  Sign with agent   │                    │
   │                        │  nsec              │                    │
   │                        │  Publish swap      │                    │
   │                        ├─────────────────────────────────────────►│
   │                        │                    │                    │
   │  "Swap created"        │                    │                    │
   │  + payment_hash        │                    │                    │
   │◄───────────────────────┤                    │                    │
   │                        │                    │                    │
   │  Pay hold invoice      │                    │                    │
   │  (funds locked)        │                    │                    │
   ├─────────────────────────────────────────────►│                    │
   │                        │                    │                    │
   │                        │  Invoice held      │                    │
   │                        │◄───────────────────┤                    │
   │                        │  Update PIP-02     │                    │
   │                        │  → escrow_pending  │                    │
   │                        ├─────────────────────────────────────────►│
   │                        │                    │                    │
   │  Agent delivers cash   │                    │                    │
   │  Agent settles invoice │                    │                    │
   │                        ├───────────────────►│                    │
   │                        │  Settled           │                    │
   │                        │◄───────────────────┤                    │
   │                        │  Update PIP-02     │                    │
   │                        │  → fulfilled       │                    │
   │                        ├─────────────────────────────────────────►│
```

## Deployment Architecture

### React Web App (Static)

Deploy as a static site to any of:
- **Vercel** / **Netlify** — standard Vite build, deploy `dist/`
- **Cloudflare Pages** — same build, edge-distributed
- **nsite** — Nostr-native static hosting

The WebApp URL must be configured in the Telegram bot via @BotFather
(`Menu Button` → set URL) or passed via `WebAppInfo` in the inline keyboard.

### Telegram Bot (Backend)

**Requires a Node.js runtime.** Deploy to:
- **Railway** — supports Node.js, persistent volumes for SQLite
- **Fly.io** — lightweight VMs, persistent volumes
- **Render** — Node.js web service with disk

Required environment variables (see `bot/.env.example`):
- `BOT_TOKEN` — Telegram bot token from @BotFather
- `WEBAPP_URL` — URL of the deployed React WebApp
- `ENCRYPTION_KEY` — AES-256 key for nsec encryption at rest
- `LND_URL` / `LND_MACAROON` — LND REST API credentials (optional, falls back to mock)

### Lightning Node (LND)

The bot connects to an LND node for:
- Creating hold invoices (escrow for withdrawals)
- Creating regular invoices (deposits)
- Settling/cancelling hold invoices (swap completion/failure)

In development, the bot runs in mock mode if no LND is configured.

## Security Model

### Key Management
- **Agent nsec** is generated client-side in the WebApp (never on a server)
- Transmitted to the bot via Telegram's encrypted `sendData` channel
- Stored encrypted at rest (AES-256-GCM) in the SQLite database
- Used only for signing PIP-02 swap events

### Nostr Security
- The Nostr pubkey is the canonical agent identity
- Addressable events (PIP-00, PIP-01) are filtered by `authors` for trust
- Swap events (PIP-02) use `p` tags to target specific agents
- Sensitive data (phone numbers, customer PII) is NEVER in Nostr events — it travels via NIP-44 encrypted DMs

### Lightning Escrow
- Hold invoices lock funds without settling (atomic swap)
- The agent can only settle after delivering cash
- If the swap fails or times out, the invoice is cancelled (funds return to customer)
- Settlement timeout is declared in PIP-01 and enforced by LND

## Technology Stack

| Component       | Technology                                    |
|-----------------|-----------------------------------------------|
| WebApp Frontend | React 19, Vite, TailwindCSS 4, Nostrify       |
| Nostr Client    | nostr-tools, @nostrify/react                  |
| Telegram Bot    | Node.js, grammy                               |
| Database        | SQLite (better-sqlite3)                       |
| Lightning       | LND (REST API)                                |
| Protocol        | Pontmore Protocol (PIP-00, PIP-01, PIP-02)   |

## API Surface

### WebApp → Bot Data Payload

The `AgentIdentity` object sent via `Telegram.WebApp.sendData()`:

```json
{
  "agentNumber": "042193",
  "npub": "npub1...",
  "nsec": "nsec1...",
  "pubkey": "abcdef0123...",
  "kioskName": "Mama Wanjiku Float Hub",
  "currency": "KES",
  "floatMsat": 9000000,
  "escrowNaddr": "naddr1...",
  "agentNaddr": "naddr1...",
  "onboardedAt": 1718700000
}
```

### Nostr Event Kinds

| Kind  | Name               | Type        | Published By   |
|-------|--------------------|-------------|----------------|
| 30360 | Agent Definition   | Addressable | WebApp (agent) |
| 30361 | Escrow Descriptor  | Addressable | WebApp (agent) |
| 7300  | Swap Request       | Regular     | Bot (agent key) |
