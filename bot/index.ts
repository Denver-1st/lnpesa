/**
 * PesaLN Telegram Bot — Entry Point
 *
 * This is the Node.js Telegram Bot service. It acts as the UX wrapper for
 * the PesaLN decentralized mobile money gateway. It runs as a separate
 * service alongside the React Web App.
 *
 * Architecture:
 *   - Telegram Bot API (via grammy) for conversational UX
 *   - Nostr (via nostr-tools) for protocol event publishing
 *   - SQLite (via better-sqlite3) for the operational agent database
 *   - LND / LNbits connector for Lightning hold invoices (escrow)
 *
 * DEPLOYMENT: This service requires a Node.js runtime (Railway, Fly.io, etc.).
 * It cannot run as a static site. See ARCHITECTURE.md for deployment details.
 *
 * Setup:
 *   1. npm install
 *   2. Set environment variables (see .env.example)
 *   3. npm start
 */

import { PesaLNBot } from './bot.js';

const bot = new PesaLNBot();

bot.start().catch((err) => {
  console.error('Fatal error starting PesaLN bot:', err);
  process.exit(1);
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\nShutting down PesaLN bot…');
  bot.stop();
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\nReceived SIGTERM, shutting down…');
  bot.stop();
  process.exit(0);
});
