/**
 * PesaLN Operational Database
 *
 * SQLite-based storage for agent registrations and swap records.
 * The nsec is encrypted at rest using AES-256-GCM with a key derived from
 * the ENCRYPTION_KEY environment variable.
 *
 * NOTE: This is the bot's operational database — NOT the Nostr event store.
 * Nostr events are the source of truth for the protocol. This DB is for
 * fast lookups, session management, and indexing the bot's known agents.
 */

import Database from 'better-sqlite3';
import { createCipheriv, createDecipheriv, scryptSync, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY ?? 'pesaln-default-dev-key-change-me';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export interface AgentRecord {
  telegramId: number;
  agentNumber: string;
  pubkey: string;
  nsec: string; // encrypted at rest
  npub: string;
  kioskName: string;
  currency: string;
  floatMsat: number;
  lightningAddress: string; // agent's LN address for settlement
  escrowNaddr: string;
  agentNaddr: string;
  onboardedAt: number;
  createdAt: number;
}

export interface SwapRecord {
  eventId: string;
  agentPubkey: string;
  direction: 'withdraw' | 'deposit';
  state: string;
  fiatAmount: number;
  currency: string;
  msatAmount: number;
  rate: number;
  lnAddress?: string;
  paymentHash?: string;
  previousEventId?: string;
  createdAt: number;
}

interface RegisterAgentInput {
  telegramId: number;
  agentNumber: string;
  pubkey: string;
  nsec: string;
  npub: string;
  kioskName: string;
  currency: string;
  floatMsat: number;
  lightningAddress: string;
  escrowNaddr: string;
  agentNaddr: string;
  onboardedAt: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Encryption helpers
// ─────────────────────────────────────────────────────────────────────────────

function deriveKey(): Buffer {
  return scryptSync(ENCRYPTION_KEY, 'pesaln-salt', 32);
}

function encrypt(plaintext: string): string {
  const key = deriveKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64');
}

function decrypt(ciphertext: string): string {
  const key = deriveKey();
  const data = Buffer.from(ciphertext, 'base64');
  const iv = data.subarray(0, 12);
  const authTag = data.subarray(12, 28);
  const encrypted = data.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

// ─────────────────────────────────────────────────────────────────────────────
// Database implementation
// ─────────────────────────────────────────────────────────────────────────────

export class AgentDB {
  private db: Database.Database;

  constructor(dbPath: string) {
    // Ensure the directory exists
    mkdirSync(dirname(dbPath), { recursive: true });

    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.migrate();
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS agents (
        telegram_id       INTEGER PRIMARY KEY,
        agent_number      TEXT NOT NULL UNIQUE,
        pubkey            TEXT NOT NULL UNIQUE,
        nsec_enc          TEXT NOT NULL,
        npub              TEXT NOT NULL,
        kiosk_name        TEXT NOT NULL,
        currency          TEXT NOT NULL,
        float_msat        INTEGER NOT NULL,
        lightning_address TEXT NOT NULL DEFAULT '',
        escrow_naddr      TEXT NOT NULL,
        agent_naddr       TEXT NOT NULL,
        onboarded_at      INTEGER NOT NULL,
        created_at        INTEGER NOT NULL DEFAULT (unixepoch())
      );

      CREATE INDEX IF NOT EXISTS idx_agents_pubkey ON agents(pubkey);

      CREATE TABLE IF NOT EXISTS swaps (
        event_id        TEXT PRIMARY KEY,
        agent_pubkey    TEXT NOT NULL,
        direction       TEXT NOT NULL,
        state           TEXT NOT NULL,
        fiat_amount     INTEGER NOT NULL,
        currency        TEXT NOT NULL,
        msat_amount     INTEGER NOT NULL,
        rate            REAL NOT NULL,
        ln_address      TEXT,
        payment_hash    TEXT,
        previous_event  TEXT,
        created_at      INTEGER NOT NULL,
        FOREIGN KEY (agent_pubkey) REFERENCES agents(pubkey)
      );

      CREATE INDEX IF NOT EXISTS idx_swaps_agent ON swaps(agent_pubkey);
      CREATE INDEX IF NOT EXISTS idx_swaps_state ON swaps(state);
    `);

    // Migration for existing databases: add lightning_address column if missing
    try {
      this.db.exec('ALTER TABLE agents ADD COLUMN lightning_address TEXT NOT NULL DEFAULT ""');
    } catch {
      // Column already exists
    }
    try {
      this.db.exec('ALTER TABLE swaps ADD COLUMN ln_address TEXT');
    } catch {
      // Column already exists
    }
  }

  /** Register a new agent (from WebApp onboarding data). */
  registerAgent(input: RegisterAgentInput): AgentRecord {
    const stmt = this.db.prepare(`
      INSERT INTO agents (telegram_id, agent_number, pubkey, nsec_enc, npub, kiosk_name, currency, float_msat, lightning_address, escrow_naddr, agent_naddr, onboarded_at)
      VALUES (@telegramId, @agentNumber, @pubkey, @nsecEnc, @npub, @kioskName, @currency, @floatMsat, @lightningAddress, @escrowNaddr, @agentNaddr, @onboardedAt)
      ON CONFLICT(telegram_id) DO UPDATE SET
        agent_number = @agentNumber,
        pubkey = @pubkey,
        nsec_enc = @nsecEnc,
        npub = @npub,
        kiosk_name = @kioskName,
        currency = @currency,
        float_msat = @floatMsat,
        lightning_address = @lightningAddress,
        escrow_naddr = @escrowNaddr,
        agent_naddr = @agentNaddr,
        onboarded_at = @onboardedAt
    `);

    stmt.run({
      telegramId: input.telegramId,
      agentNumber: input.agentNumber,
      pubkey: input.pubkey,
      nsecEnc: encrypt(input.nsec),
      npub: input.npub,
      kioskName: input.kioskName,
      currency: input.currency,
      floatMsat: input.floatMsat,
      lightningAddress: input.lightningAddress,
      escrowNaddr: input.escrowNaddr,
      agentNaddr: input.agentNaddr,
      onboardedAt: input.onboardedAt,
    });

    return this.getAgentByTelegramId(input.telegramId)!;
  }

  getAgentByTelegramId(telegramId: number): AgentRecord | null {
    const row = this.db.prepare('SELECT * FROM agents WHERE telegram_id = ?').get(telegramId) as any;
    return row ? this.rowToAgent(row) : null;
  }

  getAgentByPubkey(pubkey: string): AgentRecord | null {
    const row = this.db.prepare('SELECT * FROM agents WHERE pubkey = ?').get(pubkey) as any;
    return row ? this.rowToAgent(row) : null;
  }

  /** Decrypt and return the agent's nsec (for signing swap events). */
  getAgentNsec(pubkey: string): string | null {
    const row = this.db.prepare('SELECT nsec_enc FROM agents WHERE pubkey = ?').get(pubkey) as any;
    if (!row) return null;
    return decrypt(row.nsec_enc);
  }

  /** Record a swap event in the operational DB. */
  recordSwap(input: Omit<SwapRecord, 'previousEventId' | 'lnAddress'> & { previousEventId?: string; lnAddress?: string }): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO swaps (event_id, agent_pubkey, direction, state, fiat_amount, currency, msat_amount, rate, ln_address, payment_hash, previous_event, created_at)
      VALUES (@eventId, @agentPubkey, @direction, @state, @fiatAmount, @currency, @msatAmount, @rate, @lnAddress, @paymentHash, @previousEventId, @createdAt)
    `);

    stmt.run({
      eventId: input.eventId,
      agentPubkey: input.agentPubkey,
      direction: input.direction,
      state: input.state,
      fiatAmount: input.fiatAmount,
      currency: input.currency,
      msatAmount: input.msatAmount,
      rate: input.rate,
      lnAddress: input.lnAddress ?? null,
      paymentHash: input.paymentHash ?? null,
      previousEventId: input.previousEventId ?? null,
      createdAt: input.createdAt,
    });
  }

  /** Get recent swaps for an agent. */
  getSwapsForAgent(pubkey: string, limit = 20): SwapRecord[] {
    const rows = this.db.prepare(
      'SELECT * FROM swaps WHERE agent_pubkey = ? ORDER BY created_at DESC LIMIT ?'
    ).all(pubkey, limit) as any[];

    return rows.map((row) => ({
      eventId: row.event_id,
      agentPubkey: row.agent_pubkey,
      direction: row.direction,
      state: row.state,
      fiatAmount: row.fiat_amount,
      currency: row.currency,
      msatAmount: row.msat_amount,
      rate: row.rate,
      ...(row.ln_address && { lnAddress: row.ln_address }),
      ...(row.payment_hash && { paymentHash: row.payment_hash }),
      ...(row.previous_event && { previousEventId: row.previous_event }),
      createdAt: row.created_at,
    }));
  }

  private rowToAgent(row: any): AgentRecord {
    return {
      telegramId: row.telegram_id,
      agentNumber: row.agent_number,
      pubkey: row.pubkey,
      nsec: decrypt(row.nsec_enc),
      npub: row.npub,
      kioskName: row.kiosk_name,
      currency: row.currency,
      floatMsat: row.float_msat,
      lightningAddress: row.lightning_address ?? '',
      escrowNaddr: row.escrow_naddr,
      agentNaddr: row.agent_naddr,
      onboardedAt: row.onboarded_at,
      createdAt: row.created_at,
    };
  }

  close() {
    this.db.close();
  }
}
