/**
 * PesaLN Telegram Bot — Core Bot Logic
 *
 * Role separation:
 *   - USERS can only initiate WITHDRAWALS (pay Lightning → receive cash)
 *   - AGENTS initiate DEPOSITS (collect cash → pay Lightning to customer)
 *
 * Settlement via Lightning Address (LNURL-pay):
 *   - Withdrawal: bot fetches invoice from AGENT's LN address → user pays
 *   - Deposit: bot fetches invoice from CUSTOMER's LN address → agent pays
 *
 * No LND node required. Works with any custodial Lightning wallet.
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

if (!BOT_TOKEN) {
  throw new Error('BOT_TOKEN environment variable is required. Get one from @BotFather.');
}

// ─────────────────────────────────────────────────────────────────────────────
// Session shape for conversational flows
// ─────────────────────────────────────────────────────────────────────────────

interface PesaLNSession extends SessionData {
  /** Current flow state */
  flow?: 'withdraw_amount' | 'deposit_amount' | 'deposit_ln_address';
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
    this.lightning = new LightningConnector();

    this.setupMiddleware();
    this.setupCommands();
    this.setupCallbacks();
    this.setupWebAppData();
    this.setupFlows();
  }

  // ─── Middleware ──────────────────────────────────────────────────────────

  private setupMiddleware() {
    this.bot.use(
      session({
        initial: (): PesaLNSession => ({}),
      }),
    );
  }

  // ─── Commands ─────────────────────────────────────────────────────────────

  private setupCommands() {
    // /start — context-aware main menu
    this.bot.command('start', async (ctx) => {
      const tgUserId = ctx.from?.id;
      if (!tgUserId) return;

      const agent = this.db.getAgentByTelegramId(tgUserId);
      const isAgent = !!agent;

      if (isAgent) {
        // Agent menu: agents can initiate deposits (collect cash, send Lightning)
        const keyboard = new InlineKeyboard()
          .text('💰 New Deposit', 'flow_deposit')
          .row()
          .text('📊 My Swaps', 'action_my_swaps')
          .text('🏪 Agent Profile', 'action_profile')
          .row()
          .text('❓ Help', 'action_help');

        await ctx.reply(
          `*Welcome back, Agent!* ⚡\n\n` +
          `🏪 ${agent.kioskName} (#${agent.agentNumber})\n` +
          `💱 ${agent.currency} | 💸 Float: ${agent.floatMsat.toLocaleString()} msat\n` +
          `⚡ Settlement: \`${agent.lightningAddress}\`\n\n` +
          `Choose an action:`,
          { parse_mode: 'Markdown', reply_markup: keyboard },
        );
      } else {
        // Customer menu: customers can only withdraw
        const keyboard = new InlineKeyboard()
          .text('💸 Withdraw Cash', 'flow_withdraw')
          .row()
          .text('🏪 Become an Agent', 'flow_become_agent')
          .row()
          .text('❓ Help', 'action_help');

        await ctx.reply(
          `*Welcome to PesaLN* ⚡\n\n` +
          `Decentralized mobile money on Lightning.\n` +
          `Powered by the Pontmore Protocol.\n\n` +
          `💸 Withdraw cash from a nearby agent\n` +
          `🏪 Become an agent yourself\n\n` +
          `Choose an action:`,
          { parse_mode: 'Markdown', reply_markup: keyboard },
        );
      }
    });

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

    this.bot.command('agent', async (ctx) => {
      const tgUserId = ctx.from?.id;
      if (!tgUserId) return;

      const agent = this.db.getAgentByTelegramId(tgUserId);
      if (!agent) {
        await ctx.reply('You are not registered as an agent. Use /start → "Become an Agent".');
        return;
      }

      await ctx.reply(
        `*Your Agent Profile*\n\n` +
        `🏪 Kiosk: ${agent.kioskName}\n` +
        `🔢 Agent #: ${agent.agentNumber}\n` +
        `💱 Currency: ${agent.currency}\n` +
        `💸 Float: ${agent.floatMsat.toLocaleString()} msat\n` +
        `⚡ LN Address: \`${agent.lightningAddress}\`\n` +
        `🔑 Pubkey: \`${agent.pubkey.slice(0, 16)}...\``,
        { parse_mode: 'Markdown' },
      );
    });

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
    // ─── WITHDRAW (customer-initiated) ──────────────────────────────────────
    this.bot.callbackQuery('flow_withdraw', async (ctx) => {
      ctx.session.flow = 'withdraw_amount';
      await ctx.editMessageText(
        '*💸 Withdraw Cash*\n\n' +
        'You pay Lightning, receive local cash from an agent.\n\n' +
        'Enter the amount you want to withdraw (in your local currency):\n\n' +
        '_Example: 5000_',
        { parse_mode: 'Markdown' },
      );
      await ctx.answerCallbackQuery();
    });

    // ─── DEPOSIT (agent-initiated) ───────────────────────────────────────────
    this.bot.callbackQuery('flow_deposit', async (ctx) => {
      const tgUserId = ctx.from?.id;
      if (!tgUserId) return;

      const agent = this.db.getAgentByTelegramId(tgUserId);
      if (!agent) {
        await ctx.reply('Only registered agents can initiate deposits. Use /start → "Become an Agent".');
        await ctx.answerCallbackQuery();
        return;
      }

      ctx.session.flow = 'deposit_amount';
      await ctx.editMessageText(
        '*💰 New Deposit*\n\n' +
        `Customer gives you cash, you send them Lightning.\n` +
        `Lightning settles from your wallet to the customer's Lightning Address.\n\n` +
        'Enter the cash amount the customer is depositing:\n\n' +
        '_Example: 2000_',
        { parse_mode: 'Markdown' },
      );
      await ctx.answerCallbackQuery();
    });

    // ─── BECOME AN AGENT ─────────────────────────────────────────────────────
    this.bot.callbackQuery('flow_become_agent', async (ctx) => {
      const keyboard = new InlineKeyboard().webApp('🏪 Open Onboarding', WEBAPP_URL);
      await ctx.editMessageText(
        '*🏪 Become a PesaLN Agent*\n\n' +
        'Quick onboarding:\n' +
        '1. Set kiosk name, currency & Lightning Address\n' +
        '2. Declare your float deposit\n' +
        '3. A Nostr keypair is generated for your identity\n' +
        '4. PIP-01 (escrow) + PIP-00 (agent) published to Nostr\n' +
        '5. Identity sent back here for registration\n\n' +
        '⚡ You only need a Lightning Address from any wallet — no node required.\n\n' +
        'Tap below to start:',
        { parse_mode: 'Markdown', reply_markup: keyboard },
      );
      await ctx.answerCallbackQuery();
    });

    // ─── MY SWAPS ────────────────────────────────────────────────────────────
    this.bot.callbackQuery('action_my_swaps', async (ctx) => {
      const tgUserId = ctx.from?.id;
      if (!tgUserId) return;

      const agent = this.db.getAgentByTelegramId(tgUserId);
      if (!agent) {
        await ctx.editMessageText('You are not registered as an agent.\n\nUse /start → "Become an Agent".');
        await ctx.answerCallbackQuery();
        return;
      }

      await this.showSwapHistory(ctx, agent.pubkey);
      await ctx.answerCallbackQuery();
    });

    // ─── AGENT PROFILE ───────────────────────────────────────────────────────
    this.bot.callbackQuery('action_profile', async (ctx) => {
      const tgUserId = ctx.from?.id;
      if (!tgUserId) return;

      const agent = this.db.getAgentByTelegramId(tgUserId);
      if (!agent) {
        await ctx.editMessageText('You are not registered as an agent.');
        await ctx.answerCallbackQuery();
        return;
      }

      await ctx.editMessageText(
        `*Agent Profile*\n\n` +
        `🏪 Kiosk: ${agent.kioskName}\n` +
        `🔢 Agent #: ${agent.agentNumber}\n` +
        `💱 Currency: ${agent.currency}\n` +
        `💸 Float: ${agent.floatMsat.toLocaleString()} msat\n` +
        `⚡ LN Address: \`${agent.lightningAddress}\`\n` +
        `🔑 Pubkey: \`${agent.pubkey.slice(0, 16)}...\`\n\n` +
        `Use /start to return to the menu.`,
        { parse_mode: 'Markdown' },
      );
      await ctx.answerCallbackQuery();
    });

    // ─── HELP ────────────────────────────────────────────────────────────────
    this.bot.callbackQuery('action_help', async (ctx) => {
      await ctx.editMessageText(
        '*PesaLN Help*\n\n' +
        '💸 *Withdraw* — Pay Lightning, get cash from an agent\n' +
        '💰 *Deposit* (agents) — Collect cash, send Lightning to customer\n' +
        '🏪 *Become an Agent* — Register as a cash-in/cash-out point\n\n' +
        'Settlement is via Lightning Addresses (LNURL-pay). No node required.\n' +
        'All swaps recorded on Nostr via the Pontmore Protocol.\n\n' +
        'Use /start to return to the menu.',
        { parse_mode: 'Markdown' },
      );
      await ctx.answerCallbackQuery();
    });
  }

  // ─── WebApp Data Interception ──────────────────────────────────────────────

  private setupWebAppData() {
    this.bot.on('message:web_app_data', async (ctx) => {
      const data = ctx.message.web_app_data.data;
      const tgUserId = ctx.from?.id;
      if (!tgUserId || !data) return;

      try {
        const identity: AgentIdentity = JSON.parse(data);

        this.db.registerAgent({
          telegramId: tgUserId,
          agentNumber: identity.agentNumber,
          pubkey: identity.pubkey,
          nsec: identity.nsec,
          npub: identity.npub,
          kioskName: identity.kioskName,
          currency: identity.currency,
          floatMsat: identity.floatMsat,
          lightningAddress: identity.lightningAddress,
          escrowNaddr: identity.escrowNaddr,
          agentNaddr: identity.agentNaddr,
          onboardedAt: identity.onboardedAt,
        });

        await ctx.reply(
          `✅ *Agent Registered!*\n\n` +
          `🏪 Kiosk: ${identity.kioskName}\n` +
          `🔢 Agent #: ${identity.agentNumber}\n` +
          `💱 Currency: ${identity.currency}\n` +
          `💸 Float: ${identity.floatMsat.toLocaleString()} msat\n` +
          `⚡ LN Address: \`${identity.lightningAddress}\`\n\n` +
          `You can now initiate deposits.\n` +
          `Customers can withdraw cash from you.\n\n` +
          `Use /start to see the agent menu.`,
          { parse_mode: 'Markdown' },
        );
      } catch (err) {
        console.error('Failed to process WebApp data:', err);
        await ctx.reply('❌ Failed to register agent. Please try again.');
      }
    });
  }

  // ─── Conversational Flows ──────────────────────────────────────────────────

  private setupFlows() {
    this.bot.on('message:text', async (ctx) => {
      const flow = ctx.session.flow;
      if (!flow) return;

      const text = ctx.message.text.trim();
      const tgUserId = ctx.from?.id;
      if (!tgUserId) return;

      const agent = this.db.getAgentByTelegramId(tgUserId);

      switch (flow) {
        // ═══ WITHDRAWAL FLOW (customer-initiated) ═══════════════════════════
        // User enters amount → bot resolves invoice from agent's LN address
        // → shows invoice to user → user pays → agent delivers cash
        case 'withdraw_amount': {
          const amount = parseFloat(text);
          if (isNaN(amount) || amount <= 0) {
            await ctx.reply('Please enter a valid positive number. Example: 5000');
            return;
          }

          if (!agent) {
            await ctx.reply(
              'To process withdrawals, you need to be a registered agent.\n\n' +
              'Use /start → "Become an Agent" to onboard.',
            );
            ctx.session.flow = undefined;
            return;
          }

          const rate = this.getFxRate(agent.currency);
          const msatAmount = Math.round(amount * rate);

          // Fetch invoice from the AGENT's Lightning Address
          // The user will pay this invoice → sats settle in agent's wallet
          let invoice;
          try {
            invoice = await this.lightning.requestInvoice(agent.lightningAddress, {
              amountMsat: msatAmount,
              description: `PesaLN Withdrawal — ${agent.kioskName} #${agent.agentNumber}`,
            });
          } catch (err) {
            console.error('LNURL invoice fetch failed:', err);
            await ctx.reply(
              `❌ Could not generate invoice from your Lightning Address (${agent.lightningAddress}).\n` +
              `Please verify your Lightning Address is correct and your wallet supports LNURL-pay.`,
            );
            ctx.session.flow = undefined;
            return;
          }

          // Create PIP-02 Swap Request (withdrawal)
          const swapTemplate = compileSwapRequest({
            agentPubkey: agent.pubkey,
            direction: 'withdraw',
            fiatAmount: Math.round(amount * 100),
            currency: agent.currency as any,
            msatAmount,
            rate,
            lnAddress: agent.lightningAddress,
            paymentHash: invoice.paymentHash,
            initialState: 'payment_pending',
          });

          const nsec = this.db.getAgentNsec(agent.pubkey);
          if (!nsec) {
            await ctx.reply('❌ Agent key not found. Please re-onboard.');
            ctx.session.flow = undefined;
            return;
          }

          const secretKey = nip19.decode(nsec).data as Uint8Array;
          const swapEvent = finalizeEvent(swapTemplate as EventTemplate, secretKey);
          await this.pool.publish(NOSTR_RELAYS, swapEvent);

          this.db.recordSwap({
            eventId: swapEvent.id,
            agentPubkey: agent.pubkey,
            direction: 'withdraw',
            state: 'payment_pending',
            fiatAmount: Math.round(amount * 100),
            currency: agent.currency,
            msatAmount,
            rate,
            lnAddress: agent.lightningAddress,
            paymentHash: invoice.paymentHash,
            createdAt: swapEvent.created_at,
          });

          await ctx.reply(
            `*💸 Withdrawal Request Created*\n\n` +
            `Amount: ${amount.toLocaleString()} ${agent.currency}\n` +
            `Lightning: ${(msatAmount / 1000).toLocaleString()} sats\n` +
            `Rate: ${rate} msat/${agent.currency}\n\n` +
            `Pay this Lightning invoice to complete the withdrawal:\n\n` +
            `\`${invoice.paymentRequest}\`\n\n` +
            `Swap ID: \`${swapEvent.id.slice(0, 16)}...\`\n` +
            `State: payment_pending\n\n` +
            `Once payment is confirmed, the agent delivers cash.`,
            { parse_mode: 'Markdown' },
          );

          ctx.session.flow = undefined;
          break;
        }

        // ═══ DEPOSIT FLOW (agent-initiated) — Step 1: Amount ═══════════════
        // Agent enters the cash amount → bot asks for customer's LN address
        case 'deposit_amount': {
          const amount = parseFloat(text);
          if (isNaN(amount) || amount <= 0) {
            await ctx.reply('Please enter a valid positive number. Example: 2000');
            return;
          }

          if (!agent) {
            await ctx.reply('Only agents can initiate deposits.');
            ctx.session.flow = undefined;
            return;
          }

          ctx.session.stashedAmount = amount;
          ctx.session.flow = 'deposit_ln_address';

          await ctx.reply(
            `*💰 Deposit — ${amount.toLocaleString()} ${agent.currency}*\n\n` +
            `Enter the customer's Lightning Address where they'll receive sats:\n\n` +
            `_Example: customer@walletofsatoshi.com_`,
            { parse_mode: 'Markdown' },
          );
          break;
        }

        // ═══ DEPOSIT FLOW — Step 2: Customer's LN Address ════════════════════
        // Bot fetches invoice from customer's LN address → shows to agent
        // Agent pays → customer receives sats
        case 'deposit_ln_address': {
          const amount = ctx.session.stashedAmount;
          if (!amount || !agent) {
            await ctx.reply('Session expired. Please start over with /start.');
            ctx.session.flow = undefined;
            return;
          }

          const customerLnAddress = text.trim();

          // Validate the Lightning Address format
          if (!customerLnAddress.includes('@') || !customerLnAddress.includes('.')) {
            await ctx.reply(
              'Invalid Lightning Address format. It should look like: name@domain.com\n\n' +
              'Please try again:',
            );
            return;
          }

          const rate = this.getFxRate(agent.currency);
          const msatAmount = Math.round(amount * rate);

          // Fetch invoice from the CUSTOMER's Lightning Address
          // The agent will pay this → sats settle in customer's wallet
          let invoice;
          try {
            await ctx.reply('⏳ Resolving Lightning Address...');
            invoice = await this.lightning.requestInvoice(customerLnAddress, {
              amountMsat: msatAmount,
              description: `PesaLN Deposit — ${agent.kioskName} #${agent.agentNumber}`,
            });
          } catch (err) {
            console.error('LNURL invoice fetch failed:', err);
            await ctx.reply(
              `❌ Could not resolve "${customerLnAddress}".\n` +
              `Please verify the address is correct and the wallet supports LNURL-pay.\n\n` +
              `Use /start to try again.`,
            );
            ctx.session.flow = undefined;
            return;
          }

          // Create PIP-02 Swap Request (deposit)
          const swapTemplate = compileSwapRequest({
            agentPubkey: agent.pubkey,
            direction: 'deposit',
            fiatAmount: Math.round(amount * 100),
            currency: agent.currency as any,
            msatAmount,
            rate,
            lnAddress: customerLnAddress,
            paymentHash: invoice.paymentHash,
            initialState: 'payment_pending',
          });

          const nsec = this.db.getAgentNsec(agent.pubkey);
          if (!nsec) {
            await ctx.reply('❌ Agent key not found. Please re-onboard.');
            ctx.session.flow = undefined;
            return;
          }

          const secretKey = nip19.decode(nsec).data as Uint8Array;
          const swapEvent = finalizeEvent(swapTemplate as EventTemplate, secretKey);
          await this.pool.publish(NOSTR_RELAYS, swapEvent);

          this.db.recordSwap({
            eventId: swapEvent.id,
            agentPubkey: agent.pubkey,
            direction: 'deposit',
            state: 'payment_pending',
            fiatAmount: Math.round(amount * 100),
            currency: agent.currency,
            msatAmount,
            rate,
            lnAddress: customerLnAddress,
            paymentHash: invoice.paymentHash,
            createdAt: swapEvent.created_at,
          });

          await ctx.reply(
            `*💰 Deposit Invoice Ready*\n\n` +
            `Cash: ${amount.toLocaleString()} ${agent.currency}\n` +
            `Lightning: ${(msatAmount / 1000).toLocaleString()} sats\n` +
            `Customer: \`${customerLnAddress}\`\n\n` +
            `Pay this invoice from your wallet:\n\n` +
            `\`${invoice.paymentRequest}\`\n\n` +
            `Swap ID: \`${swapEvent.id.slice(0, 16)}...\`\n` +
            `State: payment_pending`,
            { parse_mode: 'Markdown' },
          );

          // Clean up session
          ctx.session.flow = undefined;
          ctx.session.stashedAmount = undefined;
          break;
        }
      }
    });
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  private async showSwapHistory(ctx: PesaLNContext, agentPubkey: string) {
    const swaps = this.db.getSwapsForAgent(agentPubkey, 10);

    if (swaps.length === 0) {
      await ctx.reply('No swaps yet. Your swap history will appear here once transactions start.');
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
    console.log(`   Lightning: LNURL-pay (Lightning Address) — no node required`);

    await this.bot.init();
    await this.bot.start({
      onStart: () => {
        console.log(`✅ PesaLN Bot running as @${this.bot.botInfo.username}`);
      },
    });
  }

  stop() {
    this.bot.stop();
    this.db.close();
    this.pool.close(NOSTR_RELAYS);
  }
}
