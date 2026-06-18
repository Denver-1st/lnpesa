import { useState } from 'react';
import { useSeoMeta } from '@unhead/react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/hooks/useToast';
import { useAgentOnboarding, type OnboardingFormData } from '@/hooks/useAgentOnboarding';
import { CURRENCIES, isValidLightningAddress, type AgentCurrency } from '@/lib/pontmore/types';
import { initTelegramWebApp, sendToBot, isTelegramWebApp, getTelegramUser } from '@/lib/telegram';
import {
  Zap,
  Store,
  Wallet,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Shield,
  KeyRound,
  Hash,
  AlertTriangle,
  Loader2,
  Terminal,
  AtSign,
} from 'lucide-react';
import { useEffect } from 'react';

const STEPS = ['Identity', 'Lightning Address', 'Currency & Float', 'Review', 'Credentials'] as const;

export default function Onboarding() {
  useSeoMeta({
    title: 'Become a PesaLN Agent — Onboarding',
    description: 'Register as a decentralized mobile money agent powered by Lightning and the Pontmore Protocol.',
  });

  const { toast } = useToast();
  const { onboard, isPending, result, error } = useAgentOnboarding();
  const [step, setStep] = useState(0);
  const [sentToBot, setSentToBot] = useState(false);

  // Form state
  const [kioskName, setKioskName] = useState('');
  const [lightningAddress, setLightningAddress] = useState('');
  const [currency, setCurrency] = useState<AgentCurrency>('KES');
  const [floatAmount, setFloatAmount] = useState('');
  const [location, setLocation] = useState('');

  // Initialize Telegram WebApp on mount
  useEffect(() => {
    initTelegramWebApp();
  }, []);

  const canProceed = () => {
    switch (step) {
      case 0: return kioskName.trim().length >= 2;
      case 1: return isValidLightningAddress(lightningAddress.trim());
      case 2: return floatAmount !== '' && parseFloat(floatAmount) > 0;
      case 3: return true;
      default: return false;
    }
  };

  const handleGenerate = async () => {
    const formData: OnboardingFormData = {
      kioskName: kioskName.trim(),
      currency,
      floatAmount: parseFloat(floatAmount),
      lightningAddress: lightningAddress.trim(),
      ...(location.trim() && { location: location.trim() }),
    };

    try {
      await onboard(formData);
      setStep(4); // Move to credentials step
    } catch {
      toast({
        title: 'Onboarding failed',
        description: error?.message ?? 'Could not publish agent records to Nostr relays.',
        variant: 'destructive',
      });
    }
  };

  const handleSendToBot = () => {
    if (!result) return;
    sendToBot(result.identity);
    setSentToBot(true);
    toast({
      title: 'Identity sent to bot',
      description: 'Agent registration complete. You can close this window.',
    });
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: 'Copied', description: `${label} copied to clipboard` });
  };

  const tgUser = getTelegramUser();
  const inTelegram = isTelegramWebApp();

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-slate-100">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-950/80 backdrop-blur-sm sticky top-0 z-10">
        <div className="container mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-yellow-400 to-amber-500">
              <Zap className="h-5 w-5 text-slate-950" fill="currentColor" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">PesaLN</h1>
              <p className="text-[10px] text-slate-400 -mt-0.5">Pontmore Protocol Agent Onboarding</p>
            </div>
          </div>
          {inTelegram && tgUser && (
            <Badge variant="secondary" className="bg-slate-800 text-slate-300 border-slate-700">
              <Terminal className="h-3 w-3 mr-1" />
              {tgUser.first_name}
            </Badge>
          )}
        </div>
      </header>

      <div className="container mx-auto px-4 py-6 max-w-2xl">
        {/* Progress */}
        {step < 4 && (
          <div className="mb-6">
            <div className="flex justify-between mb-2">
              {STEPS.slice(0, 4).map((label, i) => (
                <span key={label} className={`text-xs font-medium ${i <= step ? 'text-yellow-400' : 'text-slate-500'}`}>
                  {i + 1}. {label}
                </span>
              ))}
            </div>
            <Progress value={((step + 1) / 4) * 100} className="h-1.5 bg-slate-800" />
          </div>
        )}

        {/* Step 0: Identity */}
        {step === 0 && (
          <Card className="border-slate-800 bg-slate-900/50">
            <CardHeader>
              <div className="flex items-center gap-3 mb-1">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-800">
                  <Store className="h-5 w-5 text-yellow-400" />
                </div>
                <div>
                  <CardTitle className="text-slate-100">Kiosk Identity</CardTitle>
                  <CardDescription className="text-slate-400">Name your mobile money kiosk</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="kioskName" className="text-slate-300">Kiosk / Agent Name</Label>
                <Input
                  id="kioskName"
                  placeholder="e.g. Mama Wanjiku Float Hub"
                  value={kioskName}
                  onChange={(e) => setKioskName(e.target.value)}
                  className="bg-slate-950 border-slate-700 text-slate-100 placeholder:text-slate-600"
                  maxLength={60}
                />
                <p className="text-xs text-slate-500">This name will be visible to customers on the Nostr network.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="location" className="text-slate-300">Location <span className="text-slate-500">(optional)</span></Label>
                <Input
                  id="location"
                  placeholder="e.g. Nairobi, Kenya"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="bg-slate-950 border-slate-700 text-slate-100 placeholder:text-slate-600"
                  maxLength={80}
                />
              </div>
            </CardContent>
          </Card>
        )}

        {/* Step 1: Lightning Address */}
        {step === 1 && (
          <Card className="border-slate-800 bg-slate-900/50">
            <CardHeader>
              <div className="flex items-center gap-3 mb-1">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-800">
                  <AtSign className="h-5 w-5 text-yellow-400" />
                </div>
                <div>
                  <CardTitle className="text-slate-100">Lightning Address</CardTitle>
                  <CardDescription className="text-slate-400">Where Lightning payments will settle</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="lnAddress" className="text-slate-300">Your Lightning Address</Label>
                <Input
                  id="lnAddress"
                  placeholder="e.g. agent@walletofsatoshi.com"
                  value={lightningAddress}
                  onChange={(e) => setLightningAddress(e.target.value)}
                  className="bg-slate-950 border-slate-700 text-slate-100 placeholder:text-slate-600"
                  type="email"
                  autoComplete="off"
                />
                <p className="text-xs text-slate-500">
                  This is the Lightning Address from your custodial wallet (e.g. Wallet of Satoshi, Phoenix,
                  Blixt). Customers' Lightning payments for withdrawals will settle here. You don't need
                  your own Lightning node.
                </p>
              </div>
              <div className="flex items-start gap-3 rounded-lg border border-blue-800/50 bg-blue-950/20 p-3">
                <Shield className="h-4 w-4 text-blue-400 shrink-0 mt-0.5" />
                <div className="text-xs text-blue-200/80">
                  <p className="font-medium text-blue-300 mb-1">No node required</p>
                  PesaLN uses LNURL-pay to resolve invoices from your Lightning Address. Any custodial
                  wallet that supports Lightning Addresses works — no LND, no channel management.
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Step 2: Currency & Float */}
        {step === 1 && (
          <Card className="border-slate-800 bg-slate-900/50">
            <CardHeader>
              <div className="flex items-center gap-3 mb-1">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-800">
                  <Wallet className="h-5 w-5 text-yellow-400" />
                </div>
                <div>
                  <CardTitle className="text-slate-100">Currency & Float</CardTitle>
                  <CardDescription className="text-slate-400">Set your operating currency and float deposit</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label className="text-slate-300">Currency</Label>
                <Select value={currency} onValueChange={(v) => setCurrency(v as AgentCurrency)}>
                  <SelectTrigger className="bg-slate-950 border-slate-700 text-slate-100">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-slate-900 border-slate-700">
                    {CURRENCIES.map((c) => (
                      <SelectItem key={c.code} value={c.code} className="text-slate-100 focus:bg-slate-800">
                        <span className="mr-2">{c.flag}</span>
                        {c.code} — {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="float" className="text-slate-300">Float Deposit ({currency})</Label>
                <Input
                  id="float"
                  type="number"
                  placeholder="e.g. 50000"
                  value={floatAmount}
                  onChange={(e) => setFloatAmount(e.target.value)}
                  className="bg-slate-950 border-slate-700 text-slate-100 placeholder:text-slate-600"
                  min="0"
                />
                <p className="text-xs text-slate-500">
                  Your initial float balance. This is the fiat liquidity you're committing to the network.
                  It will be recorded in millisatoshi on your PIP-00 agent record.
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Step 3: Review */}
        {step === 3 && (
          <Card className="border-slate-800 bg-slate-900/50">
            <CardHeader>
              <CardTitle className="text-slate-100">Review & Generate</CardTitle>
              <CardDescription className="text-slate-400">
                Verify your details. A new Nostr keypair will be generated for your agent identity.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-4 space-y-3">
                <ReviewRow label="Kiosk Name" value={kioskName} />
                <ReviewRow label="Lightning Address" value={lightningAddress} />
                <ReviewRow label="Currency" value={currency} />
                <ReviewRow label="Float Deposit" value={parseFloat(floatAmount).toLocaleString()} />
                {location && <ReviewRow label="Location" value={location} />}
                <Separator className="bg-slate-800" />
                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-400">Protocol Events to be published:</p>
                  <div className="flex items-center gap-2 text-xs">
                    <Badge variant="outline" className="border-yellow-500/30 text-yellow-400 bg-yellow-500/10">PIP-01</Badge>
                    <span className="text-slate-400">Escrow Descriptor (Kind 30361) — <code className="text-slate-300">lightning_address</code></span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <Badge variant="outline" className="border-green-500/30 text-green-400 bg-green-500/10">PIP-00</Badge>
                    <span className="text-slate-400">Agent Definition (Kind 30360) — references PIP-01</span>
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-lg border border-amber-800/50 bg-amber-950/30 p-3">
                <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-200/80">
                  <p className="font-medium text-amber-300 mb-1">Key Security Notice</p>
                  A new Nostr private key (nsec) will be generated for your agent. This key controls your
                  agent identity and all swap operations. It will be securely transmitted to the Telegram
                  bot via Telegram's encrypted channel. Store it safely — losing it means losing your agent identity.
                </div>
              </div>

              {error && (
                <div className="rounded-lg border border-red-800/50 bg-red-950/30 p-3 text-sm text-red-300">
                  {error.message}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Step 4: Credentials */}
        {step === 4 && result && (
          <div className="space-y-4">
            <Card className="border-green-800/50 bg-green-950/20">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="h-8 w-8 text-green-400" />
                  <div>
                    <h2 className="text-lg font-bold text-slate-100">Agent Registered!</h2>
                    <p className="text-sm text-slate-400">Your PIP-00 and PIP-01 events are live on Nostr.</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-800 bg-slate-900/50">
              <CardHeader>
                <CardTitle className="text-slate-100 text-base">Agent Credentials</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <CredentialRow
                  icon={<Hash className="h-4 w-4" />}
                  label="Agent Number"
                  value={result.identity.agentNumber}
                  onCopy={() => copyToClipboard(result.identity.agentNumber, 'Agent Number')}
                />
                <CredentialRow
                  icon={<KeyRound className="h-4 w-4" />}
                  label="Public Key (npub)"
                  value={result.identity.npub}
                  onCopy={() => copyToClipboard(result.identity.npub, 'npub')}
                  mono
                />
                <CredentialRow
                  icon={<Shield className="h-4 w-4" />}
                  label="Secret Key (nsec)"
                  value={result.identity.nsec}
                  onCopy={() => copyToClipboard(result.identity.nsec, 'nsec')}
                  mono
                  sensitive
                />
                <Separator className="bg-slate-800" />
                <CredentialRow
                  icon={<Store className="h-4 w-4" />}
                  label="Kiosk Name"
                  value={result.identity.kioskName}
                />
                <CredentialRow
                  icon={<AtSign className="h-4 w-4" />}
                  label="Lightning Address"
                  value={result.identity.lightningAddress}
                  onCopy={() => copyToClipboard(result.identity.lightningAddress, 'Lightning Address')}
                />
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-md bg-slate-950/50 border border-slate-800 p-3">
                    <p className="text-xs text-slate-500 mb-1">Currency</p>
                    <p className="text-sm font-medium text-slate-200">{result.identity.currency}</p>
                  </div>
                  <div className="rounded-md bg-slate-950/50 border border-slate-800 p-3">
                    <p className="text-xs text-slate-500 mb-1">Float (msat)</p>
                    <p className="text-sm font-medium text-slate-200">{result.identity.floatMsat.toLocaleString()}</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-800 bg-slate-900/50">
              <CardHeader>
                <CardTitle className="text-slate-100 text-base">Protocol Events</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <EventRef label="PIP-01 Escrow (naddr)" value={result.identity.escrowNaddr} onCopy={() => copyToClipboard(result.identity.escrowNaddr, 'Escrow naddr')} />
                <EventRef label="PIP-00 Agent (naddr)" value={result.identity.agentNaddr} onCopy={() => copyToClipboard(result.identity.agentNaddr, 'Agent naddr')} />
                <EventRef label="PIP-01 Event ID" value={result.escrowEvent.id} onCopy={() => copyToClipboard(result.escrowEvent.id, 'Escrow event ID')} />
                <EventRef label="PIP-00 Event ID" value={result.agentEvent.id} onCopy={() => copyToClipboard(result.agentEvent.id, 'Agent event ID')} />
              </CardContent>
            </Card>

            {/* Send to bot */}
            <Card className={`border-2 ${sentToBot ? 'border-green-700/50 bg-green-950/20' : 'border-yellow-600/50 bg-yellow-950/10'}`}>
              <CardContent className="pt-6">
                {sentToBot ? (
                  <div className="flex items-center gap-3">
                    <CheckCircle2 className="h-6 w-6 text-green-400" />
                    <div>
                      <p className="font-medium text-slate-100">Identity sent to Telegram bot</p>
                      <p className="text-sm text-slate-400">You can now close this window and return to the bot.</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-300">
                      Send your agent identity to the PesaLN bot to complete registration.
                      The bot will store your credentials and activate your agent account.
                    </p>
                    <Button
                      onClick={handleSendToBot}
                      className="w-full bg-gradient-to-r from-yellow-400 to-amber-500 text-slate-950 font-semibold hover:from-yellow-300 hover:to-amber-400"
                      size="lg"
                    >
                      <Terminal className="h-4 w-4 mr-2" />
                      Send Identity to Bot
                    </Button>
                    {!inTelegram && (
                      <p className="text-xs text-slate-500 text-center">
                        Running outside Telegram — sendData will be logged to console in dev mode.
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* Loading state */}
        {isPending && (
          <Card className="border-slate-800 bg-slate-900/50">
            <CardContent className="pt-6 flex flex-col items-center gap-3">
              <Loader2 className="h-8 w-8 text-yellow-400 animate-spin" />
              <p className="text-sm text-slate-400">Generating keypair & publishing to Nostr relays…</p>
            </CardContent>
          </Card>
        )}

        {/* Navigation */}
        {step < 4 && !isPending && (
          <div className="flex justify-between mt-6">
            <Button
              variant="ghost"
              onClick={() => setStep(Math.max(0, step - 1))}
              disabled={step === 0}
              className="text-slate-400 hover:text-slate-200"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back
            </Button>
            {step < 3 ? (
              <Button
                onClick={() => setStep(step + 1)}
                disabled={!canProceed()}
                className="bg-gradient-to-r from-yellow-400 to-amber-500 text-slate-950 font-semibold hover:from-yellow-300 hover:to-amber-400"
              >
                Continue
                <ArrowRight className="h-4 w-4 ml-2" />
              </Button>
            ) : (
              <Button
                onClick={handleGenerate}
                disabled={!canProceed()}
                className="bg-gradient-to-r from-yellow-400 to-amber-500 text-slate-950 font-semibold hover:from-yellow-300 hover:to-amber-400"
              >
                <Zap className="h-4 w-4 mr-2" fill="currentColor" />
                Generate & Publish
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <footer className="border-t border-slate-800 mt-8 py-4">
        <div className="container mx-auto px-4 text-center">
          <p className="text-xs text-slate-600">
            Vibed with <a href="https://shakespeare.diy" target="_blank" rel="noopener noreferrer" className="text-slate-500 hover:text-yellow-400 underline">Shakespeare</a>
            {' · '}
            Powered by the <span className="text-slate-500">Pontmore Protocol</span>
          </p>
        </div>
      </footer>
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between items-center">
      <span className="text-sm text-slate-400">{label}</span>
      <span className="text-sm font-medium text-slate-200">{value}</span>
    </div>
  );
}

function CredentialRow({
  icon,
  label,
  value,
  onCopy,
  mono,
  sensitive,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  onCopy: () => void;
  mono?: boolean;
  sensitive?: boolean;
}) {
  const [revealed, setRevealed] = useState(!sensitive);
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <span className="text-slate-500">{icon}</span>
        <Label className="text-xs text-slate-400">{label}</Label>
        {sensitive && (
          <button
            onClick={() => setRevealed(!revealed)}
            className="text-xs text-yellow-400 hover:text-yellow-300 ml-auto"
          >
            {revealed ? 'Hide' : 'Reveal'}
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        <code className={`flex-1 rounded-md bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs text-slate-300 truncate ${mono ? 'font-mono' : ''}`}>
          {revealed ? value : '••••••••••••••••••••••••••••••••'}
        </code>
        <Button size="icon" variant="ghost" onClick={onCopy} className="shrink-0 text-slate-400 hover:text-slate-200">
          <Copy className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function EventRef({ label, value, onCopy }: { label: string; value: string; onCopy: () => void }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs text-slate-400">{label}</Label>
      <div className="flex items-center gap-2">
        <code className="flex-1 rounded-md bg-slate-950/70 border border-slate-800 px-3 py-1.5 text-[11px] text-slate-400 truncate font-mono">
          {value}
        </code>
        <Button size="icon" variant="ghost" onClick={onCopy} className="shrink-0 h-7 w-7 text-slate-500 hover:text-slate-300">
          <Copy className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
