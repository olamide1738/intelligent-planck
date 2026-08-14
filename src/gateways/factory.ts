import { PaymentGateway, InitializePaymentInput, InitializePaymentOutput } from './types';
import { PaystackGateway } from './paystack';
import { FlutterwaveGateway } from './flutterwave';

export class GatewayFactory {
  private static paystack = new PaystackGateway();
  private static flutterwave = new FlutterwaveGateway();

  static getGateway(name: 'paystack' | 'flutterwave'): PaymentGateway {
    if (name === 'flutterwave') {
      return this.flutterwave;
    }
    return this.paystack;
  }

  static async initializePaymentWithFallback(
    primaryGatewayName: 'paystack' | 'flutterwave',
    input: InitializePaymentInput
  ): Promise<{ result: InitializePaymentOutput; usedGateway: 'paystack' | 'flutterwave' }> {
    const primary = this.getGateway(primaryGatewayName);
    const secondaryName = primaryGatewayName === 'paystack' ? 'flutterwave' : 'paystack';
    const secondary = this.getGateway(secondaryName);

    try {
      const result = await primary.initializePayment(input);
      return { result, usedGateway: primaryGatewayName };
    } catch (err: any) {
      console.warn(
        `Primary gateway ${primaryGatewayName} failed: ${err.message}. Attempting fallback to ${secondaryName}.`
      );
      const result = await secondary.initializePayment(input);
      return { result, usedGateway: secondaryName };
    }
  }
}
