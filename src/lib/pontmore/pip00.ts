/**
 * PIP-00 — Agent Definition Compiler (Kind 30360)
 *
 * The agent definition is the canonical discovery record for a PesaLN agent.
 * The Nostr pubkey (the event signer) IS the agent identity — there is no
 * separate agent ID. The `d` tag carries the human-friendly 6-digit agent
 * number for display and lookup.
 *
 * The agent definition MUST reference a previously published PIP-01 escrow
 * descriptor via an `escrow` tag containing the naddr. This allows customers
 * to verify escrow terms before engaging.
 *
 * Tag schema:
 *   d           — 6-digit agent number
 *   name        — kiosk / agent display name
 *   currency    — fiat currency code (KES, UGX, etc.)
 *   float       — float balance in millisatoshi
 *   escrow      — naddr reference to PIP-01 escrow descriptor
 *   ln_address  — agent's Lightning Address for settlement
 *   location    — optional location description
 *   commission  — optional commission rate in basis points
 *   t           — "pesaln" tag for protocol-level discovery
 *   alt         — human-readable description (NIP-31)
 *
 * Content: JSON object with extended metadata.
 */

import type { NostrEvent } from '@nostrify/nostrify';
import {
  PONTMORE_KIND_AGENT,
  type AgentDefinition,
  type AgentDefinitionParams,
} from './types';

/**
 * Compile a PIP-00 Agent Definition event template (unsigned).
 *
 * The caller signs and publishes this event using their Nostr signer.
 * The signing pubkey becomes the canonical agent identity.
 */
export function compileAgentDefinition(
  params: AgentDefinitionParams,
): Pick<NostrEvent, 'kind' | 'content' | 'tags'> {
  const {
    agentNumber,
    kioskName,
    currency,
    floatMsat,
    escrowNaddr,
    lightningAddress,
    location,
    commissionBps,
  } = params;

  const tags: string[][] = [
    ['d', agentNumber],
    ['name', kioskName],
    ['currency', currency],
    ['float', String(floatMsat)],
    ['escrow', escrowNaddr],
    ['ln_address', lightningAddress],
    ['t', 'pesaln'],
    ['alt', `PesaLN Agent — ${kioskName} (${agentNumber})`],
  ];

  if (location) {
    tags.push(['location', location]);
  }

  if (commissionBps !== undefined) {
    tags.push(['commission', String(commissionBps)]);
  }

  const content = JSON.stringify({
    protocol: 'pontmore',
    pip: 'PIP-00',
    version: 1,
    agent_number: agentNumber,
    kiosk_name: kioskName,
    currency,
    float_msat: floatMsat,
    escrow_ref: escrowNaddr,
    lightning_address: lightningAddress,
    ...(location && { location }),
    ...(commissionBps !== undefined && { commission_bps: commissionBps }),
  });

  return {
    kind: PONTMORE_KIND_AGENT,
    content,
    tags,
  };
}

/**
 * Parse a raw Nostr event into a validated AgentDefinition.
 * Returns null if the event is not a valid PIP-00 agent definition.
 */
export function parseAgentDefinition(event: NostrEvent): AgentDefinition | null {
  if (event.kind !== PONTMORE_KIND_AGENT) return null;

  const getTag = (name: string): string | undefined =>
    event.tags.find(([n]) => n === name)?.[1];

  const agentNumber = getTag('d');
  const kioskName = getTag('name');
  const currency = getTag('currency');
  const floatMsat = getTag('float');
  const escrowNaddr = getTag('escrow');
  const lightningAddress = getTag('ln_address');
  const location = getTag('location');
  const commissionBps = getTag('commission');

  if (!agentNumber || !kioskName || !currency || !floatMsat || !escrowNaddr || !lightningAddress) {
    return null;
  }

  return {
    agentNumber,
    kioskName,
    currency: currency as AgentDefinition['currency'],
    floatMsat: parseInt(floatMsat, 10),
    escrowNaddr,
    lightningAddress,
    ...(location && { location }),
    ...(commissionBps !== undefined && { commissionBps: parseInt(commissionBps, 10) }),
    event,
  };
}
