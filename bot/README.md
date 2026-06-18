# PesaLN Telegram Bot

The Node.js Telegram Bot service for PesaLN. Acts as the UX wrapper for the
decentralized mobile money gateway.

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Copy and configure environment
cp .env.example .env
# Edit .env with your bot token, LND credentials, etc.

# 3. Run the bot
npm start
# or for development with auto-reload:
npm run dev
```

## Environment Variables

| Variable          | Required | Description                                    |
|-------------------|----------|------------------------------------------------|
| `BOT_TOKEN`       | Yes      | Telegram bot token from @BotFather             |
| `WEBAPP_URL`      | Yes      | URL of the deployed React onboarding WebApp    |
| `DB_PATH`         | No       | SQLite database path (default: `./data/pesaln.db`) |
| `ENCRYPTION_KEY`  | Yes*     | AES-256 key for nsec encryption at rest        |
| `NOSTR_RELAYS`    | No       | Comma-separated Nostr relay URLs               |
| `LND_URL`         | No       | LND REST API URL (omit for mock mode)          |
| `LND_MACAROON`    | No       | LND admin macaroon (hex)                       |

\* `ENCRYPTION_KEY` has a default dev value — **change it in production!**

## Bot Commands

| Command   | Description                                    |
|-----------|------------------------------------------------|
| `/start`  | Main menu with inline keyboard                 |
| `/agent`  | View your agent profile                        |
| `/swaps`  | View your recent swap history                  |
| `/help`   | Help text                                      |

## Architecture

See [../ARCHITECTURE.md](../ARCHITECTURE.md) for the full system design.

The bot:
1. Handles `/start` with an inline keyboard (Withdraw, Deposit, Become an Agent)
2. Opens the React WebApp for agent onboarding
3. Intercepts `web_app_data` to register agents in SQLite (nsec encrypted at rest)
4. Creates PIP-02 Swap Requests (Kind 7300) for withdrawals and deposits
5. Signs swap events with the agent's Nostr key and publishes to relays

## Deployment

This service requires a Node.js runtime. Deploy to Railway, Fly.io, or Render.
See [../ARCHITECTURE.md#telegram-bot-backend](../ARCHITECTURE.md) for details.
