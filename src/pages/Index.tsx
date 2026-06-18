import { useSeoMeta } from '@unhead/react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Zap,
  Store,
  Wallet,
  Shield,
  ArrowRight,
  Terminal,
  Activity,
  Lock,
  Globe,
  Smartphone,
} from 'lucide-react';

const Index = () => {
  useSeoMeta({
    title: 'PesaLN — Decentralized Mobile Money on Lightning',
    description: 'A decentralized mobile money gateway powered by Lightning and the Pontmore Protocol. Become an agent, manage float, and process swaps over Nostr.',
  });

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-slate-100">
      {/* Nav */}
      <nav className="border-b border-slate-800/50 backdrop-blur-sm sticky top-0 z-10 bg-slate-950/60">
        <div className="container mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-yellow-400 to-amber-500">
              <Zap className="h-5 w-5 text-slate-950" fill="currentColor" />
            </div>
            <span className="text-lg font-bold tracking-tight">PesaLN</span>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/dashboard">
              <Button variant="ghost" className="text-slate-400 hover:text-slate-200">
                <Activity className="h-4 w-4 mr-1.5" />
                Dashboard
              </Button>
            </Link>
            <Link to="/onboarding">
              <Button className="bg-gradient-to-r from-yellow-400 to-amber-500 text-slate-950 font-semibold hover:from-yellow-300 hover:to-amber-400">
                Become an Agent
              </Button>
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="container mx-auto px-4 pt-16 pb-12 text-center max-w-3xl">
        <Badge variant="outline" className="mb-4 border-yellow-500/30 text-yellow-400 bg-yellow-500/10">
          <Zap className="h-3 w-3 mr-1" fill="currentColor" />
          Powered by the Pontmore Protocol
        </Badge>
        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight mb-4 bg-gradient-to-b from-white to-slate-400 bg-clip-text text-transparent">
          Decentralized Mobile Money
          <br />
          on the Lightning Network
        </h1>
        <p className="text-lg text-slate-400 mb-8 max-w-2xl mx-auto">
          PesaLN turns any kiosk into a self-sovereign cash-in / cash-out point.
          Agent identities live on Nostr. Escrow is enforced by Lightning hold invoices.
          No servers. No custodians. Just the protocol.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link to="/onboarding">
            <Button size="lg" className="w-full sm:w-auto bg-gradient-to-r from-yellow-400 to-amber-500 text-slate-950 font-semibold hover:from-yellow-300 hover:to-amber-400">
              <Store className="h-5 w-5 mr-2" />
              Start Agent Onboarding
              <ArrowRight className="h-4 w-4 ml-2" />
            </Button>
          </Link>
          <Link to="/dashboard">
            <Button size="lg" variant="outline" className="w-full sm:w-auto border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800">
              <Activity className="h-5 w-5 mr-2" />
              View Agent Dashboard
            </Button>
          </Link>
        </div>
      </section>

      {/* Protocol cards */}
      <section className="container mx-auto px-4 pb-12 max-w-4xl">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <ProtocolCard
            pip="PIP-01"
            kind="30361"
            title="Escrow Descriptor"
            description="Declares the settlement mechanism (lightning_address) and the agent's Lightning Address before agent discovery."
            icon={<Shield className="h-5 w-5 text-green-400" />}
          />
          <ProtocolCard
            pip="PIP-00"
            kind="30360"
            title="Agent Definition"
            description="The Nostr pubkey IS the agent identity. References the escrow descriptor and declares float, currency, and kiosk name."
            icon={<Store className="h-5 w-5 text-yellow-400" />}
          />
          <ProtocolCard
            pip="PIP-02"
            kind="7300"
            title="Swap State Machine"
            description="Immutable swap requests for withdraw/deposit. State transitions are append-only audit trails on Nostr."
            icon={<Activity className="h-5 w-5 text-blue-400" />}
          />
        </div>
      </section>

      {/* How it works */}
      <section className="container mx-auto px-4 pb-16 max-w-4xl">
        <h2 className="text-2xl font-bold text-center mb-8 text-slate-100">How It Works</h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <StepCard
            num="1"
            icon={<Smartphone className="h-5 w-5 text-yellow-400" />}
            title="Open Telegram"
            description="Customer taps /start. Customers can withdraw cash. Agents see a menu to initiate deposits and view their profile."
          />
          <StepCard
            num="2"
            icon={<Store className="h-5 w-5 text-yellow-400" />}
            title="Agent Onboards"
            description="New agents open the WebApp, set kiosk name, currency & float. A Nostr keypair is generated on-device."
          />
          <StepCard
            num="3"
            icon={<Shield className="h-5 w-5 text-green-400" />}
            title="Lightning Address Declared"
            description="PIP-01 escrow descriptor + PIP-00 agent definition published to Nostr. The agent's Lightning Address is the settlement endpoint."
          />
          <StepCard
            num="4"
            icon={<Zap className="h-5 w-5 text-yellow-400" />}
            title="Swaps Execute"
            description="Customers initiate withdrawals (pay Lightning → get cash). Agents initiate deposits (collect cash → send Lightning). Settlement via Lightning Addresses."
          />
        </div>
      </section>

      {/* Features */}
      <section className="container mx-auto px-4 pb-16 max-w-4xl">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FeatureCard
            icon={<Lock className="h-5 w-5 text-yellow-400" />}
            title="Non-Custodial"
            description="Agent keys are generated client-side and never touch a server. The Nostr pubkey is the only identity."
          />
          <FeatureCard
            icon={<Globe className="h-5 w-5 text-yellow-400" />}
            title="Globally Discoverable"
            description="Agents are discoverable via standard Nostr queries. No central registry or API keys needed."
          />
          <FeatureCard
            icon={<Terminal className="h-5 w-5 text-yellow-400" />}
            title="Telegram-Native UX"
            description="The bot handles the conversational flow. The WebApp handles onboarding and credential management."
          />
          <FeatureCard
            icon={<Wallet className="h-5 w-5 text-yellow-400" />}
            title="Lightning Address Settlement"
            description="Agents declare their LN address — payments settle via LNURL-pay. No Lightning node, no channel management. Works with Wallet of Satoshi, Phoenix, and more."
          />
        </div>
      </section>

      {/* CTA */}
      <section className="container mx-auto px-4 pb-16 max-w-2xl text-center">
        <Card className="border-slate-800 bg-gradient-to-br from-slate-900 to-slate-950">
          <CardContent className="pt-8 pb-8">
            <h2 className="text-2xl font-bold text-slate-100 mb-2">Ready to become an agent?</h2>
            <p className="text-slate-400 mb-6">Generate your Nostr identity and publish your agent record in under a minute.</p>
            <Link to="/onboarding">
              <Button size="lg" className="bg-gradient-to-r from-yellow-400 to-amber-500 text-slate-950 font-semibold hover:from-yellow-300 hover:to-amber-400">
                <Zap className="h-5 w-5 mr-2" fill="currentColor" />
                Start Onboarding
              </Button>
            </Link>
          </CardContent>
        </Card>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-800 py-6">
        <div className="container mx-auto px-4 text-center">
          <p className="text-xs text-slate-600">
            Vibed with <a href="https://shakespeare.diy" target="_blank" rel="noopener noreferrer" className="text-slate-500 hover:text-yellow-400 underline">Shakespeare</a>
            {' · '}
            Powered by <span className="text-slate-500">Lightning</span> + <span className="text-slate-500">Nostr</span> + <span className="text-slate-500">Pontmore Protocol</span>
          </p>
        </div>
      </footer>
    </div>
  );
};

function ProtocolCard({ pip, kind, title, description, icon }: {
  pip: string; kind: string; title: string; description: string; icon: React.ReactNode;
}) {
  return (
    <Card className="border-slate-800 bg-slate-900/50">
      <CardContent className="pt-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800">{icon}</div>
          <Badge variant="outline" className="border-slate-700 text-slate-400">{pip}</Badge>
        </div>
        <h3 className="text-sm font-semibold text-slate-100 mb-1">{title}</h3>
        <p className="text-xs text-slate-500 mb-2">Kind {kind}</p>
        <p className="text-sm text-slate-400">{description}</p>
      </CardContent>
    </Card>
  );
}

function StepCard({ num, icon, title, description }: {
  num: string; icon: React.ReactNode; title: string; description: string;
}) {
  return (
    <div className="relative">
      <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 h-full">
        <div className="flex items-center gap-2 mb-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-yellow-400/20 text-yellow-400 text-xs font-bold">{num}</span>
          {icon}
        </div>
        <h3 className="text-sm font-semibold text-slate-100 mb-1">{title}</h3>
        <p className="text-xs text-slate-400">{description}</p>
      </div>
    </div>
  );
}

function FeatureCard({ icon, title, description }: {
  icon: React.ReactNode; title: string; description: string;
}) {
  return (
    <Card className="border-slate-800 bg-slate-900/50">
      <CardContent className="pt-5 flex gap-3">
        <div className="shrink-0">{icon}</div>
        <div>
          <h3 className="text-sm font-semibold text-slate-100 mb-1">{title}</h3>
          <p className="text-sm text-slate-400">{description}</p>
        </div>
      </CardContent>
    </Card>
  );
}

export default Index;
