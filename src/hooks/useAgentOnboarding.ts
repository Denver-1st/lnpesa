/**
 * useAgentOnboarding — orchestrates the full PesaLN agent onboarding flow.
 *
 * Steps:
 *   1. Generate a fresh Nostr keypair (the canonical agent identity)
 *   2. Derive the 6-digit agent number from the pubkey
 *   3. Compile & sign the PIP-01 Escrow Descriptor (Kind 30361)
 *   4. Publish PIP-01 to Nostr relays
 *   5. Build the naddr reference for PIP-01
 *   6. Compile & sign the PIP-00 Agent Definition (Kind 30360) referencing PIP-01
 *   7. Publish PIP-00 to Nostr relays
 *   8. Build the naddr reference for PIP-00
 *   9. Compile the AgentIdentity payload
 *  10. Return the identity for display and bot transmission
 *
 * This hook uses nostr-tools' finalizeEvent for signing because the agent
 * keypair is freshly generated — it does not use the logged-in user's signer.
 */

import { useState, useCallback } from 'react';
import { useNostr } from '@nostrify/react';
import { useMutation } from '@tanstack/react-query';
import type { NostrEvent } from '@nostrify/nostrify';

import {
  generateAgentKeypair,
  deriveAgentNumber,
  signEventTemplate,
  buildNaddr,
  secretKeyToHex,
} from '@/lib/pontmore/agent';
import { compileEscrowDescriptor, escrowDescriptorId } from '@/lib/pontmore/pip01';
import { compileAgentDefinition } from '@/lib/pontmore/pip00';
import {
  PONTMORE_KIND_AGENT,
  PONTMORE_KIND_ESCROW,
  type AgentCurrency,
  type AgentIdentity,
  type EscrowDescriptorParams,
} from '@/lib/pontmore/types';

export interface OnboardingFormData {
  kioskName: string;
  currency: AgentCurrency;
  floatAmount: number; // in fiat units
  lightningAddress: string; // agent's LN address for settlement
  location?: string;
}

export interface OnboardingResult {
  identity: AgentIdentity;
  escrowEvent: NostrEvent;
  agentEvent: NostrEvent;
}

interface UseAgentOnboardingReturn {
  /** Execute the full onboarding pipeline */
  onboard: (formData: OnboardingFormData) => Promise<OnboardingResult>;
  /** Current mutation state */
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  /** The result after successful onboarding */
  result: OnboardingResult | null;
  /** Reset state */
  reset: () => void;
}

/** Default escrow parameters for new PesaLN agents. */
const DEFAULT_ESCROW_PARAMS: Omit<EscrowDescriptorParams, 'lightningAddress'> = {
  network: 'mainnet',
  mechanism: 'lightning_address',
  settlementTimeout: 3600, // 1 hour
  minAmountMsat: 1_000, // 1 sat minimum
  maxAmountMsat: 100_000_000, // 100k sats maximum
};

/** Approximate msat-per-unit conversion for float display (demo rates). */
const FX_RATES: Record<AgentCurrency, number> = {
  KES: 180, // ~1 KES = 180 msat
  UGX: 13,
  TZS: 7,
  RWF: 18,
  USD: 17_000,
};

export function useAgentOnboarding(): UseAgentOnboardingReturn {
  const { nostr } = useNostr();
  const [result, setResult] = useState<OnboardingResult | null>(null);

  const mutation = useMutation({
    mutationFn: async (formData: OnboardingFormData): Promise<OnboardingResult> => {
      // Step 1: Generate the agent's Nostr keypair
      const { secretKey, pubkey, nsec, npub } = generateAgentKeypair();

      // Step 2: Derive the 6-digit agent number (async — uses Web Crypto SHA-256)
      const agentNumber = await deriveAgentNumber(pubkey);

      // Step 3: Compile the PIP-01 Escrow Descriptor
      const escrowTemplate = compileEscrowDescriptor(
        { ...DEFAULT_ESCROW_PARAMS, lightningAddress: formData.lightningAddress },
        agentNumber,
      );

      // Step 4: Sign & publish PIP-01
      const escrowEvent = signEventTemplate(
        {
          kind: escrowTemplate.kind,
          content: escrowTemplate.content,
          tags: escrowTemplate.tags,
        },
        secretKey,
      );

      await nostr.event(escrowEvent, { signal: AbortSignal.timeout(5000) });

      // Step 5: Build the naddr for PIP-01
      const escrowNaddr = buildNaddr(
        pubkey,
        PONTMORE_KIND_ESCROW,
        escrowDescriptorId(agentNumber),
      );

      // Step 6: Compute float in msat
      const floatMsat = Math.round(formData.floatAmount * FX_RATES[formData.currency]);

      // Step 7: Compile the PIP-00 Agent Definition
      const agentTemplate = compileAgentDefinition({
        agentNumber,
        kioskName: formData.kioskName,
        currency: formData.currency,
        floatMsat,
        escrowNaddr,
        lightningAddress: formData.lightningAddress,
        ...(formData.location && { location: formData.location }),
      });

      // Step 8: Sign & publish PIP-00
      const agentEvent = signEventTemplate(
        {
          kind: agentTemplate.kind,
          content: agentTemplate.content,
          tags: agentTemplate.tags,
        },
        secretKey,
      );

      await nostr.event(agentEvent, { signal: AbortSignal.timeout(5000) });

      // Step 9: Build the naddr for PIP-00
      const agentNaddr = buildNaddr(
        pubkey,
        PONTMORE_KIND_AGENT,
        agentNumber,
      );

      // Step 10: Compile the AgentIdentity payload
      const identity: AgentIdentity = {
        agentNumber,
        npub,
        nsec,
        pubkey,
        kioskName: formData.kioskName,
        currency: formData.currency,
        floatMsat,
        lightningAddress: formData.lightningAddress,
        escrowNaddr,
        agentNaddr,
        onboardedAt: Math.floor(Date.now() / 1000),
      };

      return { identity, escrowEvent, agentEvent };
    },
    onSuccess: (data) => {
      setResult(data);
    },
  });

  const reset = useCallback(() => {
    setResult(null);
    mutation.reset();
  }, [mutation]);

  return {
    onboard: mutation.mutateAsync,
    isPending: mutation.isPending,
    isError: mutation.isError,
    error: mutation.error,
    result,
    reset,
  };
}

export { DEFAULT_ESCROW_PARAMS, FX_RATES, secretKeyToHex };
