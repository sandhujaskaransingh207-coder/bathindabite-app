import React, { useState } from 'react';
import {
  FileText,
  MailCheck,
  Phone,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';

type LegalDocKey = 'contact' | 'terms' | 'privacy' | 'refund';

interface LegalDocMeta {
  key: LegalDocKey;
  label: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
}

const LEGAL_DOCS: LegalDocMeta[] = [
  { key: 'contact', label: 'Contact Us', title: 'Contact Us', icon: Phone },
  {
    key: 'terms',
    label: 'Terms & Conditions',
    title: 'Terms & Conditions',
    icon: FileText,
  },
  {
    key: 'privacy',
    label: 'Privacy Policy',
    title: 'Privacy Policy',
    icon: ShieldCheck,
  },
  {
    key: 'refund',
    label: 'Refund & Cancellation Policy',
    title: 'Refund & Cancellation Policy',
    icon: RotateCcw,
  },
];

export const LegalFooter: React.FC = () => {
  const [activeDoc, setActiveDoc] = useState<LegalDocKey | null>(null);

  const selectedMeta = LEGAL_DOCS.find((d) => d.key === activeDoc) || null;
  const ActiveIcon = selectedMeta?.icon || MailCheck;

  return (
    <>
      <footer className="mt-6 mx-4 pt-5 pb-3 border-t border-neutral-200/80 text-center space-y-2.5">
        <div className="space-y-0.5">
          <p className="font-display text-xs font-extrabold tracking-tight text-[#1C1C1C]">
            BathindaBite
          </p>
          <p className="text-[11px] text-neutral-500">
            Serving Bathinda, Punjab · Direct Menu Prices
          </p>
        </div>

        <nav
          aria-label="Legal and support links"
          className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1"
        >
          {LEGAL_DOCS.map((doc) => (
            <button
              key={doc.key}
              type="button"
              onClick={() => setActiveDoc(doc.key)}
              className="min-h-[36px] px-1.5 text-[11.5px] font-semibold text-neutral-600 hover:text-[#E23744] active:text-[#E23744] underline decoration-neutral-300 underline-offset-2 transition-colors"
            >
              {doc.label}
            </button>
          ))}
        </nav>

        <p className="text-[10px] text-neutral-400">
          © {new Date().getFullYear()} BathindaBite. All rights reserved.
        </p>
      </footer>

      {selectedMeta && (
        <div
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px]"
          onClick={() => setActiveDoc(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="legal-modal-title"
            className="w-full max-w-[430px] max-h-[85vh] rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl flex flex-col overflow-hidden animate-sheet-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 pt-3 pb-3 border-b border-neutral-200/80 shrink-0">
              <div className="w-10 h-1.5 bg-neutral-300 rounded-full mx-auto mb-3 sm:hidden" />
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#E23744]/10 text-[#E23744] flex items-center justify-center shrink-0">
                    <ActiveIcon className="w-4 h-4" />
                  </div>
                  <h2
                    id="legal-modal-title"
                    className="font-display text-base font-extrabold text-[#1C1C1C] truncate"
                  >
                    {selectedMeta.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveDoc(null)}
                  aria-label="Close popup"
                  className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-neutral-500 hover:bg-neutral-100 shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 text-xs text-neutral-600 leading-relaxed space-y-3">
              {activeDoc === 'contact' && (
                <div className="space-y-3">
                  <div className="rounded-2xl bg-[#F4F5F7] p-4 space-y-2.5 border border-neutral-200/70">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-neutral-500 font-medium">Business Name</span>
                      <span className="font-bold text-[#1C1C1C]">BathindaBite</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-neutral-500 font-medium">City</span>
                      <span className="font-bold text-[#1C1C1C]">
                        Bathinda, Punjab, India
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-neutral-500 font-medium">
                        Customer Support Phone / WhatsApp
                      </span>
                      <a
                        href="tel:+918699773326"
                        className="font-extrabold text-[#E23744] tabular-nums"
                      >
                        +91 8699773326
                      </a>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-neutral-500 font-medium">Support Hours</span>
                      <span className="font-bold text-[#1C1C1C]">
                        10:00 AM – 11:00 PM Daily
                      </span>
                    </div>
                  </div>
                  <p>
                    For live order assistance, delivery updates, or payment queries in
                    Bathinda, reach out to our local support team via phone call or
                    WhatsApp at{' '}
                    <span className="font-bold text-[#1C1C1C]">+91 8699773326</span>.
                  </p>
                </div>
              )}

              {activeDoc === 'terms' && (
                <div className="space-y-3">
                  <p>
                    Welcome to <span className="font-bold text-[#1C1C1C]">BathindaBite</span>.
                    By placing an order through our platform, you agree to these standard
                    online food ordering and delivery terms connecting Bathinda customers
                    with local partner restaurants and independent delivery riders.
                  </p>
                  <p>
                    <span className="font-bold text-[#1C1C1C]">
                      1. Ordering &amp; Fulfillment:
                    </span>{' '}
                    BathindaBite facilitates menu discovery, order transmission, and local
                    delivery coordination. Food preparation, quality, portion sizes, and
                    packaging remain the responsibility of the respective Bathinda partner
                    restaurant.
                  </p>
                  <p>
                    <span className="font-bold text-[#1C1C1C]">
                      2. Pricing &amp; Delivery Fee:
                    </span>{' '}
                    Menu items are listed at direct restaurant prices without artificial
                    platform markups. Applicable delivery fees and platform charges are
                    clearly displayed before checkout.
                  </p>
                  <p>
                    <span className="font-bold text-[#1C1C1C]">
                      3. Customer Responsibilities:
                    </span>{' '}
                    Customers must provide an accurate Bathinda delivery address, doorstep
                    GPS pin, and reachable mobile number so riders can complete doorstep
                    handover smoothly.
                  </p>
                </div>
              )}

              {activeDoc === 'privacy' && (
                <div className="space-y-3">
                  <p>
                    At <span className="font-bold text-[#1C1C1C]">BathindaBite</span>, we
                    respect your privacy and only collect information strictly required to
                    serve you reliably in Bathinda, Punjab.
                  </p>
                  <p>
                    <span className="font-bold text-[#1C1C1C]">
                      1. Information We Collect:
                    </span>{' '}
                    Your customer name, mobile phone number, and delivery address / GPS
                    pin location are collected solely to fulfill food orders and AC service
                    requests, verify your order, and enable accurate doorstep delivery.
                  </p>
                  <p>
                    <span className="font-bold text-[#1C1C1C]">
                      2. Secure Payments via Razorpay:
                    </span>{' '}
                    All online UPI, card, and wallet payments are securely processed via{' '}
                    <span className="font-bold text-[#1C1C1C]">Razorpay</span> using
                    industry-standard encryption. BathindaBite never stores your UPI PIN,
                    card CVV, or banking credentials on our servers.
                  </p>
                  <p>
                    <span className="font-bold text-[#1C1C1C]">3. Data Sharing:</span>{' '}
                    Your order details and delivery coordinates are shared only with the
                    assigned partner restaurant and delivery rider to complete your active
                    request, and are never sold to third-party marketers.
                  </p>
                </div>
              )}

              {activeDoc === 'refund' && (
                <div className="space-y-3">
                  <p>
                    BathindaBite strives to ensure every order reaches you fresh and on
                    time. Please review our cancellation and refund rules below:
                  </p>
                  <p>
                    <span className="font-bold text-[#1C1C1C]">
                      1. Order Cancellation:
                    </span>{' '}
                    Orders cannot be cancelled once accepted by the restaurant kitchen.
                    For Cash on Delivery orders, you may cancel within the initial
                    30-second placement window before the order is sent to the kitchen.
                  </p>
                  <p>
                    <span className="font-bold text-[#1C1C1C]">
                      2. 100% Refund Eligibility:
                    </span>{' '}
                    If an order is cancelled by the restaurant or remains undelivered due
                    to an issue on our end, 100% of your online payment is automatically
                    refunded to your original payment method within{' '}
                    <span className="font-bold text-[#1C1C1C]">5–7 business days</span>.
                  </p>
                  <p>
                    <span className="font-bold text-[#1C1C1C]">3. Refund Support:</span>{' '}
                    For help with any eligible refund, contact BathindaBite support on{' '}
                    <span className="font-bold text-[#1C1C1C]">+91 8699773326</span>{' '}
                    between 10:00 AM and 11:00 PM daily with your Order ID.
                  </p>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-neutral-200/80 bg-white shrink-0">
              <button
                type="button"
                onClick={() => setActiveDoc(null)}
                className="w-full min-h-[46px] rounded-xl bg-[#E23744] text-white font-display text-sm font-bold active:scale-[0.98] transition-transform"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
