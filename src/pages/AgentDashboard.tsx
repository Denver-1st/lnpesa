import { useState } from 'react';
import { useSeoMeta } from '@unhead/react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useAgentSwaps, useAgentDefinition, useEscrowDescriptor } from '@/hooks/useAgentSwaps';
import { CURRENCIES, type SwapState, type SwapDirection } from '@/lib/pontmore/types';
import {
  Zap,
  Search,
  Store,
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Shield,
  Activity,
  AtSign,
} from 'lucide-react';

const STATE_META: Record<SwapState, { color: string; icon: React.ReactNode; label: string }> = {
  requested: { color: 'bg-blue-500/10 text-blue-400 border-blue-500/30', icon: <Clock className="h-3 w-3" />, label: 'Requested' },
  payment_pending: { color: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/30', icon: <Clock className="h-3 w-3" />, label: 'Payment Pending' },
  payment_received: { color: 'bg-purple-500/10 text-purple-400 border-purple-500/30', icon: <CheckCircle2 className="h-3 w-3" />, label: 'Payment Received' },
  fulfilled: { color: 'bg-green-500/10 text-green-400 border-green-500/30', icon: <CheckCircle2 className="h-3 w-3" />, label: 'Fulfilled' },
  cancelled: { color: 'bg-slate-500/10 text-slate-400 border-slate-500/30', icon: <XCircle className="h-3 w-3" />, label: 'Cancelled' },
  failed: { color: 'bg-red-500/10 text-red-400 border-red-500/30', icon: <AlertCircle className="h-3 w-3" />, label: 'Failed' },
};

export default function AgentDashboard() {
  useSeoMeta({
    title: 'PesaLN — Agent Dashboard',
    description: 'Monitor your PesaLN agent swaps and escrow status in real-time.',
  });

  const [pubkeyInput, setPubkeyInput] = useState('');
  const [activePubkey, setActivePubkey] = useState<string | undefined>(undefined);

  const agentDef = useAgentDefinition(activePubkey);
  const escrow = useEscrowDescriptor(activePubkey);
  const swaps = useAgentSwaps(activePubkey);

  const handleSearch = () => {
    const trimmed = pubkeyInput.trim();
    if (trimmed) setActivePubkey(trimmed);
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-950/80 backdrop-blur-sm sticky top-0 z-10">
        <div className="container mx-auto px-4 py-3 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-yellow-400 to-amber-500">
            <Zap className="h-5 w-5 text-slate-950" fill="currentColor" />
          </div>
          <h1 className="text-lg font-bold tracking-tight">PesaLN Dashboard</h1>
        </div>
      </header>

      <div className="container mx-auto px-4 py-6 max-w-3xl">
        {/* Search */}
        <Card className="border-slate-800 bg-slate-900/50 mb-6">
          <CardContent className="pt-6">
            <div className="flex gap-2">
              <Input
                placeholder="Enter agent pubkey (hex or npub)…"
                value={pubkeyInput}
                onChange={(e) => setPubkeyInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                className="bg-slate-950 border-slate-700 text-slate-100 placeholder:text-slate-600 font-mono text-sm"
              />
              <Button
                onClick={handleSearch}
                className="bg-gradient-to-r from-yellow-400 to-amber-500 text-slate-950 font-semibold hover:from-yellow-300 hover:to-amber-400"
              >
                <Search className="h-4 w-4 mr-2" />
                Find
              </Button>
            </div>
          </CardContent>
        </Card>

        {!activePubkey && (
          <Card className="border-dashed border-slate-700 bg-slate-900/30">
            <CardContent className="py-12 px-8 text-center">
              <Search className="h-10 w-10 text-slate-600 mx-auto mb-3" />
              <p className="text-slate-400 mb-1">Search for an agent</p>
              <p className="text-sm text-slate-500">Enter a Nostr public key to view agent details and swap history.</p>
            </CardContent>
          </Card>
        )}

        {activePubkey && (
          <div className="space-y-4">
            {/* Agent Info */}
            <Card className="border-slate-800 bg-slate-900/50">
              <CardHeader>
                <CardTitle className="text-slate-100 text-base flex items-center gap-2">
                  <Store className="h-4 w-4 text-yellow-400" />
                  Agent Definition (PIP-00)
                </CardTitle>
              </CardHeader>
              <CardContent>
                {agentDef.isLoading && <AgentSkeleton />}
                {agentDef.data && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <InfoBox label="Agent Number" value={agentDef.data.agentNumber} />
                      <InfoBox label="Kiosk Name" value={agentDef.data.kioskName} />
                      <InfoBox label="Currency" value={`${agentDef.data.currency} ${CURRENCIES.find(c => c.code === agentDef.data?.currency)?.flag ?? ''}`} />
                      <InfoBox label="Float (msat)" value={agentDef.data.floatMsat.toLocaleString()} />
                    </div>
                    {agentDef.data.location && <InfoBox label="Location" value={agentDef.data.location} />}
                    {agentDef.data.commissionBps !== undefined && (
                      <InfoBox label="Commission" value={`${(agentDef.data.commissionBps / 100).toFixed(2)}%`} />
                    )}
                    <div className="rounded-md bg-slate-950/50 border border-slate-800 p-3 flex items-center gap-2">
                      <AtSign className="h-4 w-4 text-yellow-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500 mb-0.5">Lightning Address</p>
                        <p className="text-sm font-medium text-slate-200 truncate">{agentDef.data.lightningAddress}</p>
                      </div>
                    </div>
                    <div className="rounded-md bg-slate-950/50 border border-slate-800 p-2">
                      <p className="text-xs text-slate-500 mb-1">Escrow Reference (naddr)</p>
                      <code className="text-[11px] text-slate-400 font-mono break-all">{agentDef.data.escrowNaddr}</code>
                    </div>
                  </div>
                )}
                {agentDef.data === null && !agentDef.isLoading && (
                  <p className="text-sm text-slate-500">No PIP-00 agent definition found for this pubkey.</p>
                )}
              </CardContent>
            </Card>

            {/* Escrow Descriptor */}
            <Card className="border-slate-800 bg-slate-900/50">
              <CardHeader>
                <CardTitle className="text-slate-100 text-base flex items-center gap-2">
                  <Shield className="h-4 w-4 text-green-400" />
                  Escrow Descriptor (PIP-01)
                </CardTitle>
              </CardHeader>
              <CardContent>
                {escrow.isLoading && <Skeleton className="h-20 w-full bg-slate-800" />}
                {escrow.data && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <InfoBox label="Mechanism" value={escrow.data.mechanism} />
                      <InfoBox label="Network" value={escrow.data.network} />
                      <InfoBox label="Settlement Timeout" value={`${escrow.data.settlementTimeout}s`} />
                      <InfoBox label="Max Amount" value={`${escrow.data.maxAmountMsat.toLocaleString()} msat`} />
                    </div>
                    <div className="rounded-md bg-slate-950/50 border border-slate-800 p-3 flex items-center gap-2">
                      <AtSign className="h-4 w-4 text-green-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500 mb-0.5">Settlement Address</p>
                        <p className="text-sm font-medium text-slate-200 truncate">{escrow.data.lightningAddress}</p>
                      </div>
                    </div>
                  </div>
                )}
                {escrow.data === null && !escrow.isLoading && (
                  <p className="text-sm text-slate-500">No PIP-01 escrow descriptor found.</p>
                )}
              </CardContent>
            </Card>

            {/* Swaps */}
            <Card className="border-slate-800 bg-slate-900/50">
              <CardHeader>
                <CardTitle className="text-slate-100 text-base flex items-center gap-2">
                  <Activity className="h-4 w-4 text-blue-400" />
                  Swap Requests (PIP-02)
                  {swaps.data && swaps.data.length > 0 && (
                    <Badge variant="secondary" className="ml-auto bg-slate-800 text-slate-300">{swaps.data.length}</Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {swaps.isLoading && (
                  <div className="space-y-2">
                    {[1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full bg-slate-800" />)}
                  </div>
                )}
                {swaps.data && swaps.data.length === 0 && (
                  <p className="text-sm text-slate-500 py-4 text-center">No swap requests yet.</p>
                )}
                {swaps.data && swaps.data.length > 0 && (
                  <div className="space-y-2">
                    {swaps.data.map((swap) => {
                      const meta = STATE_META[swap.state];
                      const dirIcon = swap.direction === 'withdraw'
                        ? <ArrowUpRight className="h-4 w-4 text-red-400" />
                        : <ArrowDownLeft className="h-4 w-4 text-green-400" />;
                      return (
                        <div key={swap.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              {dirIcon}
                              <span className="text-sm font-medium text-slate-200 capitalize">{swap.direction}</span>
                              <span className="text-xs text-slate-500">
                                {swap.fiatAmount.toLocaleString()} {swap.currency}
                              </span>
                            </div>
                            <Badge variant="outline" className={meta.color}>
                              {meta.icon}
                              {meta.label}
                            </Badge>
                          </div>
                          <div className="flex items-center justify-between text-xs text-slate-500">
                            <span>{(swap.msatAmount / 1000).toLocaleString()} sats @ {swap.rate} msat/unit</span>
                            <span>{new Date(swap.event.created_at * 1000).toLocaleString()}</span>
                          </div>
                          {swap.lnAddress && (
                            <div className="mt-1 flex items-center gap-1 text-[10px] text-slate-600">
                              <AtSign className="h-2.5 w-2.5" />
                              <span className="truncate">{swap.lnAddress}</span>
                            </div>
                          )}
                          {swap.paymentHash && (
                            <div className="mt-1 text-[10px] text-slate-600 font-mono truncate">
                              hash: {swap.paymentHash}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

function InfoBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-slate-950/50 border border-slate-800 p-3">
      <p className="text-xs text-slate-500 mb-1">{label}</p>
      <p className="text-sm font-medium text-slate-200">{value}</p>
    </div>
  );
}

function AgentSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3">
      {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-16 bg-slate-800" />)}
    </div>
  );
}
