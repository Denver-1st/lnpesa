/**
 * useAgentSwaps — query PIP-02 Swap Requests for a given agent pubkey.
 *
 * Queries kind 7300 events with a `p` tag matching the agent's pubkey.
 * Groups events by their swap chain (following `e` tags) and returns
 * the latest state of each swap.
 */

import { useNostr } from '@nostrify/react';
import { useQuery } from '@tanstack/react-query';
import type { NostrEvent } from '@nostrify/nostrify';

import { PONTMORE_KIND_SWAP } from '@/lib/pontmore/types';
import { parseSwapRequest, type SwapRequest } from '@/lib/pontmore/pip02';

export function useAgentSwaps(agentPubkey: string | undefined) {
  const { nostr } = useNostr();

  return useQuery<SwapRequest[]>({
    queryKey: ['nostr', 'pesaln', 'swaps', agentPubkey ?? ''],
    queryFn: async (c) => {
      if (!agentPubkey) return [];

      const events = await nostr.query(
        [{ kinds: [PONTMORE_KIND_SWAP], '#p': [agentPubkey], limit: 100 }],
        { signal: c.signal },
      );

      // Parse and validate all events
      const swaps = events
        .map(parseSwapRequest)
        .filter((s): s is SwapRequest => s !== null);

      // Deduplicate by swap chain — keep the latest event per chain
      // A chain is identified by the root event (no `e` tag) or by
      // following the `e` tag chain back to the root.
      const rootEvents = new Map<string, SwapRequest>();
      const updatesByRoot = new Map<string, SwapRequest[]>();

      for (const swap of swaps) {
        if (swap.previousEventId) {
          // This is a state update — find which root it belongs to
          // For simplicity, we group by the chain starting from the update's root
          // In a full implementation, we'd traverse the chain
          const rootId = findRoot(swap, swaps);
          if (!updatesByRoot.has(rootId)) {
            updatesByRoot.set(rootId, []);
          }
          updatesByRoot.get(rootId)!.push(swap);
        } else {
          rootEvents.set(swap.id, swap);
        }
      }

      // For each root, find the latest update (if any)
      const result: SwapRequest[] = [];
      for (const [rootId, rootSwap] of rootEvents) {
        const updates = updatesByRoot.get(rootId) ?? [];
        if (updates.length === 0) {
          result.push(rootSwap);
        } else {
          // Sort updates by created_at descending
          updates.sort((a, b) => b.event.created_at - a.event.created_at);
          result.push(updates[0]);
        }
      }

      // Sort by most recent first
      result.sort((a, b) => b.event.created_at - a.event.created_at);

      return result;
    },
    enabled: !!agentPubkey,
    staleTime: 10_000, // 10 seconds
  });
}

/**
 * Find the root event ID of a swap chain by following `e` tags.
 * Falls back to the event's own ID if it's already a root.
 */
function findRoot(swap: SwapRequest, allSwaps: SwapRequest[]): string {
  if (!swap.previousEventId) return swap.id;

  const previous = allSwaps.find((s) => s.id === swap.previousEventId);
  if (!previous) return swap.previousEventId; // Root not in our results

  return findRoot(previous, allSwaps);
}

/**
 * useAgentDefinition — query the PIP-00 Agent Definition for a pubkey.
 */
export function useAgentDefinition(agentPubkey: string | undefined) {
  const { nostr } = useNostr();

  return useQuery({
    queryKey: ['nostr', 'pesaln', 'agent', agentPubkey ?? ''],
    queryFn: async (c) => {
      if (!agentPubkey) return null;

      const [event] = await nostr.query(
        [{
          kinds: [30360],
          authors: [agentPubkey],
          limit: 1,
        }],
        { signal: c.signal },
      );

      if (!event) return null;

      // Dynamic import to avoid circular dependency
      const { parseAgentDefinition } = await import('@/lib/pontmore/pip00');
      return parseAgentDefinition(event);
    },
    enabled: !!agentPubkey,
    staleTime: 60_000,
  });
}

/**
 * useEscrowDescriptor — query the PIP-01 Escrow Descriptor for a pubkey.
 */
export function useEscrowDescriptor(agentPubkey: string | undefined) {
  const { nostr } = useNostr();

  return useQuery({
    queryKey: ['nostr', 'pesaln', 'escrow', agentPubkey ?? ''],
    queryFn: async (c) => {
      if (!agentPubkey) return null;

      const [event] = await nostr.query(
        [{
          kinds: [30361],
          authors: [agentPubkey],
          limit: 1,
        }],
        { signal: c.signal },
      );

      if (!event) return null;

      const { parseEscrowDescriptor } = await import('@/lib/pontmore/pip01');
      return parseEscrowDescriptor(event);
    },
    enabled: !!agentPubkey,
    staleTime: 60_000,
  });
}

export type { NostrEvent };
