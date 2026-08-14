import crypto from 'crypto';
import {
  PaymentGateway,
  InitializePaymentInput,
  InitializePaymentOutput,
  RefundInput,
  RefundOutput,
  WebhookEventPayload,
  SettlementReportItem,
} from './types';

export class FlutterwaveGateway implements PaymentGateway {
  readonly name = 'flutterwave' as const;
  private secretKey: string;
  private secretHash: string;
  private baseUrl = 'https://api.flutterwave.com/v3';

  constructor(secretKey?: string, secretHash?: string) {
    this.secretKey = secretKey || process.env.FLUTTERWAVE_SECRET_KEY || 'FLWSECK_TEST-placeholder';
    this.secretHash = secretHash || process.env.FLUTTERWAVE_SECRET_HASH || 'flw_secret_hash_test';
  }

  verifyWebhookSignature(rawBody: string | Buffer, signatureHeader: string): boolean {
    if (!signatureHeader) return false;
    // Flutterwave passes verif-hash header which matches secret hash set in dashboard
    return crypto.timingSafeEqual(Buffer.from(signatureHeader), Buffer.from(this.secretHash));
  }

  async initializePayment(input: InitializePaymentInput): Promise<InitializePaymentOutput> {
    if (this.secretKey.startsWith('FLWSECK_TEST-placeholder')) {
      return {
        authorizationUrl: `https://checkout.flutterwave.com/v3/hosted/pay/mock-${input.reference}`,
        reference: input.reference,
      };
    }

    const amountNaira = input.amountKobo / 100;

    const response = await fetch(`${this.baseUrl}/payments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tx_ref: input.reference,
        amount: amountNaira,
        currency: 'NGN',
        redirect_url: input.callbackUrl,
        customer: {
          email: input.email,
        },
        meta: input.metadata,
      }),
    });

    const data = await response.json();
    if (!response.ok || data.status !== 'success') {
      throw new Error(`Flutterwave initialization failed: ${data.message || response.statusText}`);
    }

    return {
      authorizationUrl: data.data.link,
      reference: input.reference,
    };
  }

  parseWebhookPayload(body: any): WebhookEventPayload {
    const data = body.data || {};
    const eventType = body.event || body['event.type'] || 'unknown';
    const gatewayEventId = data.id ? String(data.id) : `flw_evt_${Date.now()}_${Math.random()}`;
    const gatewayReference = data.tx_ref || data.flw_ref || '';

    // Convert Naira to Kobo if amount is in major units
    const amountKobo = data.amount ? Math.round(Number(data.amount) * 100) : 0;
    const status = data.status === 'successful' || eventType === 'charge.completed' ? 'succeeded' : 'failed';

    return {
      gateway: 'flutterwave',
      eventType,
      gatewayEventId,
      gatewayReference,
      amountKobo,
      status,
      rawPayload: body,
    };
  }

  async refundPayment(input: RefundInput): Promise<RefundOutput> {
    if (this.secretKey.startsWith('FLWSECK_TEST-placeholder')) {
      return {
        refundReference: `ref_flw_${input.transactionReference}`,
        status: 'processed',
        amountKobo: input.amountKobo || 0,
      };
    }

    const amountNaira = input.amountKobo ? input.amountKobo / 100 : undefined;

    const response = await fetch(`${this.baseUrl}/transactions/${input.transactionReference}/refund`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountNaira,
        comments: input.reason,
      }),
    });

    const data = await response.json();
    if (!response.ok || data.status !== 'success') {
      throw new Error(`Flutterwave refund failed: ${data.message || response.statusText}`);
    }

    return {
      refundReference: String(data.data.id || data.data.flw_ref),
      status: data.data.status === 'completed' ? 'processed' : 'pending',
      amountKobo: Math.round(Number(data.data.amount || 0) * 100),
    };
  }

  async verifyTransaction(reference: string): Promise<{ status: 'succeeded' | 'failed' | 'pending'; amountKobo: number }> {
    if (this.secretKey.startsWith('FLWSECK_TEST-placeholder')) {
      return { status: 'succeeded', amountKobo: 10000 };
    }

    const response = await fetch(`${this.baseUrl}/transactions/verify_by_reference?tx_ref=${reference}`, {
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
      },
    });

    const data = await response.json();
    if (!response.ok || data.status !== 'success') {
      return { status: 'pending', amountKobo: 0 };
    }

    const txStatus = data.data.status === 'successful' ? 'succeeded' : data.data.status === 'failed' ? 'failed' : 'pending';
    return {
      status: txStatus,
      amountKobo: Math.round(Number(data.data.amount || 0) * 100),
    };
  }

  async fetchSettlementReport(date: string): Promise<SettlementReportItem[]> {
    if (this.secretKey.startsWith('FLWSECK_TEST-placeholder')) {
      return [
        {
          gatewayReference: 'flw_sample_ref_1',
          amountKobo: 10000,
          feeKobo: 140,
          settlementDate: date,
        },
      ];
    }

    const response = await fetch(`${this.baseUrl}/settlements?from=${date}&to=${date}`, {
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
      },
    });

    const data = await response.json();
    if (!response.ok || data.status !== 'success') {
      return [];
    }

    return (data.data || []).map((item: any) => ({
      gatewayReference: item.id || item.flw_ref,
      amountKobo: Math.round(Number(item.gross_amount || 0) * 100),
      feeKobo: Math.round(Number(item.app_fee || 0) * 100),
      settlementDate: date,
    }));
  }
}
