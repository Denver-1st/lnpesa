/**
 * Pontmore Protocol — Type Definitions
 *
 * The Pontmore Protocol defines a set of Nostr event kinds for decentralized
 * mobile-money agents operating over the Lightning Network. This file defines
 * the TypeScript interfaces for the three core PIPs:
 *
 *   PIP-00  Agent Definition     (Kind 30360, addressable)
 *   PIP-01  Escrow Descriptor    (Kind 30361, addressable)
 *   PIP-02  Swap State Machine   (Kind 7300,  regular)
 *
 * Design principle: the Nostr pubkey is the canonical agent identity. All
 * protocol events are signed by the agent's keypair and discoverable via
 * standard NIP-01 filters.
 *
 * Settlement model: agents do NOT run their own Lightning nodes. Instead, each
 * agent declares a Lightning Address (e.g. agent@walletofsatoshi.com) where
 * Lightning payments are settled via LNURL-pay. This makes PesaLN accessible
 * to agents who use custodial Lightning wallets.
 */

import type { NostrEvent } from '@nostrify/nostrify';

// ─────────────────────────────────────────────────────────────────────────────
// Kind constants
// ─────────────────────────────────────────────────────────────────────────────

/** PIP-00: Agent Definition (addressable, 30000-39999 range) */
export const PONTMORE_KIND_AGENT = 30360;

/** PIP-01: Escrow Descriptor (addressable, 30000-39999 range) */
export const PONTMORE_KIND_ESCROW = 30361;

/** PIP-02: Swap State Machine (regular, 1000-9999 range) */
export const PONTMORE_KIND_SWAP = 7300;

// ─────────────────────────────────────────────────────────────────────────────
// Escrow mechanisms (PIP-01)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Supported escrow mechanisms. The mechanism determines how funds are settled
 * during a swap. New mechanisms can be added via future PIPs.
 *
 * - `lightning_address`: Settlement via LNURL-pay to a Lightning Address.
 *   The agent declares their LN address; the bot resolves invoices via
 *   LNURL-pay. No Lightning node required — works with custodial wallets.
 * - `lightning_hold_invoice`: Settlement via LND hold invoices. Requires the
 *   agent (or bot operator) to run an LND node. Provides cryptographic escrow.
 * - `lightning_payment`: Direct Lightning payment (no escrow).
 * - `onchain_htlc`: On-chain HTLC (future).
 */
export type EscrowMechanism =
  | 'lightning_address'
  | 'lightning_hold_invoice'
  | 'lightning_payment'
  | 'onchain_htlc';

/**
 * Lightning network designation for escrow settlement.
 */
export type LightningNetwork = 'mainnet' | 'testnet' | 'signet';

// ─────────────────────────────────────────────────────────────────────────────
// PIP-01 — Escrow Descriptor (Kind 30361)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parameters for compiling a PIP-01 Escrow Descriptor.
 *
 * The escrow descriptor MUST be published before the agent definition (PIP-00)
 * so that the agent record can reference it. The descriptor declares the
 * settlement mechanism and its parameters.
 *
 * For `lightning_address` mechanism, the `lightningAddress` field is required.
 */
export interface EscrowDescriptorParams {
  /** Lightning network for escrow invoices */
  network: LightningNetwork;
  /** Escrow mechanism type */
  mechanism: EscrowMechanism;
  /**
   * Agent's Lightning Address (e.g. "agent@walletofsatoshi.com").
   * Required for `lightning_address` mechanism. Lightning payments settle
   * to this address via LNURL-pay.
   */
  lightningAddress: string;
  /** Maximum settlement window in seconds before escrow expires */
  settlementTimeout: number;
  /** Minimum swap amount in millisatoshi (0 = no minimum) */
  minAmountMsat: number;
  /** Maximum swap amount in millisatoshi (0 = no maximum) */
  maxAmountMsat: number;
  /** Optional cltv expiry delta in blocks for hold invoices */
  cltvExpiryDelta?: number;
}

/**
 * Parsed representation of a PIP-01 Escrow Descriptor event.
 */
export interface EscrowDescriptor {
  /** The `d` tag identifier (unique per agent) */
  id: string;
  network: LightningNetwork;
  mechanism: EscrowMechanism;
  /** Agent's Lightning Address for settlement */
  lightningAddress: string;
  settlementTimeout: number;
  minAmountMsat: number;
  maxAmountMsat: number;
  cltvExpiryDelta?: number;
  /** The originating Nostr event */
  event: NostrEvent;
}

// ─────────────────────────────────────────────────────────────────────────────
// PIP-00 — Agent Definition (Kind 30360)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Supported fiat currencies for PesaLN agents.
 * Focused on East African mobile-money markets.
 */
export type AgentCurrency = 'KES' | 'UGX' | 'TZS' | 'RWF' | 'USD';

/**
 * Parameters for compiling a PIP-00 Agent Definition.
 *
 * The agent's Nostr pubkey (the event signer) is the canonical identity.
 * The `d` tag carries the unique 6-digit agent number.
 *
 * The `lightningAddress` is the agent's Lightning Address where incoming
 * Lightning payments settle (e.g. withdrawals where the user pays Lightning
 * to receive cash).
 */
export interface AgentDefinitionParams {
  /** 6-digit agent number (e.g. "042193") */
  agentNumber: string;
  /** Human-readable kiosk / agent name */
  kioskName: string;
  /** Fiat currency the agent operates in */
  currency: AgentCurrency;
  /** Agent's float balance in millisatoshi at registration time */
  floatMsat: number;
  /** NIP-19 naddr reference to the PIP-01 escrow descriptor */
  escrowNaddr: string;
  /**
   * Agent's Lightning Address (e.g. "agent@walletofsatoshi.com").
   * This is where Lightning payments to the agent settle.
   */
  lightningAddress: string;
  /** Optional location description (e.g. "Nairobi, Kenya") */
  location?: string;
  /** Optional commission rate in basis points (e.g. 150 = 1.5%) */
  commissionBps?: number;
}

/**
 * Parsed representation of a PIP-00 Agent Definition event.
 */
export interface AgentDefinition {
  agentNumber: string;
  kioskName: string;
  currency: AgentCurrency;
  floatMsat: number;
  escrowNaddr: string;
  /** Agent's Lightning Address for settlement */
  lightningAddress: string;
  location?: string;
  commissionBps?: number;
  /** The originating Nostr event */
  event: NostrEvent;
}

// ─────────────────────────────────────────────────────────────────────────────
// PIP-02 — Swap State Machine (Kind 7300)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Direction of a swap from the customer's perspective.
 *
 * - `withdraw`: Customer pays Lightning, receives fiat cash from agent.
 *   Initiated by the CUSTOMER. Payment settles to the agent's LN address.
 * - `deposit`: Customer pays fiat cash to agent, receives Lightning.
 *   Initiated by the AGENT. Payment goes to the customer's LN address.
 */
export type SwapDirection = 'withdraw' | 'deposit';

/**
 * Lifecycle states for a PIP-02 Swap Request. States progress forward only;
 * transitions are validated before publishing state-update events.
 *
 *   requested → payment_pending → payment_received → fulfilled
 *          ↘                        ↘
 *           cancelled               failed
 *
 * For `lightning_address` mechanism, the escrow states are:
 *   requested      → swap created, invoice generated via LNURL-pay
 *   payment_pending → invoice presented to payer, awaiting payment
 *   payment_received → payment confirmed by the receiving wallet
 *   fulfilled      → cash/asset delivered to the counterparty
 */
export type SwapState =
  | 'requested'
  | 'payment_pending'
  | 'payment_received'
  | 'fulfilled'
  | 'cancelled'
  | 'failed';

/**
 * Parameters for compiling a PIP-02 Swap Request.
 *
 * Sensitive data (phone numbers, customer identifiers) MUST NOT be placed in
 * the event content or indexed tags — they belong in the private message lane
 * (NIP-44 encrypted DMs between the bot and the agent).
 *
 * For withdrawals: `lnAddress` is the agent's Lightning Address (where the
 * user pays). For deposits: `lnAddress` is the customer's Lightning Address
 * (where the agent pays).
 */
export interface SwapRequestParams {
  /** Agent pubkey targeted by this swap (the `p` tag) */
  agentPubkey: string;
  /** Swap direction from the customer's perspective */
  direction: SwapDirection;
  /** Amount in the local fiat currency (minor units, e.g. cents) */
  fiatAmount: number;
  /** Fiat currency code */
  currency: AgentCurrency;
  /** Amount in millisatoshi */
  msatAmount: number;
  /** Exchange rate applied (msat per fiat unit) */
  rate: number;
  /**
   * Lightning Address that receives payment for this swap.
   * For withdrawals: the agent's LN address (user pays here).
   * For deposits: the customer's LN address (agent pays here).
   */
  lnAddress?: string;
  /** Lightning payment hash (32-byte hex) from the LNURL-pay invoice */
  paymentHash?: string;
  /** Optional BOLT11 payment request (use private lane for production) */
  paymentRequest?: string;
  /** Initial state — almost always "requested" */
  initialState?: SwapState;
  /** Optional reference to the originating swap request (for state updates) */
  previousEventId?: string;
}

/**
 * Parsed representation of a PIP-02 Swap Request event.
 */
export interface SwapRequest {
  /** Unique event ID of this swap request */
  id: string;
  agentPubkey: string;
  direction: SwapDirection;
  state: SwapState;
  fiatAmount: number;
  currency: AgentCurrency;
  msatAmount: number;
  rate: number;
  lnAddress?: string;
  paymentHash?: string;
  paymentRequest?: string;
  previousEventId?: string;
  /** The originating Nostr event */
  event: NostrEvent;
}

// ─────────────────────────────────────────────────────────────────────────────
// Agent Identity (passed from WebApp to Telegram Bot)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The complete agent identity payload. This is compiled in the React Web App
 * during onboarding and transmitted to the Telegram Bot via
 * `Telegram.WebApp.sendData()`.
 *
 * SECURITY: The `nsec` is transmitted only over Telegram's secure channel
 * between the WebApp and the bot. The bot must store it in an encrypted
 * operational database. Never log or expose the nsec.
 */
export interface AgentIdentity {
  /** 6-digit agent number */
  agentNumber: string;
  /** Bech32-encoded public key (npub1...) */
  npub: string;
  /** Bech32-encoded secret key (nsec1...) — handled securely */
  nsec: string;
  /** Hex-encoded public key (64 chars) */
  pubkey: string;
  /** Kiosk name */
  kioskName: string;
  /** Fiat currency */
  currency: AgentCurrency;
  /** Float balance in msat */
  floatMsat: number;
  /** Agent's Lightning Address for settlement */
  lightningAddress: string;
  /** NIP-19 naddr of the published PIP-01 escrow descriptor */
  escrowNaddr: string;
  /** NIP-19 naddr of the published PIP-00 agent definition */
  agentNaddr: string;
  /** Unix timestamp of onboarding */
  onboardedAt: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Validation helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Valid state transitions for the PIP-02 swap state machine.
 *
 * Updated for `lightning_address` mechanism (no hold invoices):
 *   requested → payment_pending → payment_received → fulfilled
 *          ↘                        ↘
 *           cancelled               failed
 */
export const VALID_TRANSITIONS: Record<SwapState, SwapState[]> = {
  requested: ['payment_pending', 'cancelled', 'failed'],
  payment_pending: ['payment_received', 'cancelled', 'failed'],
  payment_received: ['fulfilled', 'failed'],
  fulfilled: [],
  cancelled: [],
  failed: [],
};

/**
 * Returns true if a transition from `from` to `to` is permitted by the
 * PIP-02 state machine.
 */
export function isValidTransition(from: SwapState, to: SwapState): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

/** Currencies with display metadata. */
export const CURRENCIES: { code: AgentCurrency; label: string; symbol: string; flag: string }[] = [
  { code: 'KES', label: 'Kenyan Shilling', symbol: 'KSh', flag: '🇰🇪' },
  { code: 'UGX', label: 'Ugandan Shilling', symbol: 'USh', flag: '🇺🇬' },
  { code: 'TZS', label: 'Tanzanian Shilling', symbol: 'TSh', flag: '🇹🇿' },
  { code: 'RWF', label: 'Rwandan Franc', symbol: 'RF', flag: '🇷🇼' },
  { code: 'USD', label: 'US Dollar', symbol: '$', flag: '🇺🇸' },
];

/**
 * Validate a Lightning Address format (user@domain).
 * Returns true if the format is valid.
 */
export function isValidLightningAddress(address: string): boolean {
  return /^[a-z0-9._-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address);
}
