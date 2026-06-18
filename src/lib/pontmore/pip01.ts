/**
 * PIP-01 — Escrow Descriptor Compiler (Kind 30361)
 *
 * The escrow descriptor declares the settlement mechanism for an agent's swaps
 * BEFORE the agent is discoverable via PIP-00. This establishes trust: customers
 * can verify the escrow terms before engaging with an agent.
 *
 * The descriptor is an addressable event (kind 30361) identified by
 * `pubkey + kind + d-tag`. The `d` tag is a stable identifier derived from
 * the agent's pubkey so that PIP-00 can reference it.
 *
 * Tag schema:
 *   d                   — descriptor identifier ("escrow:<agent-number>")
 *   mechanism           — escrow mechanism type
 *   network             — lightning network
 *   ln_address          — agent's Lightning Address (for lightning_address mechanism)
 *   settlement_timeout  — max seconds before escrow expiry
 *   min_amount_msat     — minimum swap amount
 *   max_amount_msat     — maximum swap amount
 *   cltv_expiry_delta   — optional CLTV delta for hold invoices
 *   alt                 — human-readable description (NIP-31)
 *
 * Content: JSON object with extended parameters (non-queryable).
 */

import type { NostrEvent } from '@nostrify/nostrify';
import {
  PONTMORE_KIND_ESCROW,
  type EscrowDescriptor,
  type EscrowDescriptorParams,
} from './types';

/**
 * Generate the stable `d` tag identifier for an agent's escrow descriptor.
 * Uses the agent number to create a human-readable, unique ID.
 */
export function escrowDescriptorId(agentNumber: string): string {
  return `escrow:${agentNumber}`;
}

/**
 * Compile a PIP-01 Escrow Descriptor event template (unsigned).
 *
 * The caller signs and publishes this event using their Nostr signer.
 * The signing pubkey becomes the canonical agent identity.
 */
export function compileEscrowDescriptor(
  params: EscrowDescriptorParams,
  agentNumber: string,
): Pick<NostrEvent, 'kind' | 'content' | 'tags'> {
  const {
    network,
    mechanism,
    lightningAddress,
    settlementTimeout,
    minAmountMsat,
    maxAmountMsat,
    cltvExpiryDelta,
  } = params;

  const tags: string[][] = [
    ['d', escrowDescriptorId(agentNumber)],
    ['mechanism', mechanism],
    ['network', network],
    ['ln_address', lightningAddress],
    ['settlement_timeout', String(settlementTimeout)],
    ['min_amount_msat', String(minAmountMsat)],
    ['max_amount_msat', String(maxAmountMsat)],
    ['alt', `PesaLN Escrow Descriptor — ${mechanism} on ${network}`],
  ];

  if (cltvExpiryDelta !== undefined) {
    tags.push(['cltv_expiry_delta', String(cltvExpiryDelta)]);
  }

  const content = JSON.stringify({
    protocol: 'pontmore',
    pip: 'PIP-01',
    version: 1,
    mechanism,
    network,
    lightning_address: lightningAddress,
    settlement_timeout: settlementTimeout,
    limits: {
      min_msat: minAmountMsat,
      max_msat: maxAmountMsat,
    },
    ...(cltvExpiryDelta !== undefined && { cltv_expiry_delta: cltvExpiryDelta }),
  });

  return {
    kind: PONTMORE_KIND_ESCROW,
    content,
    tags,
  };
}

/**
 * Parse a raw Nostr event into a validated EscrowDescriptor.
 * Returns null if the event is not a valid PIP-01 descriptor.
 */
export function parseEscrowDescriptor(event: NostrEvent): EscrowDescriptor | null {
  if (event.kind !== PONTMORE_KIND_ESCROW) return null;

  const getTag = (name: string): string | undefined =>
    event.tags.find(([n]) => n === name)?.[1];

  const id = getTag('d');
  const mechanism = getTag('mechanism');
  const network = getTag('network');
  const lightningAddress = getTag('ln_address');
  const settlementTimeout = getTag('settlement_timeout');
  const minAmountMsat = getTag('min_amount_msat');
  const maxAmountMsat = getTag('max_amount_msat');
  const cltvExpiryDelta = getTag('cltv_expiry_delta');

  if (!id || !mechanism || !network || !lightningAddress || !settlementTimeout || !minAmountMsat || !maxAmountMsat) {
    return null;
  }

  return {
    id,
    network: network as EscrowDescriptor['network'],
    mechanism: mechanism as EscrowDescriptor['mechanism'],
    lightningAddress,
    settlementTimeout: parseInt(settlementTimeout, 10),
    minAmountMsat: parseInt(minAmountMsat, 10),
    maxAmountMsat: parseInt(maxAmountMsat, 10),
    ...(cltvExpiryDelta !== undefined && { cltvExpiryDelta: parseInt(cltvExpiryDelta, 10) }),
    event,
  };
}
