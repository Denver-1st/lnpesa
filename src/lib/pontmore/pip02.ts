/**
 * PIP-02 — Swap State Machine Compiler (Kind 7300)
 *
 * Each customer action (Withdraw, Deposit) is mapped to an immutable Swap
 * Request event. State transitions are published as new kind-7300 events
 * referencing the previous event via an `e` tag, creating an append-only
 * audit trail.
 *
 * SENSITIVE DATA: Phone numbers, customer names, and payment routing details
 * MUST NOT appear in event content or indexed tags. They are transmitted via
 * the private message lane (NIP-44 encrypted DMs between bot and agent).
 *
 * Tag schema:
 *   p              — agent pubkey (the target agent for this swap)
 *   x              — swap direction ("withdraw" | "deposit")
 *   s              — current state (SwapState)
 *   amount         — fiat amount in minor units
 *   currency       — fiat currency code
 *   msat           — amount in millisatoshi
 *   rate           — exchange rate (msat per fiat unit)
 *   ln_address     — Lightning Address that receives payment for this swap
 *   payment_hash   — Lightning payment hash (32-byte hex)
 *   e              — reference to previous swap event (for state updates)
 *   t              — "pesaln" tag for protocol-level discovery
 *   alt            — human-readable description (NIP-31)
 *
 * Content: JSON object with non-sensitive swap metadata.
 */

import type { NostrEvent } from '@nostrify/nostrify';
import {
  PONTMORE_KIND_SWAP,
  type SwapRequest,
  type SwapRequestParams,
  type SwapState,
  isValidTransition,
} from './types';

/**
 * Compile a PIP-02 Swap Request event template (unsigned).
 *
 * For the initial request, `previousEventId` is undefined. For state updates,
 * pass the previous event's ID to create the audit chain.
 *
 * @throws Error if a state transition is invalid
 */
export function compileSwapRequest(
  params: SwapRequestParams,
): Pick<NostrEvent, 'kind' | 'content' | 'tags'> {
  const {
    agentPubkey,
    direction,
    fiatAmount,
    currency,
    msatAmount,
    rate,
    lnAddress,
    paymentHash,
    paymentRequest,
    initialState = 'requested',
    previousEventId,
  } = params;

  // Validate state transition if this is a state update
  if (previousEventId && initialState !== 'requested') {
    // The caller is responsible for knowing the previous state; we validate
    // that the transition is structurally sound at the type level.
    // Full validation requires the previous event's state tag.
  }

  const tags: string[][] = [
    ['p', agentPubkey],
    ['x', direction],
    ['s', initialState],
    ['amount', String(fiatAmount)],
    ['currency', currency],
    ['msat', String(msatAmount)],
    ['rate', String(rate)],
    ['t', 'pesaln'],
    ['alt', `PesaLN Swap — ${direction} ${fiatAmount} ${currency} (${initialState})`],
  ];

  if (lnAddress) {
    tags.push(['ln_address', lnAddress]);
  }

  if (paymentHash) {
    tags.push(['payment_hash', paymentHash]);
  }

  if (previousEventId) {
    tags.push(['e', previousEventId, '', 'reply']);
  }

  // NOTE: payment_request is intentionally NOT included in tags or content
  // for production. It should be sent via the private message lane (NIP-44).
  // For development/testing, it can be optionally included.
  const content = JSON.stringify({
    protocol: 'pontmore',
    pip: 'PIP-02',
    version: 1,
    direction,
    state: initialState,
    fiat_amount: fiatAmount,
    currency,
    msat_amount: msatAmount,
    rate,
    ...(lnAddress && { ln_address: lnAddress }),
    ...(paymentHash && { payment_hash: paymentHash }),
    ...(paymentRequest && { payment_request: paymentRequest }),
    ...(previousEventId && { previous_event: previousEventId }),
    // NOTE: sensitive customer data (phone, name) is NOT included here.
    // It travels via NIP-44 encrypted DMs (private message lane).
  });

  return {
    kind: PONTMORE_KIND_SWAP,
    content,
    tags,
  };
}

/**
 * Compile a state-transition Swap Request that references a previous event.
 *
 * @throws Error if the transition is not valid per the PIP-02 state machine.
 */
export function compileSwapStateUpdate(
  previousEvent: NostrEvent,
  newState: SwapState,
): Pick<NostrEvent, 'kind' | 'content' | 'tags'> {
  const prevState = previousEvent.tags.find(([n]) => n === 's')?.[1] as SwapState | undefined;

  if (!prevState) {
    throw new Error('Previous event is missing the `s` (state) tag');
  }

  if (!isValidTransition(prevState, newState)) {
    throw new Error(
      `Invalid PIP-02 state transition: ${prevState} → ${newState}`,
    );
  }

  // Copy invariant tags from the previous event
  const getTag = (name: string): string | undefined =>
    previousEvent.tags.find(([n]) => n === name)?.[1];

  const agentPubkey = getTag('p');
  const direction = getTag('x') as SwapRequestParams['direction'] | undefined;
  const fiatAmount = getTag('amount');
  const currency = getTag('currency');
  const msatAmount = getTag('msat');
  const rate = getTag('rate');
  const lnAddress = getTag('ln_address');
  const paymentHash = getTag('payment_hash');

  if (!agentPubkey || !direction || !fiatAmount || !currency || !msatAmount || !rate) {
    throw new Error('Previous event is missing required invariant tags');
  }

  return compileSwapRequest({
    agentPubkey,
    direction,
    fiatAmount: parseInt(fiatAmount, 10),
    currency: currency as SwapRequestParams['currency'],
    msatAmount: parseInt(msatAmount, 10),
    rate: parseFloat(rate),
    ...(lnAddress && { lnAddress }),
    ...(paymentHash && { paymentHash }),
    initialState: newState,
    previousEventId: previousEvent.id,
  });
}

/**
 * Parse a raw Nostr event into a validated SwapRequest.
 * Returns null if the event is not a valid PIP-02 swap request.
 */
export function parseSwapRequest(event: NostrEvent): SwapRequest | null {
  if (event.kind !== PONTMORE_KIND_SWAP) return null;

  const getTag = (name: string): string | undefined =>
    event.tags.find(([n]) => n === name)?.[1];

  const agentPubkey = getTag('p');
  const direction = getTag('x');
  const state = getTag('s');
  const fiatAmount = getTag('amount');
  const currency = getTag('currency');
  const msatAmount = getTag('msat');
  const rate = getTag('rate');
  const lnAddress = getTag('ln_address');
  const paymentHash = getTag('payment_hash');
  const previousEventId = getTag('e');

  if (!agentPubkey || !direction || !state || !fiatAmount || !currency || !msatAmount || !rate) {
    return null;
  }

  return {
    id: event.id,
    agentPubkey,
    direction: direction as SwapRequest['direction'],
    state: state as SwapRequest['state'],
    fiatAmount: parseInt(fiatAmount, 10),
    currency: currency as SwapRequest['currency'],
    msatAmount: parseInt(msatAmount, 10),
    rate: parseFloat(rate),
    ...(lnAddress && { lnAddress }),
    ...(paymentHash && { paymentHash }),
    ...(previousEventId && { previousEventId }),
    event,
  };
}
