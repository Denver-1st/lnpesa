/**
 * PesaLN Lightning Connector
 *
 * Abstracts Lightning Network operations for escrow (hold invoices) and
 * regular payments. Supports LND via REST API.
 *
 * In production, this connects to an LND node. In development, it falls back
 * to mock responses so the bot can be tested without a Lightning node.
 *
 * Hold invoices (PIP-01 mechanism: lightning_hold_invoice):
 *   - createHoldInvoice() creates a hold invoice that locks funds without settling
 *   - settleHoldInvoice() settles the invoice after the agent fulfills the swap
 *   - cancelHoldInvoice() cancels the invoice if the swap fails
 *
 * This implements the escrow mechanism declared in PIP-01.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export interface CreateInvoiceParams {
  amountMsat: number;
  description: string;
  expiry: number; // seconds
}

export interface CreateInvoiceResult {
  paymentRequest: string; // BOLT11 string
  paymentHash: string; // 32-byte hex
}

export interface CreateHoldInvoiceParams extends CreateInvoiceParams {
  // Hold invoices use the same params but create a preimage-based escrow
}

export interface CreateHoldInvoiceResult extends CreateInvoiceResult {
  preimage: string; // 32-byte hex (the secret that settles the invoice)
}

export interface LightningConnectorConfig {
  url: string; // LND REST URL (e.g. https://localhost:8080)
  macaroon: string; // LND admin macaroon (hex-encoded)
}

// ─────────────────────────────────────────────────────────────────────────────
// Implementation
// ─────────────────────────────────────────────────────────────────────────────

export class LightningConnector {
  private config: LightningConnectorConfig;
  private isMock: boolean;

  constructor(config: LightningConnectorConfig) {
    this.config = config;
    this.isMock = !config.url || !config.macaroon;

    if (this.isMock) {
      console.warn('⚠️  Lightning connector running in MOCK mode. Set LND_URL and LND_MACAROON for production.');
    }
  }

  /**
   * Create a regular Lightning invoice (for deposits).
   */
  async createInvoice(params: CreateInvoiceParams): Promise<CreateInvoiceResult> {
    if (this.isMock) {
      return this.mockInvoice(params);
    }
    return this.lndAddInvoice(params);
  }

  /**
   * Create a hold invoice (for withdrawals — escrow mechanism).
   * The hold invoice locks the payer's funds without settling.
   * The agent settles it only after delivering cash to the customer.
   */
  async createHoldInvoice(params: CreateHoldInvoiceParams): Promise<CreateHoldInvoiceResult> {
    if (this.isMock) {
      return this.mockHoldInvoice(params);
    }
    return this.lndAddHoldInvoice(params);
  }

  /**
   * Settle a hold invoice (after the agent has delivered cash).
   */
  async settleHoldInvoice(preimage: string): Promise<void> {
    if (this.isMock) {
      console.log(`[MOCK] Settling hold invoice with preimage: ${preimage.slice(0, 16)}…`);
      return;
    }
    await this.lndSettleInvoice(preimage);
  }

  /**
   * Cancel a hold invoice (if the swap fails or times out).
   */
  async cancelHoldInvoice(paymentHash: string): Promise<void> {
    if (this.isMock) {
      console.log(`[MOCK] Cancelling hold invoice with hash: ${paymentHash.slice(0, 16)}…`);
      return;
    }
    await this.lndCancelInvoice(paymentHash);
  }

  // ─── LND REST API ──────────────────────────────────────────────────────────

  private async lndAddInvoice(params: CreateInvoiceParams): Promise<CreateInvoiceResult> {
    const response = await fetch(`${this.config.url}/v1/invoices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Grpc-Metadata-macaroon': this.config.macaroon,
      },
      body: JSON.stringify({
        value_msat: params.amountMsat,
        memo: params.description,
        expiry: params.expiry,
      }),
    });

    if (!response.ok) throw new Error(`LND add invoice failed: ${response.statusText}`);

    const data = await response.json() as { payment_request: string; r_hash: string };
    return {
      paymentRequest: data.payment_request,
      paymentHash: Buffer.from(data.r_hash, 'base64').toString('hex'),
    };
  }

  private async lndAddHoldInvoice(params: CreateHoldInvoiceParams): Promise<CreateHoldInvoiceResult> {
    // Generate a random 32-byte preimage
    const preimage = crypto.getRandomValues(new Uint8Array(32));
    const preimageHex = Buffer.from(preimage).toString('hex');

    // Hash the preimage
    const hashBuffer = await crypto.subtle.digest('SHA-256', preimage);
    const paymentHash = Buffer.from(new Uint8Array(hashBuffer)).toString('hex');

    const response = await fetch(`${this.config.url}/v2/invoices/hodl`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Grpc-Metadata-macaroon': this.config.macaroon,
      },
      body: JSON.stringify({
        value_msat: params.amountMsat,
        memo: params.description,
        expiry: params.expiry,
        hash: Buffer.from(paymentHash, 'hex').toString('base64'),
      }),
    });

    if (!response.ok) throw new Error(`LND add hold invoice failed: ${response.statusText}`);

    const data = await response.json() as { payment_request: string };
    return {
      paymentRequest: data.payment_request,
      paymentHash,
      preimage: preimageHex,
    };
  }

  private async lndSettleInvoice(preimage: string): Promise<void> {
    const response = await fetch(`${this.config.url}/v2/invoices/settle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Grpc-Metadata-macaroon': this.config.macaroon,
      },
      body: JSON.stringify({
        preimage: Buffer.from(preimage, 'hex').toString('base64'),
      }),
    });

    if (!response.ok) throw new Error(`LND settle invoice failed: ${response.statusText}`);
  }

  private async lndCancelInvoice(paymentHash: string): Promise<void> {
    const response = await fetch(`${this.config.url}/v2/invoices/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Grpc-Metadata-macaroon': this.config.macaroon,
      },
      body: JSON.stringify({
        payment_hash: Buffer.from(paymentHash, 'hex').toString('base64'),
      }),
    });

    if (!response.ok) throw new Error(`LND cancel invoice failed: ${response.statusText}`);
  }

  // ─── Mock implementations (dev mode) ───────────────────────────────────────

  private async mockInvoice(params: CreateInvoiceParams): Promise<CreateInvoiceResult> {
    const randomHash = crypto.getRandomValues(new Uint8Array(32));
    const hashBuffer = await crypto.subtle.digest('SHA-256', randomHash);
    const paymentHash = Buffer.from(new Uint8Array(hashBuffer)).toString('hex');

    console.log(`[MOCK] Creating invoice: ${params.amountMsat} msat — "${params.description}"`);

    return {
      paymentRequest: `lnbc${Math.floor(params.amountMsat / 1000)}n1pjmockinvoice${Date.now()}`,
      paymentHash,
    };
  }

  private async mockHoldInvoice(params: CreateHoldInvoiceParams): Promise<CreateHoldInvoiceResult> {
    const preimage = crypto.getRandomValues(new Uint8Array(32));
    const preimageHex = Buffer.from(preimage).toString('hex');
    const hashBuffer = await crypto.subtle.digest('SHA-256', preimage);
    const paymentHash = Buffer.from(new Uint8Array(hashBuffer)).toString('hex');

    console.log(`[MOCK] Creating hold invoice: ${params.amountMsat} msat — "${params.description}"`);
    console.log(`[MOCK]   preimage: ${preimageHex.slice(0, 16)}…`);
    console.log(`[MOCK]   hash:     ${paymentHash.slice(0, 16)}…`);

    return {
      paymentRequest: `lnbc${Math.floor(params.amountMsat / 1000)}n1pjmockholdinvoice${Date.now()}`,
      paymentHash,
      preimage: preimageHex,
    };
  }
}
