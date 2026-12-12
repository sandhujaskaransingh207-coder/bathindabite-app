import React, { useEffect, useState } from 'react';
import { AlertCircle, ShieldCheck, Smartphone, UtensilsCrossed } from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';
import { ensureCustomerRecord } from '../lib/supabase';
import { CustomerSession } from '../types';

interface Msg91OtpSuccessData {
  message?: string;
  token?: string;
  accessToken?: string;
  type?: string;
  mobile?: string;
  phone?: string;
  mobileNumber?: string;
  identifier?: string;
  data?: {
    message?: string;
    token?: string;
    mobile?: string;
    phone?: string;
    identifier?: string;
  };
}

interface Msg91OtpFailureData {
  message?: string;
  error?: string;
  reason?: string;
  type?: string;
}

interface Msg91OtpConfig {
  widgetId: string;
  tokenAuth: string;
  identifier: string;
  exposeMethods?: boolean;
  success: (data: Msg91OtpSuccessData | string) => void;
  failure: (error: Msg91OtpFailureData | string | undefined) => void;
}

declare global {
  interface Window {
    initSendOTP?: (configuration: Msg91OtpConfig) => void;
  }
}

const MSG91_WIDGET_ID = '366c6c666445323034353738';
const MSG91_TOKEN_AUTH = '599124TDb4IBLO626b1ce466P1';
const MSG91_PRIMARY_SCRIPT = 'https://verify.msg91.com/otp-provider.js';
const MSG91_FALLBACK_SCRIPT = 'https://verify.phone91.com/otp-provider.js';

let msg91ScriptPromise: Promise<void> | null = null;

function appendScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing) {
      if (typeof window.initSendOTP === 'function') {
        resolve();
        return;
      }
      existing.remove();
    }

    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.src = src;
    script.async = true;

    script.onload = () => {
      if (typeof window.initSendOTP === 'function') {
        resolve();
      } else {
        // Allow brief tick in case provider script finishes attaching on window
        window.setTimeout(() => {
          if (typeof window.initSendOTP === 'function') {
            resolve();
          } else {
            reject(new Error(`MSG91 script loaded from ${src} without initSendOTP.`));
          }
        }, 60);
      }
    };

    script.onerror = () => {
      script.remove();
      reject(new Error(`Failed to load MSG91 OTP script from ${src}.`));
    };

    document.head.appendChild(script);
  });
}

function loadMsg91OtpScript(): Promise<void> {
  if (typeof window !== 'undefined' && typeof window.initSendOTP === 'function') {
    return Promise.resolve();
  }
  if (msg91ScriptPromise) {
    return msg91ScriptPromise;
  }

  msg91ScriptPromise = appendScript(MSG91_PRIMARY_SCRIPT)
    .catch(() => appendScript(MSG91_FALLBACK_SCRIPT))
    .catch((err) => {
      msg91ScriptPromise = null;
      throw err;
    });

  return msg91ScriptPromise;
}

function parseMsg91Success(
  raw: Msg91OtpSuccessData | string,
  fallbackPhone10: string
): { phone10: string; token: string } {
  let parsed: Msg91OtpSuccessData = {};
  if (typeof raw === 'string') {
    try {
      const json = JSON.parse(raw) as Msg91OtpSuccessData;
      if (json && typeof json === 'object') {
        parsed = json;
      } else {
        parsed = { message: raw };
      }
    } catch {
      parsed = { message: raw };
    }
  } else if (raw && typeof raw === 'object') {
    parsed = raw;
  }

  const nested = parsed.data && typeof parsed.data === 'object' ? parsed.data : undefined;
  const token = String(
    parsed.token ||
      parsed.message ||
      parsed.accessToken ||
      nested?.token ||
      nested?.message ||
      ''
  ).trim();

  const rawPhone = String(
    parsed.mobile ||
      parsed.identifier ||
      parsed.phone ||
      parsed.mobileNumber ||
      nested?.mobile ||
      nested?.identifier ||
      nested?.phone ||
      fallbackPhone10
  );
  const digits = rawPhone.replace(/\D/g, '');
  const phone10 = digits.length >= 10 ? digits.slice(-10) : fallbackPhone10;

  return { phone10, token };
}

function parseMsg91Failure(err: Msg91OtpFailureData | string | undefined): string {
  const rawMessage =
    typeof err === 'string'
      ? err
      : err?.message || err?.error || err?.reason || '';

  const lower = rawMessage.toLowerCase();
  if (!rawMessage || lower.includes('cancel') || lower.includes('close')) {
    return 'OTP verification was cancelled. Tap Send OTP / Login to try again.';
  }
  if (lower.includes('invalid') || lower.includes('wrong') || lower.includes('otp')) {
    return 'OTP verification failed. Please double-check your code and try again.';
  }
  if (lower.includes('limit') || lower.includes('too many') || lower.includes('blocked')) {
    return 'Too many OTP attempts. Please wait a moment and try again.';
  }
  return rawMessage;
}

interface LoginScreenProps {
  onVerified: (session: CustomerSession) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onVerified }) => {
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Preload MSG91 script quietly on mount so clicking Send OTP opens immediately
  useEffect(() => {
    void loadMsg91OtpScript().catch(() => {
      // Errors on background preload are handled cleanly if the user clicks Login
    });
  }, []);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = phone.replace(/\D/g, '');
    if (cleaned.length !== 10) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }

    triggerHaptic(15);
    setError('');
    setLoading(true);

    try {
      await loadMsg91OtpScript();
      if (typeof window.initSendOTP !== 'function') {
        throw new Error('OTP service is temporarily unavailable.');
      }

      window.initSendOTP({
        widgetId: MSG91_WIDGET_ID,
        tokenAuth: MSG91_TOKEN_AUTH,
        identifier: `91${cleaned}`,
        success: (data) => {
          void (async () => {
            try {
              const { phone10, token } = parseMsg91Success(data, cleaned);
              const session = await ensureCustomerRecord(phone10, token);
              setLoading(false);
              onVerified(session);
            } catch {
              setLoading(false);
              setError('Verified OTP, but could not sign in. Please try again.');
            }
          })();
        },
        failure: (err) => {
          setLoading(false);
          setError(parseMsg91Failure(err));
        },
      });
    } catch {
      setLoading(false);
      setError(
        'Could not open OTP verification. Please check your internet connection and try again.'
      );
    }
  };

  return (
    <div className="min-h-screen bg-white flex flex-col relative">
      {/* Hero Food Banner */}
      <div className="relative h-64 w-full overflow-hidden bg-[#1C1C1C]">
        <img
          src="/src/assets/images/bathinda_tandoori_platter_1796725776300.jpg"
          alt="Bathinda Tandoori Platter"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-85"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-white via-[#1C1C1C]/35 to-[#1C1C1C]/60" />

        <div className="absolute top-6 left-5 right-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#E23744] flex items-center justify-center shadow-lg">
              <UtensilsCrossed className="w-5 h-5 text-white" />
            </div>
            <span className="font-display text-2xl font-extrabold tracking-tight text-white">
              Bathinda<span className="text-[#FF5200]">Bite</span>
            </span>
          </div>
        </div>

        <div className="absolute bottom-5 left-5 right-5">
          <p className="text-xs font-semibold tracking-wide text-[#E23744] uppercase">
            Bathinda, Punjab
          </p>
          <h1 className="font-display text-2xl font-extrabold text-[#1C1C1C] leading-tight mt-0.5">
            Bathinda&apos;s Own Food App
          </h1>
          <p className="text-sm text-neutral-600 font-medium mt-1">
            Direct Menu Prices · Flat ₹30 Delivery to Rider
          </p>
        </div>
      </div>

      {/* Login Form */}
      <div className="flex-1 px-5 pt-4 pb-8 flex flex-col justify-between">
        <form onSubmit={(e) => void handleSendOtp(e)} className="space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-[#1C1C1C]">
              Log in or sign up
            </h2>
            <p className="text-xs text-neutral-500 mt-1">
              Enter your 10-digit mobile number to order across Bathinda
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="phone-input" className="block text-xs font-semibold text-neutral-600">
              Mobile Number
            </label>
            <div className="flex items-center rounded-2xl border border-neutral-300 bg-[#F4F5F7]/60 focus-within:border-[#E23744] focus-within:bg-white transition-colors overflow-hidden min-h-[54px]">
              <div className="px-4 py-3 border-r border-neutral-200 flex items-center gap-2 shrink-0 bg-neutral-100/70">
                <span className="text-base" aria-hidden="true">🇮🇳</span>
                <span className="text-sm font-bold text-[#1C1C1C] tabular-nums">+91</span>
              </div>
              <input
                id="phone-input"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                  setError('');
                }}
                placeholder="98765 43210"
                className="w-full px-4 py-3 bg-transparent text-base font-semibold text-[#1C1C1C] placeholder:text-neutral-400 focus:outline-none tabular-nums tracking-wide"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#E23744]/10 border border-[#E23744]/25 px-3.5 py-2.5 flex items-start gap-2.5 text-[#E23744]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="text-xs font-semibold leading-relaxed">{error}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || phone.length !== 10}
            className="w-full min-h-[52px] rounded-2xl bg-[#E23744] text-white font-display font-bold text-base shadow-md shadow-[#E23744]/25 disabled:opacity-50 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
          >
            <Smartphone className="w-4 h-4" />
            <span>{loading ? 'Opening OTP Verification...' : 'Send OTP / Login'}</span>
          </button>

          <div className="pt-2 flex items-start gap-2.5 text-xs text-neutral-500">
            <ShieldCheck className="w-4 h-4 text-[#24963F] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              We&apos;ll send a quick one-time verification code via SMS to your +91 mobile number and automatically load your saved BathindaBite profile.
            </p>
          </div>
        </form>

        <p className="text-[11px] text-center text-neutral-400 pt-6">
          By continuing, you agree to BathindaBite&apos;s zero-markup local delivery terms.
        </p>
      </div>
    </div>
  );
};
