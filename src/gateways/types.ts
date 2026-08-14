export type InitializePaymentInput = {
  amountKobo: number;
  email: string;
  reference: string;
  callbackUrl?: string;
  metadata?: Record<string, any>;
};

export type InitializePaymentOutput = {
  authorizationUrl: string;
  accessCode?: string;
  reference: string;
};

export type RefundInput = {
  transactionReference: string;
  amountKobo?: number;
  reason?: string;
};

export type RefundOutput = {
  refundReference: string;
  status: 'pending' | 'processed' | 'failed';
  amountKobo: number;
};

export type WebhookEventPayload = {
  gateway: 'paystack' | 'flutterwave';
  eventType: string;
  gatewayEventId: string;
  gatewayReference: string;
  amountKobo: number;
  status: 'succeeded' | 'failed';
  rawPayload: any;
};

export type SettlementReportItem = {
  gatewayReference: string;
  amountKobo: number;
  feeKobo: number;
  settlementDate: string; // YYYY-MM-DD
};

export interface PaymentGateway {
  name: 'paystack' | 'flutterwave';
  initializePayment(input: InitializePaymentInput): Promise<InitializePaymentOutput>;
  verifyWebhookSignature(rawBody: string | Buffer, signatureHeader: string): boolean;
  parseWebhookPayload(body: any): WebhookEventPayload;
  refundPayment(input: RefundInput): Promise<RefundOutput>;
  fetchSettlementReport(date: string): Promise<SettlementReportItem[]>;
  verifyTransaction(reference: string): Promise<{ status: 'succeeded' | 'failed' | 'pending'; amountKobo: number }>;
}
