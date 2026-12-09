export interface RazorpayPaymentResponse {
  razorpay_payment_id: string;
}

interface RazorpayConfig {
  display: {
    blocks: {
      upi: {
        name: string;
        instruments: Array<{ method: string }>;
      };
    };
    sequence: string[];
    preferences: {
      show_default_blocks: boolean;
    };
  };
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill?: {
    name?: string;
    contact?: string;
  };
  config?: RazorpayConfig;
  theme?: {
    color?: string;
  };
  handler: (response: RazorpayPaymentResponse) => void;
  modal?: {
    ondismiss?: () => void;
  };
}

interface RazorpayFailureEvent {
  error?: {
    description?: string;
    reason?: string;
  };
}

interface RazorpayInstance {
  open: () => void;
  on?: (event: string, callback: (resp: RazorpayFailureEvent) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

const RAZORPAY_SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';

export function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);

  const existingScript = document.querySelector<HTMLScriptElement>(
    `script[src="${RAZORPAY_SCRIPT_URL}"]`
  );

  if (existingScript) {
    return new Promise((resolve) => {
      if (window.Razorpay) {
        resolve(true);
        return;
      }
      existingScript.addEventListener('load', () => resolve(Boolean(window.Razorpay)), {
        once: true,
      });
      existingScript.addEventListener('error', () => resolve(false), { once: true });
    });
  }

  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = RAZORPAY_SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export async function launchRazorpayCheckout<T>(params: {
  totalAmount: number;
  customerName: string;
  customerPhone: string;
  restaurantName: string;
  onPaymentSuccess: (response: RazorpayPaymentResponse) => Promise<T>;
}): Promise<
  | { status: 'paid'; paymentId: string; result: T }
  | { status: 'cancelled' }
  | { status: 'error'; message: string; details?: string }
> {
  const keyId = (import.meta.env.VITE_RAZORPAY_KEY_ID as string | undefined)?.trim();

  if (!keyId) {
    return {
      status: 'error',
      message:
        'Razorpay Key ID (VITE_RAZORPAY_KEY_ID) is not configured. Add VITE_RAZORPAY_KEY_ID in your environment secrets or use Cash on Delivery.',
    };
  }

  const loaded = await loadRazorpayScript();
  if (!loaded || !window.Razorpay) {
    return {
      status: 'error',
      message:
        'Unable to load Razorpay Standard Checkout SDK (checkout.razorpay.com). Please check your connection and try again.',
    };
  }

  return new Promise((resolve) => {
    const RazorpayConstructor = window.Razorpay!;
    let settled = false;

    const options: RazorpayOptions = {
      key: keyId,
      amount: Math.round(params.totalAmount * 100),
      currency: 'INR',
      name: 'BathindaBite',
      description: `Food Order - ${params.restaurantName}`,
      prefill: {
        name: params.customerName,
        contact: params.customerPhone,
      },
      config: {
        display: {
          blocks: {
            upi: {
              name: 'Pay via UPI (GPay / PhonePe / Paytm)',
              instruments: [{ method: 'upi' }],
            },
          },
          sequence: ['block.upi'],
          preferences: {
            show_default_blocks: true,
          },
        },
      },
      theme: {
        color: '#E11D48',
      },
      handler: (response: RazorpayPaymentResponse) => {
        if (settled) return;
        settled = true;
        void params
          .onPaymentSuccess(response)
          .then((result) => {
            resolve({
              status: 'paid',
              paymentId: response.razorpay_payment_id,
              result,
            });
          })
          .catch((err: unknown) => {
            const errObj = err as { message?: string; details?: string; hint?: string; code?: string };
            const detailsParts = [
              errObj?.details,
              errObj?.hint,
              errObj?.code ? `Code: ${errObj.code}` : null,
              response.razorpay_payment_id
                ? `Payment ID: ${response.razorpay_payment_id}`
                : null,
            ].filter(Boolean);

            resolve({
              status: 'error',
              message:
                errObj?.message ||
                'Payment succeeded, but saving the order to Supabase failed.',
              details: detailsParts.length > 0 ? detailsParts.join(' | ') : undefined,
            });
          });
      },
      modal: {
        ondismiss: () => {
          if (settled) return;
          settled = true;
          resolve({ status: 'cancelled' });
        },
      },
    };

    try {
      const rzp = new RazorpayConstructor(options);
      rzp.on?.('payment.failed', (failureResp) => {
        if (settled) return;
        settled = true;
        resolve({
          status: 'error',
          message:
            failureResp?.error?.description ||
            'Razorpay payment failed. Please retry or use Cash on Delivery.',
          details: failureResp?.error?.reason || undefined,
        });
      });
      rzp.open();
    } catch (err) {
      if (settled) return;
      settled = true;
      resolve({
        status: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to open Razorpay checkout popup.',
      });
    }
  });
}
