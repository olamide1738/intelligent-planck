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

export class PaystackGateway implements PaymentGateway {
  readonly name = 'paystack' as const;
  private secretKey: string;
  private baseUrl = 'https://api.paystack.co';

  constructor(secretKey?: string) {
    this.secretKey = secretKey || process.env.PAYSTACK_SECRET_KEY || 'sk_test_placeholder';
  }

  verifyWebhookSignature(rawBody: string | Buffer, signatureHeader: string): boolean {
    if (!signatureHeader) return false;
    const hash = crypto
      .createHmac('sha512', this.secretKey)
      .update(rawBody)
      .digest('hex');
    return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(signatureHeader));
  }

  async initializePayment(input: InitializePaymentInput): Promise<InitializePaymentOutput> {
    if (this.secretKey.startsWith('sk_test_placeholder')) {
      // Mock response for dev/testing when test key placeholder is used
      return {
        authorizationUrl: `https://checkout.paystack.com/mock-${input.reference}`,
        accessCode: `mock_code_${input.reference}`,
        reference: input.reference,
      };
    }

    const response = await fetch(`${this.baseUrl}/transaction/initialize`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: input.email,
        amount: input.amountKobo, // Paystack expects minor currency units (kobo)
        reference: input.reference,
        callback_url: input.callbackUrl,
        metadata: input.metadata,
      }),
    });

    const data = await response.json();
    if (!response.ok || !data.status) {
      throw new Error(`Paystack initialization failed: ${data.message || response.statusText}`);
    }

    return {
      authorizationUrl: data.data.authorization_url,
      accessCode: data.data.access_code,
      reference: data.data.reference,
    };
  }

  parseWebhookPayload(body: any): WebhookEventPayload {
    const data = body.data || {};
    const eventType = body.event || 'unknown';
    const gatewayEventId = data.id ? String(data.id) : `paystack_evt_${Date.now()}_${Math.random()}`;
    const gatewayReference = data.reference || '';
    const amountKobo = Number(data.amount || 0);
    const status = data.status === 'success' || eventType === 'charge.success' ? 'succeeded' : 'failed';

    return {
      gateway: 'paystack',
      eventType,
      gatewayEventId,
      gatewayReference,
      amountKobo,
      status,
      rawPayload: body,
    };
  }

  async refundPayment(input: RefundInput): Promise<RefundOutput> {
    if (this.secretKey.startsWith('sk_test_placeholder')) {
      return {
        refundReference: `ref_paystack_${input.transactionReference}`,
        status: 'processed',
        amountKobo: input.amountKobo || 0,
      };
    }

    const response = await fetch(`${this.baseUrl}/refund`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        transaction: input.transactionReference,
        amount: input.amountKobo,
        merchant_note: input.reason,
      }),
    });

    const data = await response.json();
    if (!response.ok || !data.status) {
      throw new Error(`Paystack refund failed: ${data.message || response.statusText}`);
    }

    return {
      refundReference: String(data.data.id || data.data.reference),
      status: data.data.status === 'processed' ? 'processed' : 'pending',
      amountKobo: Number(data.data.amount || input.amountKobo || 0),
    };
  }

  async verifyTransaction(reference: string): Promise<{ status: 'succeeded' | 'failed' | 'pending'; amountKobo: number }> {
    if (this.secretKey.startsWith('sk_test_placeholder')) {
      return { status: 'succeeded', amountKobo: 10000 };
    }

    const response = await fetch(`${this.baseUrl}/transaction/verify/${reference}`, {
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
      },
    });

    const data = await response.json();
    if (!response.ok || !data.status) {
      return { status: 'pending', amountKobo: 0 };
    }

    const txStatus = data.data.status === 'success' ? 'succeeded' : data.data.status === 'failed' ? 'failed' : 'pending';
    return {
      status: txStatus,
      amountKobo: Number(data.data.amount || 0),
    };
  }

  async fetchSettlementReport(date: string): Promise<SettlementReportItem[]> {
    if (this.secretKey.startsWith('sk_test_placeholder')) {
      return [
        {
          gatewayReference: 'paystack_sample_ref_1',
          amountKobo: 10000,
          feeKobo: 150,
          settlementDate: date,
        },
      ];
    }

    const response = await fetch(`${this.baseUrl}/settlement?from=${date}&to=${date}`, {
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
      },
    });

    const data = await response.json();
    if (!response.ok || !data.status) {
      return [];
    }

    return (data.data || []).map((item: any) => ({
      gatewayReference: item.reference || String(item.id),
      amountKobo: Number(item.total_amount || 0),
      feeKobo: Number(item.total_fees || 0),
      settlementDate: date,
    }));
  }
}
