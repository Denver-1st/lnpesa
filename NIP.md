# Pontmore Protocol — NIP (Nostr Implementation Possibility)

This document describes the custom Nostr event kinds used by PesaLN, a
decentralized mobile money gateway powered by Lightning and the Pontmore
Protocol.

## Overview

The Pontmore Protocol defines three core event kinds that together enable
decentralized cash-in / cash-out (CICO) agent networks on the Lightning Network:

| PIP    | Name               | Kind  | Type        | Purpose                                    |
|--------|--------------------|-------|-------------|--------------------------------------------|
| PIP-01 | Escrow Descriptor  | 30361 | Addressable | Declares escrow mechanism & parameters     |
| PIP-00 | Agent Definition   | 30360 | Addressable | Canonical agent identity & discovery record |
| PIP-02 | Swap State Machine | 7300  | Regular     | Immutable swap requests & state transitions |

### Design Principle

**The Nostr pubkey is the canonical agent identity.** There is no separate
agent ID — the keypair that signs the PIP-00 event IS the agent. The 6-digit
agent number (in the `d` tag) is a human-friendly alias, not the identity.

### Publication Order

PIP-01 (escrow descriptor) MUST be published before PIP-00 (agent definition),
because PIP-00 references the PIP-01 naddr. This establishes trust: customers
can verify the escrow terms before engaging with an agent.

---

## PIP-01: Escrow Descriptor (Kind 30361)

**Type:** Addressable (identified by `pubkey + kind + d`)
**Range:** 30000–39999

Declares the escrow mechanism that an agent uses for swaps. Published before
agent discovery so customers can verify settlement terms.

### Tags

| Tag                   | Required | Description                                      |
|-----------------------|----------|--------------------------------------------------|
| `d`                   | Yes      | Descriptor ID (`escrow:<agent-number>`)          |
| `mechanism`           | Yes      | Escrow type (e.g., `lightning_hold_invoice`)     |
| `network`             | Yes      | Lightning network (`mainnet`, `testnet`)         |
| `settlement_timeout`  | Yes      | Max seconds before escrow expires                |
| `min_amount_msat`     | Yes      | Minimum swap amount in millisatoshi              |
| `max_amount_msat`     | Yes      | Maximum swap amount in millisatoshi              |
| `cltv_expiry_delta`   | No       | CLTV delta in blocks for hold invoices           |
| `alt`                 | Yes      | Human-readable description (NIP-31)              |

### Content

JSON object with extended parameters (protocol version, limits, etc.).

### Example

```json
{
  "kind": 30361,
  "content": "{\"protocol\":\"pontmore\",\"pip\":\"PIP-01\",\"version\":1,...}",
  "tags": [
    ["d", "escrow:042193"],
    ["mechanism", "lightning_hold_invoice"],
    ["network", "mainnet"],
    ["settlement_timeout", "3600"],
    ["min_amount_msat", "1000"],
    ["max_amount_msat", "100000000"],
    ["cltv_expiry_delta", "40"],
    ["alt", "PesaLN Escrow Descriptor — lightning_hold_invoice on mainnet"]
  ]
}
```

### Querying

```ts
nostr.query([{
  kinds: [30361],
  authors: [agentPubkey],
  '#d': ['escrow:042193'],
  limit: 1,
}]);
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
| `t`          | Yes      | `pesaln` — protocol-level discovery tag        |
| `location`   | No       | Human-readable location (e.g., "Nairobi, KE")  |
| `commission` | No       | Commission rate in basis points (150 = 1.5%)   |
| `alt`        | Yes      | Human-readable description (NIP-31)            |

### Content

JSON object with extended metadata.

### Querying

Discover all PesaLN agents on the network:

```ts
nostr.query([{
  kinds: [30360],
  '#t': ['pesaln'],
  limit: 50,
}]);
```

Look up a specific agent by number:

```ts
nostr.query([{
  kinds: [30360],
  '#d': ['042193'],
  limit: 1,
}]);
```

---

## PIP-02: Swap State Machine (Kind 7300)

**Type:** Regular (stored permanently)
**Range:** 1000–99999

Each customer action (Withdraw, Deposit) creates an immutable Swap Request.
State transitions are published as new kind-7300 events referencing the
previous event via an `e` tag, creating an append-only audit trail.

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
| `payment_hash` | No       | Lightning hold-invoice payment hash (32-byte hex)    |
| `e`            | No       | Reference to previous swap event (for state updates) |
| `t`            | Yes      | `pesaln` — protocol-level discovery tag              |
| `alt`          | Yes      | Human-readable description (NIP-31)                  |

### State Machine

```
requested → escrow_pending → escrow_settled → fulfilled
       ↘                        ↘
        cancelled               failed
```

Valid transitions:

| From             | To                |
|------------------|--------------------|
| `requested`      | `escrow_pending`   |
| `requested`      | `cancelled`        |
| `requested`      | `failed`           |
| `escrow_pending` | `escrow_settled`   |
| `escrow_pending` | `cancelled`        |
| `escrow_pending` | `failed`           |
| `escrow_settled` | `fulfilled`        |
| `escrow_settled` | `failed`           |

States are terminal: `fulfilled`, `cancelled`, `failed`.

### Content

JSON object with non-sensitive swap metadata. The `payment_request` (BOLT11
string) may be included in development but SHOULD be sent via the private
message lane in production.

### Querying

Get all swaps for an agent:

```ts
nostr.query([{
  kinds: [7300],
  '#p': [agentPubkey],
  limit: 100,
}]);
```

Get swaps by direction:

```ts
nostr.query([{
  kinds: [7300],
  '#p': [agentPubkey],
  '#x': ['withdraw'],
  limit: 50,
}]);
```

---

## Private Message Lane (NIP-44)

Sensitive swap data — customer phone numbers, recipient names, payment routing
instructions — is transmitted via NIP-44 encrypted direct messages between the
Telegram bot and the agent's Nostr keypair.

This separation ensures that:
1. The public Nostr event (kind 7300) contains only protocol-relevant metadata
2. Customer PII is encrypted and visible only to the agent and the bot
3. The audit trail on Nostr is privacy-preserving while still verifiable

---

## Relay Considerations

- PIP-00 and PIP-01 are addressable — relays store only the latest version per
  `pubkey + kind + d` combination.
- PIP-02 events are regular — all events are stored permanently.
- Use the `t` tag (`pesaln`) for protocol-level discovery across the network.
- Agents should publish to multiple relays for redundancy.
