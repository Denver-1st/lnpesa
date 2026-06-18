# PesaLN Telegram Bot

The Node.js Telegram Bot service for PesaLN. Acts as the UX wrapper for the
decentralized mobile money gateway.

## Role Separation

- **Users** can only initiate **withdrawals** (pay Lightning → receive cash)
- **Agents** initiate **deposits** (collect cash → send Lightning to customer)

Settlement is via **Lightning Address (LNURL-pay)**. No LND node required.
Agents declare their Lightning Address during onboarding; the bot resolves
invoices via standard LNURL-pay.

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Copy and configure environment
cp .env.example .env
# Edit .env with your bot token, etc.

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
| `LN_MOCK_MODE`    | No       | Set to `1` for mock Lightning (dev only)       |

\* `ENCRYPTION_KEY` has a default dev value — **change it in production!**

## How Lightning Settlement Works

### Withdrawal (user pays → agent delivers cash)
1. User enters amount in the bot
2. Bot resolves invoice from the **agent's** Lightning Address via LNURL-pay
3. Bot shows the BOLT11 invoice to the user
4. User pays the invoice → sats settle in agent's custodial wallet
5. Agent delivers cash to the user

### Deposit (agent collects cash → sends Lightning)
1. Agent enters amount + customer's Lightning Address
2. Bot resolves invoice from the **customer's** Lightning Address via LNURL-pay
3. Bot shows the BOLT11 invoice to the agent
4. Agent pays from their wallet → customer receives sats

## Architecture

See [../ARCHITECTURE.md](../ARCHITECTURE.md) for the full system design.

