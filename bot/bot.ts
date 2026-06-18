/**
 * PesaLN Telegram Bot — Core Bot Logic
 *
 * Handles:
 *   - /start command with inline keyboard (Withdraw, Deposit, Become an Agent)
 *   - WebApp data interception (agent registration from onboarding flow)
 *   - Withdrawal flow (creates PIP-02 Swap Requests)
 *   - Deposit flow (generates Lightning invoices, creates PIP-02 Swap Requests)
 *
 * The bot translates user actions into Pontmore Protocol events:
 *   - "Become an Agent" → opens WebApp → receives AgentIdentity → registers in DB
 *   - "Withdraw" → prompts amount → creates PIP-02 swap targeting agent's pubkey
 *   - "Deposit" → generates hold invoice → creates PIP-02 swap
 */

import { Bot, InlineKeyboard, session, type Context, type SessionData } from 'grammy';
import { finalizeEvent, nip19, type EventTemplate } from 'nostr-tools';
import { SimplePool } from 'nostr-tools/pool';
import type { AgentIdentity } from '../src/lib/pontmore/types.js';
import { compileSwapRequest } from '../src/lib/pontmore/pip02.js';
import { AgentDB } from './db.js';
import { LightningConnector } from './lightning.js';

// ─────────────────────────────────────────────────────────────────────────────
// Configuration
// ─────────────────────────────────────────────────────────────────────────────

const BOT_TOKEN = process.env.BOT_TOKEN ?? '';
const WEBAPP_URL = process.env.WEBAPP_URL ?? 'https://pesaln.app/onboarding';
const DB_PATH = process.env.DB_PATH ?? './data/pesaln.db';
const NOSTR_RELAYS = (process.env.NOSTR_RELAYS ?? 'wss://relay.ditto.pub,wss://relay.primal.net,wss://relay.damus.io').split(',');
const LND_URL = process.env.LND_URL ?? '';
const LND_MACAROON = process.env.LND_MACAROON ?? '';

if (!BOT_TOKEN) {
  throw new Error('BOT_TOKEN environment variable is required. Get one from @BotFather.');
}

// ─────────────────────────────────────────────────────────────────────────────
// Session shape for conversational flows
// ─────────────────────────────────────────────────────────────────────────────

interface PesaLNSession extends SessionData {
  /** Current flow state */
  flow?: 'withdraw_amount' | 'withdraw_phone' | 'deposit_amount';
  /** Agent pubkey for the current user (if they are an agent) */
  agentPubkey?: string;
  /** Stashed amount for multi-step flows */
  stashedAmount?: number;
}

type PesaLNContext = Context & PesaLNSession;

// ─────────────────────────────────────────────────────────────────────────────
// Bot Implementation
// ─────────────────────────────────────────────────────────────────────────────

export class PesaLNBot {
  private bot: Bot<PesaLNContext>;
  private db: AgentDB;
  private pool: SimplePool;
  private lightning: LightningConnector;

  constructor() {
    this.bot = new Bot<PesaLNContext>(BOT_TOKEN);
    this.db = new AgentDB(DB_PATH);
    this.pool = new SimplePool();
    this.lightning = new LightningConnector({ url: LND_URL, macaroon: LND_MACAROON });

    this.setupMiddleware();
    this.setupCommands();
    this.setupWebAppData();
    this.setupFlows();
  }

  // ─── Middleware ──────────────────────────────────────────────────────────

  private setupMiddleware() {
    // Initialize session for conversational flows
    this.bot.use(
      session({
        initial: (): PesaLNSession => ({}),
      }),
    );
  }

  // ─── Commands ─────────────────────────────────────────────────────────────

  private setupCommands() {
    // /start — main menu with inline keyboard
    this.bot.command('start', async (ctx) => {
      const keyboard = new InlineKeyboard()
        .text('💸 Withdraw', 'flow_withdraw')
        .text('💰 Deposit', 'flow_deposit')
        .row()
        .text('🏪 Become an Agent', 'flow_become_agent')
        .row()
        .text('📊 My Swaps', 'action_my_swaps')
        .text('❓ Help', 'action_help');

      await ctx.reply(
        '*Welcome to PesaLN* ⚡\n\n' +
        'Decentralized mobile money on Lightning.\n' +
        'Powered by the Pontmore Protocol.\n\n' +
        'Choose an action below:',
        { parse_mode: 'Markdown', reply_markup: keyboard },
      );
    });

    // /help — help text
    this.bot.command('help', async (ctx) => {
      await ctx.reply(
        '*PesaLN Commands*\n\n' +
        '/start — Main menu\n' +
        '/agent — View your agent status\n' +
        '/swaps — View your swap history\n' +
        '/help — This message\n\n' +
        '_Powered by Lightning + Nostr + Pontmore Protocol_',
        { parse_mode: 'Markdown' },
      );
    });

    // /agent — show agent status
    this.bot.command('agent', async (ctx) => {
      const tgUserId = ctx.from?.id;
      if (!tgUserId) return;

      const agent = this.db.getAgentByTelegramId(tgUserId);
      if (!agent) {
        await ctx.reply(
          'You are not registered as an agent yet.\n\n' +
          'Use /start and tap "Become an Agent" to onboard.',
        );
        return;
      }

      await ctx.reply(
        `*Your Agent Profile*\n\n` +
        `🏪 Kiosk: ${agent.kioskName}\n` +
        `🔢 Agent #: ${agent.agentNumber}\n` +
        `💱 Currency: ${agent.currency}\n` +
        `💸 Float: ${agent.floatMsat.toLocaleString()} msat\n` +
        `🔑 Pubkey: \`${agent.pubkey.slice(0, 16)}…\`\n` +
        `📍 naddr: \`${agent.agentNaddr.slice(0, 30)}…\``,
        { parse_mode: 'Markdown' },
      );
    });

    // /swaps — show swap history
    this.bot.command('swaps', async (ctx) => {
      const tgUserId = ctx.from?.id;
      if (!tgUserId) return;

      const agent = this.db.getAgentByTelegramId(tgUserId);
      if (!agent) {
        await ctx.reply('You are not registered as an agent. Use /start to onboard.');
        return;
      }

      await this.showSwapHistory(ctx, agent.pubkey);
    });
  }

  // ─── Inline Keyboard Callbacks ─────────────────────────────────────────────

  private setupCallbacks() {
    // Withdraw flow
    this.bot.callbackQuery('flow_withdraw', async (ctx) => {
      ctx.session.flow = 'withdraw_amount';
      await ctx.editMessageText(
        '*💸 Withdraw Cash*\n\n' +
        'Enter the amount you want to withdraw (in your local currency):\n\n' +
        '_Example: 5000_',
        { parse_mode: 'Markdown' },
      );
      await ctx.answerCallbackQuery();
    });

    // Deposit flow
    this.bot.callbackQuery('flow_deposit', async (ctx) => {
      ctx.session.flow = 'deposit_amount';
      await ctx.editMessageText(
        '*💰 Deposit Cash*\n\n' +
        'Enter the amount you want to deposit (in your local currency):\n\n' +
        '_Example: 2000_',
        { parse_mode: 'Markdown' },
      );
      await ctx.answerCallbackQuery();
    });

    // Become an Agent — opens WebApp
    this.bot.callbackQuery('flow_become_agent', async (ctx) => {
      const keyboard = new InlineKeyboard().webApp(
        '🏪 Open Onboarding',
        WEBAPP_URL,
      );
      await ctx.editMessageText(
        '*🏪 Become a PesaLN Agent*\n\n' +
        'You\'ll be guided through a quick onboarding process:\n' +
        '1. Set your kiosk name and currency\n' +
        '2. Declare your float deposit\n' +
        '3. A Nostr keypair will be generated for your agent identity\n' +
        '4. PIP-01 (escrow) and PIP-00 (agent) events are published to Nostr\n' +
        '5. Your identity is sent back here for registration\n\n' +
        'Tap the button below to start:',
        { parse_mode: 'Markdown', reply_markup: keyboard },
      );
      await ctx.answerCallbackQuery();
    });

    // My Swaps
    this.bot.callbackQuery('action_my_swaps', async (ctx) => {
      const tgUserId = ctx.from?.id;
      if (!tgUserId) return;

      const agent = this.db.getAgentByTelegramId(tgUserId);
      if (!agent) {
        await ctx.editMessageText(
          'You are not registered as an agent yet.\n\nUse /start and tap "Become an Agent".',
        );
        await ctx.answerCallbackQuery();
        return;
      }

      await this.showSwapHistory(ctx, agent.pubkey);
      await ctx.answerCallbackQuery();
    });

    // Help
    this.bot.callbackQuery('action_help', async (ctx) => {
      await ctx.editMessageText(
        '*PesaLN Help*\n\n' +
        '💸 *Withdraw* — Convert Lightning to local cash via an agent\n' +
        '💰 *Deposit* — Convert local cash to Lightning via an agent\n' +
        '🏪 *Become an Agent* — Register as a cash-in/cash-out point\n\n' +
        'All transactions are secured by Lightning hold invoices and recorded on Nostr via the Pontmore Protocol.\n\n' +
        'Use /start to return to the main menu.',
        { parse_mode: 'Markdown' },
      );
      await ctx.answerCallbackQuery();
    });
  }

  // ─── WebApp Data Interception ──────────────────────────────────────────────

  private setupWebAppData() {
    // Intercept data sent from the Telegram WebApp (onboarding flow)
    this.bot.on('message:web_app_data', async (ctx) => {
      const data = ctx.message.web_app_data.data;
      const tgUserId = ctx.from?.id;
      if (!tgUserId || !data) return;

      try {
        const identity: AgentIdentity = JSON.parse(data);

        // Register the agent in the operational database
        this.db.registerAgent({
          telegramId: tgUserId,
          agentNumber: identity.agentNumber,
          pubkey: identity.pubkey,
          nsec: identity.nsec, // Encrypted at rest in the DB layer
          npub: identity.npub,
          kioskName: identity.kioskName,
          currency: identity.currency,
          floatMsat: identity.floatMsat,
          escrowNaddr: identity.escrowNaddr,
          agentNaddr: identity.agentNaddr,
          onboardedAt: identity.onboardedAt,
        });

        await ctx.reply(
          `✅ *Agent Registered Successfully!*\n\n` +
          `🏪 Kiosk: ${identity.kioskName}\n` +
          `🔢 Agent #: ${identity.agentNumber}\n` +
          `💱 Currency: ${identity.currency}\n` +
          `💸 Float: ${identity.floatMsat.toLocaleString()} msat\n\n` +
          `Your PIP-00 and PIP-01 events are live on Nostr.\n` +
          `Customers can now withdraw and deposit with you.\n\n` +
          `Use /start to see the main menu.`,
          { parse_mode: 'Markdown' },
        );
      } catch (err) {
        console.error('Failed to process WebApp data:', err);
        await ctx.reply(
          '❌ Failed to register agent. Please try the onboarding flow again.\n' +
          'If the problem persists, contact support.',
        );
      }
    });
  }

  // ─── Conversational Flows ──────────────────────────────────────────────────

  private setupFlows() {
    // Handle text messages based on the current flow state
    this.bot.on('message:text', async (ctx) => {
      const flow = ctx.session.flow;
      if (!flow) return; // No active flow, ignore

      const text = ctx.message.text.trim();
      const tgUserId = ctx.from?.id;
      if (!tgUserId) return;

      const agent = this.db.getAgentByTelegramId(tgUserId);

      switch (flow) {
        case 'withdraw_amount': {
          const amount = parseFloat(text);
          if (isNaN(amount) || amount <= 0) {
            await ctx.reply('Please enter a valid positive number. Example: 5000');
            return;
          }

          if (!agent) {
            await ctx.reply('You need to be a registered agent. Use /start → "Become an Agent".');
            ctx.session.flow = undefined;
            return;
          }

          // Convert to msat (use stored FX rate or a default)
          const rate = this.getFxRate(agent.currency);
          const msatAmount = Math.round(amount * rate);

          // Create the hold invoice via Lightning connector
          const invoice = await this.lightning.createHoldInvoice({
            amountMsat: msatAmount,
            description: `PesaLN Withdrawal — ${agent.kioskName} #${agent.agentNumber}`,
            expiry: 3600,
          });

          // Create PIP-02 Swap Request (withdrawal)
          const swapTemplate = compileSwapRequest({
            agentPubkey: agent.pubkey,
            direction: 'withdraw',
            fiatAmount: Math.round(amount * 100), // minor units
            currency: agent.currency,
            msatAmount,
            rate,
            paymentHash: invoice.paymentHash,
            initialState: 'requested',
          });

          // Sign and publish the swap event using the agent's key
          const nsec = this.db.getAgentNsec(agent.pubkey);
          if (!nsec) {
            await ctx.reply('❌ Agent key not found. Please re-onboard.');
            ctx.session.flow = undefined;
            return;
          }

          const secretKey = nip19.decode(nsec).data as Uint8Array;
          const swapEvent = finalizeEvent(
            swapTemplate as EventTemplate,
            secretKey,
          );

          // Publish to Nostr relays
          await this.pool.publish(NOSTR_RELAYS, swapEvent);

          // Store swap in DB
          this.db.recordSwap({
            eventId: swapEvent.id,
            agentPubkey: agent.pubkey,
            direction: 'withdraw',
            state: 'requested',
            fiatAmount: Math.round(amount * 100),
            currency: agent.currency,
            msatAmount,
            rate,
            paymentHash: invoice.paymentHash,
            createdAt: swapEvent.created_at,
          });

          await ctx.reply(
            `*💸 Withdrawal Request Created*\n\n` +
            `Amount: ${amount.toLocaleString()} ${agent.currency}\n` +
            `Lightning: ${(msatAmount / 1000).toLocaleString()} sats\n` +
            `Rate: ${rate} msat/${agent.currency}\n` +
            `Payment Hash: \`${invoice.paymentHash.slice(0, 16)}…\`\n\n` +
            `Swap ID: \`${swapEvent.id.slice(0, 16)}…\`\n` +
            `State: requested\n\n` +
            `The agent will settle the hold invoice to complete the withdrawal.`,
            { parse_mode: 'Markdown' },
          );

          ctx.session.flow = undefined;
          break;
        }

        case 'deposit_amount': {
          const amount = parseFloat(text);
          if (isNaN(amount) || amount <= 0) {
            await ctx.reply('Please enter a valid positive number. Example: 2000');
            return;
          }

          if (!agent) {
            await ctx.reply('You need to be a registered agent. Use /start → "Become an Agent".');
            ctx.session.flow = undefined;
            return;
          }

          const rate = this.getFxRate(agent.currency);
          const msatAmount = Math.round(amount * rate);

          // Create a regular Lightning invoice for the deposit
          const invoice = await this.lightning.createInvoice({
            amountMsat: msatAmount,
            description: `PesaLN Deposit — ${agent.kioskName} #${agent.agentNumber}`,
            expiry: 3600,
          });

          // Create PIP-02 Swap Request (deposit)
          const swapTemplate = compileSwapRequest({
            agentPubkey: agent.pubkey,
            direction: 'deposit',
            fiatAmount: Math.round(amount * 100),
            currency: agent.currency,
            msatAmount,
            rate,
            paymentHash: invoice.paymentHash,
            initialState: 'requested',
          });

          const nsec = this.db.getAgentNsec(agent.pubkey);
          if (!nsec) {
            await ctx.reply('❌ Agent key not found. Please re-onboard.');
            ctx.session.flow = undefined;
            return;
          }

          const secretKey = nip19.decode(nsec).data as Uint8Array;
          const swapEvent = finalizeEvent(
            swapTemplate as EventTemplate,
            secretKey,
          );

          await this.pool.publish(NOSTR_RELAYS, swapEvent);

          this.db.recordSwap({
            eventId: swapEvent.id,
            agentPubkey: agent.pubkey,
            direction: 'deposit',
            state: 'requested',
            fiatAmount: Math.round(amount * 100),
            currency: agent.currency,
            msatAmount,
            rate,
            paymentHash: invoice.paymentHash,
            createdAt: swapEvent.created_at,
          });

          await ctx.reply(
            `*💰 Deposit Request Created*\n\n` +
            `Amount: ${amount.toLocaleString()} ${agent.currency}\n` +
            `Lightning: ${(msatAmount / 1000).toLocaleString()} sats\n\n` +
            `Pay this Lightning invoice to complete your deposit:\n\n` +
            `\`${invoice.paymentRequest}\`\n\n` +
            `Swap ID: \`${swapEvent.id.slice(0, 16)}…\`\n` +
            `State: requested`,
            { parse_mode: 'Markdown' },
          );

          ctx.session.flow = undefined;
          break;
        }
      }
    });
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  private async showSwapHistory(ctx: PesaLNContext, agentPubkey: string) {
    const swaps = this.db.getSwapsForAgent(agentPubkey, 10);

    if (swaps.length === 0) {
      await ctx.reply('No swaps yet. Your swap history will appear here once customers start transacting.');
      return;
    }

    let message = '*📊 Recent Swaps*\n\n';
    for (const swap of swaps) {
      const emoji = swap.direction === 'withdraw' ? '💸' : '💰';
      const amount = (swap.fiatAmount / 100).toLocaleString();
      message +=
        `${emoji} ${swap.direction.toUpperCase()} — ${amount} ${swap.currency}\n` +
        `   State: ${swap.state} | ${(swap.msatAmount / 1000).toLocaleString()} sats\n` +
        `   ${new Date(swap.createdAt * 1000).toLocaleString()}\n\n`;
    }

    await ctx.reply(message, { parse_mode: 'Markdown' });
  }

  private getFxRate(currency: string): number {
    const rates: Record<string, number> = {
      KES: 180, UGX: 13, TZS: 7, RWF: 18, USD: 17_000,
    };
    return rates[currency] ?? 100;
  }

  // ─── Lifecycle ─────────────────────────────────────────────────────────────

  async start() {
    console.log('⚡ PesaLN Bot starting…');
    console.log(`   WebApp URL: ${WEBAPP_URL}`);
    console.log(`   Database: ${DB_PATH}`);
    console.log(`   Nostr relays: ${NOSTR_RELAYS.join(', ')}`);

    this.setupCallbacks();
    this.setupWebAppData();
    this.setupFlows();

    await this.bot.init();
    await this.bot.start({
      onStart: () => {
        console.log(`✅ PesaLN Bot is running as @${this.bot.botInfo.username}`);
      },
    });
  }

  stop() {
    this.bot.stop();
    this.db.close();
    this.pool.close(NOSTR_RELAYS);
  }
}
