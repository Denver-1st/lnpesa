/**
 * Agent Number & Keypair Utilities
 *
 * The 6-digit agent number is deterministically derived from the agent's
 * Nostr public key. This ensures:
 *   1. Uniqueness across the network (collision-resistant via SHA-256)
 *   2. Verifiability (anyone can recompute it from the pubkey)
 *   3. Human-friendliness (6 digits, zero-padded)
 *
 * The keypair is generated using nostr-tools' secp256k1 implementation,
 * which is the standard for Nostr identities.
 */

import { generateSecretKey, getPublicKey, finalizeEvent, nip19 } from 'nostr-tools';

/**
 * Convert a Uint8Array to a hex string (replaces @noble/hashes/utils.bytesToHex).
 */
function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Compute SHA-256 using the Web Crypto API (available in all browsers).
 * Returns a Uint8Array of 32 bytes.
 */
async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(hashBuffer);
}

/**
 * Derive a unique 6-digit agent number from a Nostr public key.
 *
 * The algorithm: SHA-256(pubkey) → take first 4 bytes → interpret as uint32 →
 * modulo 1,000,000 → zero-pad to 6 digits.
 *
 * Collision probability is ~1 in 1,000,000 per agent, which is acceptable for
 * a regional mobile-money network. The pubkey remains the canonical identity.
 *
 * This is async because it uses the Web Crypto API.
 */
export async function deriveAgentNumber(pubkey: string): Promise<string> {
  const hash = await sha256(new TextEncoder().encode(pubkey));
  // Use first 4 bytes as a big-endian uint32
  const num =
    ((hash[0] << 24) | (hash[1] << 16) | (hash[2] << 8) | hash[3]) >>> 0;
  return String(num % 1_000_000).padStart(6, '0');
}

/**
 * Synchronous fallback agent number derivation using a simple hash.
 * Used when async context is not available (e.g. during synchronous rendering).
 * Produces the same format but uses a non-crypto hash.
 */
export function deriveAgentNumberSync(pubkey: string): string {
  let hash = 0;
  for (let i = 0; i < pubkey.length; i++) {
    const char = pubkey.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return String(Math.abs(hash) % 1_000_000).padStart(6, '0');
}

/**
 * Generate a new Nostr keypair for an agent.
 * Returns hex-encoded secret/public keys and bech32 (nsec/npub) encodings.
 */
export function generateAgentKeypair(): {
  secretKey: Uint8Array;
  pubkey: string;
  nsec: string;
  npub: string;
} {
  const secretKey = generateSecretKey();
  const pubkey = getPublicKey(secretKey);
  const nsec = nip19.nsecEncode(secretKey);
  const npub = nip19.npubEncode(pubkey);

  return { secretKey, pubkey, nsec, npub };
}

/**
 * Convert a Uint8Array secret key to a hex string.
 */
export function secretKeyToHex(secretKey: Uint8Array): string {
  return bytesToHex(secretKey);
}

/**
 * Build a NIP-19 naddr for an addressable event (PIP-00 or PIP-01).
 */
export function buildNaddr(
  pubkey: string,
  kind: number,
  identifier: string,
  relays: string[] = [],
): string {
  return nip19.naddrEncode({
    pubkey,
    kind,
    identifier,
    relays,
  });
}

/**
 * Sign an event template with a secret key. Used for the onboarding flow
 * where we have the raw secret key (not a NIP-07 signer).
 */
export function signEventTemplate(
  template: { kind: number; content: string; tags: string[][]; created_at?: number },
  secretKey: Uint8Array,
): ReturnType<typeof finalizeEvent> {
  return finalizeEvent(
    {
      kind: template.kind,
      content: template.content,
      tags: template.tags,
      created_at: template.created_at ?? Math.floor(Date.now() / 1000),
    },
    secretKey,
  );
}
