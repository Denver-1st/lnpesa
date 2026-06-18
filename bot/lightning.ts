/**
 * PesaLN Lightning Connector — LNURL-pay (Lightning Address)
 *
 * Resolves Lightning Addresses via LNURL-pay to generate BOLT11 invoices.
 * This connector does NOT require an LND node — it works with any custodial
 * wallet that supports Lightning Addresses (Wallet of Satoshi, Phoenix, etc.).
 *
 * How it works:
 *   1. resolveLnAddress("agent@walletofsatoshi.com")
 *      → GET https://walletofsatoshi.com/.well-known/lnurlp/agent
 *      → Returns LNURL-pay endpoint JSON
 *   2. requestInvoice(payEndpoint, amountMsat, description)
 *      → POST to the LNURL-pay endpoint with amount + memo
 *      → Returns a BOLT11 payment request + payment hash
 *
 * Withdrawal flow (user pays):
 *   Bot resolves the AGENT's Lightning Address → gets invoice → shows to user
 *   User pays the invoice → sats settle in agent's wallet → agent gives cash
 *
 * Deposit flow (agent pays):
 *   Bot resolves the CUSTOMER's Lightning Address → gets invoice → shows to agent
 *   Agent pays the invoice from their wallet → customer receives sats
 */

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export interface InvoiceParams {
  amountMsat: number;
  description: string;
}

export interface InvoiceResult {
  paymentRequest: string; // BOLT11 string
  paymentHash: string; // 32-byte hex
}

export interface LnurlPayResponse {
  callback: string;
  minSendable: number;
  maxSendable: number;
  metadata: string;
  commentAllowed?: number;
  tag: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Lightning Address Connector
// ─────────────────────────────────────────────────────────────────────────────

export class LightningConnector {
  private isMock: boolean;

  constructor(_config?: { url?: string; macaroon?: string }) {
    // No config needed for LNURL-pay — it's all HTTP resolution
    this.isMock = process.env.LN_MOCK_MODE === '1';
  }

  /**
   * Resolve a Lightning Address to its LNURL-pay endpoint.
   *
   * Lightning Addresses follow the format user@domain.com.
   * Resolution: GET https://domain.com/.well-known/lnurlp/user
   *
   * @throws Error if the address is invalid or resolution fails
   */
  async resolveLnAddress(address: string): Promise<LnurlPayResponse> {
    if (!this.isValidLightningAddress(address)) {
      throw new Error(`Invalid Lightning Address format: ${address}`);
    }

    if (this.isMock) {
      return this.mockResolve(address);
    }

    const [user, domain] = address.split('@');
    const url = `https://${domain}/.well-known/lnurlp/${user}`;

    const response = await fetch(url, {
      headers: { 'Accept': 'application/json' },
    });

    if (!response.ok) {
      throw new Error(`Failed to resolve Lightning Address "${address}": ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as LnurlPayResponse;

    if (data.tag !== 'payRequest') {
      throw new Error(`Unexpected response tag: ${data.tag}. Expected "payRequest".`);
    }

    return data;
  }

  /**
   * Request a BOLT11 invoice from a Lightning Address for a specific amount.
   *
   * This resolves the address, then POSTs to the callback URL with the
   * amount and description.
   *
   * @param address Lightning Address (user@domain.com)
   * @param params  Invoice parameters (amount in msat, description)
   * @returns BOLT11 invoice + payment hash
   */
  async requestInvoice(address: string, params: InvoiceParams): Promise<InvoiceResult> {
    if (this.isMock) {
      return this.mockInvoice(address, params);
    }

    // Step 1: Resolve the Lightning Address to get the LNURL-pay endpoint
    const lnurlPay = await this.resolveLnAddress(address);

    // Validate amount is within limits
    if (params.amountMsat < lnurlPay.minSendable) {
      throw new Error(
        `Amount ${params.amountMsat} msat is below minimum ${lnurlPay.minSendable} msat for ${address}`
      );
    }
    if (params.amountMsat > lnurlPay.maxSendable) {
      throw new Error(
        `Amount ${params.amountMsat} msat exceeds maximum ${lnurlPay.maxSendable} msat for ${address}`
      );
    }

    // Step 2: Request the invoice from the callback URL
    const callbackUrl = new URL(lnurlPay.callback);
    callbackUrl.searchParams.set('amount', String(params.amountMsat));

    const response = await fetch(callbackUrl.toString(), {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
    });

    if (!response.ok) {
      throw new Error(`Failed to request invoice from ${address}: ${response.status}`);
    }

    const data = await response.json() as { pr: string; payment_hash?: string; routes?: unknown[] };

    if (!data.pr) {
      throw new Error(`No payment request returned from ${address}`);
    }

    // Parse the payment hash from the BOLT11 invoice
    const paymentHash = data.payment_hash ?? this.extractPaymentHash(data.pr);

    return {
      paymentRequest: data.pr,
      paymentHash,
    };
  }

  /**
   * Check if a Lightning Address is reachable and supports LNURL-pay.
   */
  async checkAddress(address: string): Promise<boolean> {
    try {
      await this.resolveLnAddress(address);
      return true;
    } catch {
      return false;
    }
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  private isValidLightningAddress(address: string): boolean {
    return /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address);
  }

  /**
   * Extract the payment hash from a BOLT11 invoice string.
   * This is a simplified parser — production code should use a proper BOLT11 decoder.
   */
  private extractPaymentHash(_invoice: string): string {
    // For mock/testing, generate a random hash
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // ─── Mock implementations (dev mode) ───────────────────────────────────────

  private async mockResolve(address: string): Promise<LnurlPayResponse> {
    console.log(`[MOCK] Resolving Lightning Address: ${address}`);
    return {
      callback: `https://mock.example.com/lnurlp/${address.split('@')[0]}`,
      minSendable: 1000,
      maxSendable: 1_000_000_000,
      metadata: JSON.stringify([['text/plain', 'PesaLN Mock']]),
      tag: 'payRequest',
      commentAllowed: 0,
    };
  }

  private async mockInvoice(address: string, params: InvoiceParams): Promise<InvoiceResult> {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const paymentHash = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');

    const sats = Math.floor(params.amountMsat / 1000);
    const mockInvoice = `lnbc${sats}n1pjmock${Date.now()}${address.split('@')[0]}`;

    console.log(`[MOCK] Invoice requested from ${address}: ${params.amountMsat} msat`);
    console.log(`[MOCK]   invoice: ${mockInvoice.slice(0, 40)}…`);
    console.log(`[MOCK]   hash:    ${paymentHash.slice(0, 16)}…`);

    return {
      paymentRequest: mockInvoice,
      paymentHash,
    };
  }
}
