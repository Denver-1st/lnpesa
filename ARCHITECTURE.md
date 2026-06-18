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
│  │  • Withdraw flow     │         │  • Lightning Address             │  │
│  │    (user-initiated)  │         │  • Generate Nostr keypair         │  │
│  │  • Deposit flow      │         │  • Compile PIP-01 + PIP-00       │  │
│  │    (agent-initiated) │         │  • Publish to Nostr relays        │  │
│  │  • Agent registration│         │  • Send identity to bot           │  │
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
  │  Lightning     │              │     Nostr Relays            │
  │  Address       │              │  • PIP-00 (Kind 30360)     │
  │  (LNURL-pay)   │              │  • PIP-01 (Kind 30361)     │
  │                │              │  • PIP-02 (Kind 7300)      │
  │  Custodial     │              └────────────────────────────┘
  │  wallets:      │
  │  WoS, Phoenix, │
  │  Blixt, etc.   │
  └────────────────┘
```

## Key Design Decisions

### No Lightning Node Required

Agents do **not** run their own LND nodes. Instead, each agent declares a
**Lightning Address** (e.g. agent@walletofsatoshi.com) during onboarding.
The bot resolves invoices via standard **LNURL-pay** — no node, no channels,
no macaroons. Any custodial wallet that supports Lightning Addresses works.

### Role Separation

- **Users** can only initiate **withdrawals** (pay Lightning, receive cash)
- **Agents** initiate **deposits** (collect cash, send Lightning to customer)

This mirrors real-world mobile money agent behavior: customers come to agents
to cash out (withdraw) or cash in (deposit).

## Component Details

### 1. React Web App (Onboarding Dashboard)

**Location:** /src/pages/Onboarding.tsx + /src/lib/pontmore/
**Deployment:** Static site (Vercel, Netlify, Cloudflare Pages, nsite)

The onboarding dashboard runs as a Telegram Mini App (WebApp). It:

1. Collects kiosk name, Lightning Address, currency, and float deposit
2. Validates the Lightning Address format
3. Generates a fresh Nostr keypair using nostr-tools (secp256k1)
4. Derives a unique 6-digit agent number from the pubkey (SHA-256 then mod 1M)
5. Compiles the PIP-01 Escrow Descriptor (Kind 30361) with lightning_address mechanism
6. Signs and publishes PIP-01 to Nostr relays
7. Compiles the PIP-00 Agent Definition (Kind 30360) referencing PIP-01, including ln_address tag
8. Signs and publishes PIP-00 to Nostr relays
9. Displays credentials (npub, nsec, agent number, Lightning Address, naddrs)
10. Transmits the AgentIdentity payload to the bot via Telegram.WebApp.sendData()

### 2. Node.js Telegram Bot

**Location:** /bot/
**Deployment:** Requires a Node.js runtime (Railway, Fly.io, Render)

The bot implements role-based flows:

**Withdrawal flow (customer-initiated):**
1. Customer enters withdrawal amount in the bot
2. Bot resolves an invoice from the **agent** Lightning Address via LNURL-pay
3. Bot creates a PIP-02 swap with direction "withdraw", state "payment_pending"
4. Bot signs the swap event with the agent Nostr key and publishes to relays
5. Bot shows the BOLT11 invoice to the customer
6. Customer pays — sats settle in agent custodial wallet
7. Agent delivers cash to the customer

**Deposit flow (agent-initiated):**
1. Agent enters the cash amount and the customer Lightning Address
2. Bot resolves an invoice from the **customer** Lightning Address via LNURL-pay
3. Bot creates a PIP-02 swap with direction "deposit", state "payment_pending"
4. Bot signs and publishes the swap event
5. Bot shows the BOLT11 invoice to the agent
6. Agent pays from their wallet — customer receives sats

## Swap State Machine

```
requested → payment_pending → payment_received → fulfilled
       ↘                        ↘
        cancelled               failed
```

| State | Description |
|-------|-------------|
| requested | Swap created, invoice not yet generated |
| payment_pending | Invoice generated and shown to payer |
| payment_received | Payment confirmed by the receiving wallet |
| fulfilled | Cash/assets delivered to counterparty (terminal) |
| cancelled | Swap cancelled before completion (terminal) |
| failed | Swap failed (terminal) |

## Technology Stack

| Component | Technology |
|-----------|------------|
| WebApp Frontend | React 19, Vite, TailwindCSS 4, Nostrify |
| Nostr Client | nostr-tools, @nostrify/react |
| Telegram Bot | Node.js, grammy |
| Database | SQLite (better-sqlite3) |
| Lightning | LNURL-pay (Lightning Address) — no node needed |
| Protocol | Pontmore Protocol (PIP-00, PIP-01, PIP-02) |

## Deployment

### React Web App (Static)

Deploy as a static site to Vercel, Netlify, Cloudflare Pages, or nsite.
The WebApp URL must be configured in the Telegram bot via @BotFather.

### Telegram Bot (Backend)

Requires a Node.js runtime. Deploy to Railway, Fly.io, or Render.

Required environment variables (see bot/.env.example):
- BOT_TOKEN — Telegram bot token from @BotFather
- WEBAPP_URL — URL of the deployed React WebApp
- ENCRYPTION_KEY — AES-256 key for nsec encryption at rest
- Optional: LN_MOCK_MODE=1 for mock Lightning (development)

## Security Model

### Key Management
- Agent nsec is generated client-side in the WebApp (never on a server)
- Transmitted to the bot via Telegram encrypted sendData channel
- Stored encrypted at rest (AES-256-GCM) in the SQLite database
- Used only for signing PIP-02 swap events

### Nostr Security
- The Nostr pubkey is the canonical agent identity
- Addressable events (PIP-00, PIP-01) are filtered by authors for trust
- Swap events (PIP-02) use p tags to target specific agents
- Sensitive data (phone numbers, customer PII) travels via NIP-44 encrypted DMs

### Lightning Address Security
- The bot resolves invoices via standard LNURL-pay over HTTPS
- No private keys for the agent Lightning wallet are stored by the bot
- The agent Lightning wallet remains under the agent sole control
