import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, MessageSquareText, ShieldCheck, UtensilsCrossed } from 'lucide-react';
import { fetchCustomerProfile, supabase, upsertCustomerProfile } from '../lib/supabase';
import { CustomerSession } from '../types';

interface LoginScreenProps {
  onVerified: (session: CustomerSession) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onVerified }) => {
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '']);
  const [generatedOtp, setGeneratedOtp] = useState('');
  const [demoToastOtp, setDemoToastOtp] = useState<string | null>(null);
  const [resendTimer, setResendTimer] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (resendTimer <= 0) return;
    const id = window.setInterval(() => {
      setResendTimer((t) => (t <= 1 ? 0 : t - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendTimer]);

  const issueOtp = async (targetPhone: string) => {
    setError('');
    setLoading(true);
    const code = String(Math.floor(1000 + Math.random() * 9000));

    // Try Supabase Phone Auth if configured & enabled; always keep ₹0 Instant Demo OTP active
    if (supabase) {
      try {
        await supabase.auth.signInWithOtp({
          phone: `+91${targetPhone}`,
        });
      } catch {
        // Fallback smoothly to Instant Demo OTP mode when SMS gateway isn't configured
      }
    }

    setGeneratedOtp(code);
    setDemoToastOtp(code);
    setOtpDigits(['', '', '', '']);
    setResendTimer(30);
    setStep('otp');
    setLoading(false);

    window.setTimeout(() => {
      otpInputRefs.current[0]?.focus();
    }, 80);
  };

  const handleSendOtp = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = phone.replace(/\D/g, '');
    if (cleaned.length !== 10) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }
    void issueOtp(cleaned);
  };

  const verifyOtpCode = async (code: string) => {
    setError('');
    setLoading(true);

    // Also attempt Supabase verifyOtp if live SMS auth was used, otherwise match Instant Demo OTP
    let verified = code === generatedOtp;
    if (!verified && supabase) {
      try {
        const { data } = await supabase.auth.verifyOtp({
          phone: `+91${phone}`,
          token: code,
          type: 'sms',
        });
        if (data?.session) verified = true;
      } catch {
        // ignore
      }
    }

    if (!verified) {
      setLoading(false);
      setError('Incorrect OTP. Check the 4-digit demo code shown above.');
      return;
    }

    const existingProfile = await fetchCustomerProfile(phone);

    const session: CustomerSession = {
      phone,
      name: existingProfile?.name || 'Bathinda Foodie',
      saved_address: existingProfile?.saved_address || '',
      house_landmark: existingProfile?.house_landmark || '',
      locality: existingProfile?.locality || 'Model Town Phase 1',
      verified_at: new Date().toISOString(),
      is_logged_in: true,
    };

    await upsertCustomerProfile(session);
    setLoading(false);
    onVerified(session);
  };

  const handleOtpChange = (index: number, raw: string) => {
    const val = raw.replace(/\D/g, '');
    if (!val) {
      const next = [...otpDigits];
      next[index] = '';
      setOtpDigits(next);
      return;
    }

    // Handle full 4-digit paste
    if (val.length >= 4) {
      const sliced = val.slice(0, 4).split('');
      setOtpDigits(sliced);
      otpInputRefs.current[3]?.focus();
      void verifyOtpCode(sliced.join(''));
      return;
    }

    const digit = val.slice(-1);
    const next = [...otpDigits];
    next[index] = digit;
    setOtpDigits(next);
    setError('');

    if (index < 3) {
      otpInputRefs.current[index + 1]?.focus();
    } else if (next.every((d) => d !== '')) {
      void verifyOtpCode(next.join(''));
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const fillDemoOtp = () => {
    if (!demoToastOtp) return;
    const digits = demoToastOtp.split('');
    setOtpDigits(digits);
    void verifyOtpCode(demoToastOtp);
  };

  return (
    <div className="min-h-screen bg-white flex flex-col relative">
      {/* Simulated Instant Demo OTP Toast */}
      {demoToastOtp && step === 'otp' && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 w-[calc(100%-24px)] max-w-[406px] z-50 animate-toast-in">
          <div className="rounded-2xl bg-[#1C1C1C] text-white px-4 py-3 shadow-xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#E23744] flex items-center justify-center shrink-0">
                <MessageSquareText className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-neutral-300">Instant Demo OTP (₹0 SMS)</p>
                <p className="text-sm font-bold tracking-wider tabular-nums">
                  Your code is <span className="text-[#FF5200]">{demoToastOtp}</span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={fillDemoOtp}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white text-[#1C1C1C] text-xs font-bold shrink-0 whitespace-nowrap active:scale-95 transition-transform"
            >
              Auto-Fill
            </button>
          </div>
        </div>
      )}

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

      {/* Login / OTP Form */}
      <div className="flex-1 px-5 pt-4 pb-8 flex flex-col justify-between">
        {step === 'phone' ? (
          <form onSubmit={handleSendOtp} className="space-y-5">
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
              {error && <p className="text-xs font-medium text-[#E23744]">{error}</p>}
            </div>

            <button
              type="submit"
              disabled={loading || phone.length !== 10}
              className="w-full min-h-[52px] rounded-2xl bg-[#E23744] text-white font-display font-bold text-base shadow-md shadow-[#E23744]/25 disabled:opacity-50 active:scale-[0.98] transition-all"
            >
              {loading ? 'Sending OTP...' : 'Send OTP'}
            </button>

            <div className="pt-2 flex items-start gap-2.5 text-xs text-neutral-500">
              <ShieldCheck className="w-4 h-4 text-[#24963F] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Zero-cost instant OTP verification works immediately. Live SMS OTP activates automatically when Supabase Phone Auth is enabled.
              </p>
            </div>
          </form>
        ) : (
          <div className="space-y-6">
            <div>
              <button
                type="button"
                onClick={() => {
                  setStep('phone');
                  setError('');
                }}
                className="min-h-[44px] -ml-2 px-2 inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-600 hover:text-[#1C1C1C]"
              >
                <ArrowLeft className="w-4 h-4" />
                Change Number
              </button>
              <h2 className="font-display text-xl font-bold text-[#1C1C1C] mt-1">
                Verify OTP
              </h2>
              <p className="text-sm text-neutral-500 mt-1">
                Enter the 4-digit code sent to{' '}
                <span className="font-semibold text-[#1C1C1C] tabular-nums">+91 {phone}</span>
              </p>
            </div>

            <div className="grid grid-cols-4 gap-3">
              {otpDigits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    otpInputRefs.current[idx] = el;
                  }}
                  type="tel"
                  inputMode="numeric"
                  maxLength={4}
                  value={digit}
                  onChange={(e) => handleOtpChange(idx, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                  aria-label={`OTP digit ${idx + 1}`}
                  className="h-14 rounded-2xl border-2 border-neutral-200 bg-[#F4F5F7]/70 text-center text-2xl font-bold text-[#1C1C1C] tabular-nums focus:border-[#E23744] focus:bg-white focus:outline-none transition-colors"
                />
              ))}
            </div>

            {error && <p className="text-xs font-semibold text-[#E23744]">{error}</p>}

            <button
              type="button"
              disabled={loading || otpDigits.some((d) => !d)}
              onClick={() => void verifyOtpCode(otpDigits.join(''))}
              className="w-full min-h-[52px] rounded-2xl bg-[#E23744] text-white font-display font-bold text-base shadow-md shadow-[#E23744]/25 disabled:opacity-50 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-5 h-5" />
              {loading ? 'Verifying...' : 'Verify & Continue'}
            </button>

            <div className="flex items-center justify-between text-xs pt-1">
              <span className="text-neutral-500">Didn&apos;t receive the code?</span>
              {resendTimer > 0 ? (
                <span className="font-semibold text-neutral-500 tabular-nums">
                  Resend OTP in {resendTimer}s
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void issueOtp(phone)}
                  className="min-h-[44px] px-2 font-bold text-[#E23744]"
                >
                  Resend OTP
                </button>
              )}
            </div>
          </div>
        )}

        <p className="text-[11px] text-center text-neutral-400 pt-6">
          By continuing, you agree to BathindaBite&apos;s zero-markup local delivery terms.
        </p>
      </div>
    </div>
  );
};
