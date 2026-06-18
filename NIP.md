# Pontmore Protocol — NIP (Nostr Implementation Possibility)

This document describes the custom Nostr event kinds used by PesaLN, a
decentralized mobile money gateway powered by Lightning and the Pontmore
Protocol.

## Overview

The Pontmore Protocol defines three core event kinds that together enable
decentralized cash-in / cash-out (CICO) agent networks on the Lightning Network:

| PIP    | Name               | Kind  | Type        | Purpose                                    |
|--------|--------------------|-------|-------------|--------------------------------------------|
| PIP-01 | Escrow Descriptor  | 30361 | Addressable | Declares settlement mechanism & LN address  |
| PIP-00 | Agent Definition   | 30360 | Addressable | Canonical agent identity & discovery record |
| PIP-02 | Swap State Machine | 7300  | Regular     | Immutable swap requests & state transitions |

### Design Principle

**The Nostr pubkey is the canonical agent identity.** There is no separate
agent ID — the keypair that signs the PIP-00 event IS the agent. The 6-digit
agent number (in the `d` tag) is a human-friendly alias, not the identity.

### Settlement Model

Agents do NOT run their own Lightning nodes. Each agent declares a **Lightning
Address** (e.g. `agent@walletofsatoshi.com`) where Lightning payments settle
via **LNURL-pay**. This makes PesaLN accessible to any agent with a custodial
Lightning wallet.

### Role Separation

- **Users** can only initiate **withdrawals** (pay Lightning → receive cash)
- **Agents** initiate **deposits** (collect cash → send Lightning to customer)

### Publication Order

PIP-01 (escrow descriptor) MUST be published before PIP-00 (agent definition),
because PIP-00 references the PIP-01 naddr. This establishes trust: customers
can verify the settlement terms before engaging with an agent.

---

## PIP-01: Escrow Descriptor (Kind 30361)

**Type:** Addressable (identified by `pubkey + kind + d`)
**Range:** 30000–39999

Declares the settlement mechanism that an agent uses for swaps. Published before
agent discovery so customers can verify settlement terms.

### Tags

| Tag                   | Required | Description                                      |
|-----------------------|----------|--------------------------------------------------|
| `d`                   | Yes      | Descriptor ID (`escrow:<agent-number>`)          |
| `mechanism`           | Yes      | Settlement type (`lightning_address`, `lightning_hold_invoice`) |
| `network`             | Yes      | Lightning network (`mainnet`, `testnet`)         |
| `ln_address`          | Yes      | Agent's Lightning Address for settlement         |
| `settlement_timeout`  | Yes      | Max seconds before swap expiry                   |
| `min_amount_msat`     | Yes      | Minimum swap amount in millisatoshi              |
| `max_amount_msat`     | Yes      | Maximum swap amount in millisatoshi              |
| `cltv_expiry_delta`   | No       | CLTV delta in blocks (hold invoices only)         |
| `alt`                 | Yes      | Human-readable description (NIP-31)              |

### Content

JSON object with extended parameters (protocol version, limits, LN address, etc.).

### Example

```json
{
  "kind": 30361,
  "tags": [
    ["d", "escrow:042193"],
    ["mechanism", "lightning_address"],
    ["network", "mainnet"],
    ["ln_address", "agent@walletofsatoshi.com"],
    ["settlement_timeout", "3600"],
    ["min_amount_msat", "1000"],
    ["max_amount_msat", "100000000"],
    ["alt", "PesaLN Escrow Descriptor — lightning_address on mainnet"]
  ]
}
```

---

## PIP-00: Agent Definition (Kind 30360)

**Type:** Addressable (identified by `pubkey + kind + d`)
**Range:** 30000–39999

The canonical agent discovery record. The signing pubkey is the agent's
identity. The `d` tag carries the 6-digit agent number.

### Tags

| Tag          | Required | Description                                    |
|--------------|----------|------------------------------------------------|
| `d`          | Yes      | 6-digit agent number (e.g., `042193`)          |
| `name`       | Yes      | Kiosk / agent display name                     |
| `currency`   | Yes      | Fiat currency code (`KES`, `UGX`, `TZS`, etc.) |
| `float`      | Yes      | Float balance in millisatoshi                  |
| `escrow`     | Yes      | naddr reference to PIP-01 escrow descriptor    |
| `ln_address` | Yes      | Agent's Lightning Address for settlement       |
| `t`          | Yes      | `pesaln` — protocol-level discovery tag        |
| `location`   | No       | Human-readable location (e.g., "Nairobi, KE")  |
| `commission` | No       | Commission rate in basis points (150 = 1.5%)   |
| `alt`        | Yes      | Human-readable description (NIP-31)            |

### Querying

Discover all PesaLN agents on the network:

```ts
nostr.query([{
  kinds: [30360],
  '#t': ['pesaln'],
  limit: 50,
}]);
```

---

## PIP-02: Swap State Machine (Kind 7300)

**Type:** Regular (stored permanently)
**Range:** 1000–9999

Each action creates an immutable Swap Request. State transitions are published
as new kind-7300 events referencing the previous event via an `e` tag, creating
an append-only audit trail.

### Role Separation

- **Withdrawals** (`direction: "withdraw"`): Initiated by the **customer**.
  Customer pays Lightning to the agent's LN address → agent delivers cash.
- **Deposits** (`direction: "deposit"`): Initiated by the **agent**.
  Agent collects cash → pays Lightning to the customer's LN address.

### Privacy Model

**Sensitive data (phone numbers, customer names) MUST NOT appear in event
content or indexed tags.** This data travels via the private message lane
(NIP-44 encrypted DMs between the bot and the agent). Only protocol-relevant,
non-sensitive metadata is published on the public Nostr event.

### Tags

| Tag            | Required | Description                                          |
|----------------|----------|------------------------------------------------------|
| `p`            | Yes      | Agent pubkey (the target agent for this swap)         |
| `x`            | Yes      | Swap direction (`withdraw` or `deposit`)             |
| `s`            | Yes      | Current state (see state machine below)              |
| `amount`       | Yes      | Fiat amount in minor units (cents)                   |
| `currency`     | Yes      | Fiat currency code                                   |
| `msat`         | Yes      | Amount in millisatoshi                               |
| `rate`         | Yes      | Exchange rate (msat per fiat unit)                   |
| `ln_address`   | No       | Lightning Address receiving payment for this swap    |
| `payment_hash` | No       | Lightning payment hash (32-byte hex)                 |
| `e`            | No       | Reference to previous swap event (for state updates) |
| `t`            | Yes      | `pesaln` — protocol-level discovery tag              |
| `alt`          | Yes      | Human-readable description (NIP-31)                  |

### State Machine

```
requested → payment_pending → payment_received → fulfilled
       ↘                        ↘
        cancelled               failed
```

Valid transitions:

| From               | To                |
|--------------------|--------------------|
| `requested`       | `payment_pending`  |
| `requested`       | `cancelled`        |
| `requested`       | `failed`           |
| `payment_pending` | `payment_received` |
| `payment_pending` | `cancelled`        |
| `payment_pending` | `failed`           |
| `payment_received`| `fulfilled`        |
| `payment_received`| `failed`           |

States are terminal: `fulfilled`, `cancelled`, `failed`.

### Withdrawal Flow (customer-initiated)

1. Customer enters amount in the bot
2. Bot resolves invoice from the **agent's** Lightning Address via LNURL-pay
3. PIP-02 swap created with `direction: "withdraw"`, `state: "payment_pending"`
4. Customer pays the BOLT11 invoice → sats settle in agent's wallet
5. State transitions to `payment_received` → `fulfilled` (agent delivers cash)

### Deposit Flow (agent-initiated)

1. Agent enters amount + customer's Lightning Address in the bot
2. Bot resolves invoice from the **customer's** Lightning Address via LNURL-pay
3. PIP-02 swap created with `direction: "deposit"`, `state: "payment_pending"`
4. Agent pays the BOLT11 invoice → customer receives sats
5. State transitions to `payment_received` → `fulfilled`

---

## Private Message Lane (NIP-44)

Sensitive swap data — customer phone numbers, recipient names, payment routing
instructions — is transmitted via NIP-44 encrypted direct messages between the
Telegram bot and the agent's Nostr keypair.

---

## Relay Considerations

- PIP-00 and PIP-01 are addressable — relays store only the latest version per
  `pubkey + kind + d` combination.
- PIP-02 events are regular — all events are stored permanently.
- Use the `t` tag (`pesaln`) for protocol-level discovery across the network.
- Agents should publish to multiple relays for redundancy.
