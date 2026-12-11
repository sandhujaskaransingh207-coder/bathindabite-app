import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const VegBadge: React.FC<{ isVeg: boolean; size?: 'sm' | 'md' }> = ({
  isVeg,
  size = 'md',
}) => {
  const boxClass = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  return (
    <span
      className={`${boxClass} inline-flex items-center justify-center rounded-[4px] border-[1.5px] shrink-0 ${
        isVeg ? 'border-[#24963F]' : 'border-[#E23744]'
      }`}
      aria-label={isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
    >
      {isVeg ? (
        <span className="w-2 h-2 rounded-full bg-[#24963F]" />
      ) : (
        <span
          className="w-0 h-0 border-l-[4px] border-r-[4px] border-b-[7px] border-l-transparent border-r-transparent border-b-[#E23744]"
        />
      )}
    </span>
  );
};

export const PWAInstallButton: React.FC<{ variant?: 'compact' | 'card' }> = ({
  variant = 'card',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (!isInstallable && !isIOS) {
    if (variant === 'compact') return null;
    return (
      <div className="rounded-2xl bg-white p-4 shadow-sm border border-black/5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#ea580c]/10 text-[#ea580c] flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#1C1C1C] truncate">Install BathindaBite App</p>
            <p className="text-xs text-neutral-500">Use browser menu → Add to Home Screen</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {variant === 'compact' ? (
        <button
          type="button"
          onClick={() => (isInstallable ? void install() : setShowIOSGuide(true))}
          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#ea580c]/10 text-[#ea580c] text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap active:scale-95 transition-transform"
        >
          <Download className="w-3.5 h-3.5" />
          Install
        </button>
      ) : (
        <button
          type="button"
          onClick={() => (isInstallable ? void install() : setShowIOSGuide(true))}
          className="w-full min-h-[52px] rounded-2xl bg-[#1C1C1C] text-white px-4 py-3 flex items-center justify-between gap-3 shadow-sm active:scale-[0.99] transition-transform"
        >
          <div className="flex items-center gap-3 text-left">
            <div className="w-9 h-9 rounded-xl bg-[#ea580c] flex items-center justify-center shrink-0">
              <Download className="w-4 h-4 text-white" />
            </div>
            <div>
              <p className="text-sm font-semibold">Install BathindaBite App</p>
              <p className="text-xs text-neutral-300">Fast home-screen access across Bathinda</p>
            </div>
          </div>
          <span className="text-xs font-semibold text-[#FF5200] whitespace-nowrap">Add App</span>
        </button>
      )}

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-[2px]"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-[430px] rounded-t-3xl bg-white p-6 pb-8 shadow-2xl animate-sheet-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-neutral-300 rounded-full mx-auto mb-4" />
            <h3 className="text-lg font-bold text-[#1C1C1C]">Install on iPhone / iPad</h3>
            <p className="mt-2 text-sm text-neutral-600 leading-relaxed">
              1. Tap the <span className="font-semibold text-[#1C1C1C]">Share</span> icon in your Safari toolbar.
              <br />
              2. Scroll down and tap{' '}
              <span className="font-semibold text-[#1C1C1C]">Add to Home Screen</span>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full min-h-[48px] rounded-xl bg-[#ea580c] text-white text-sm font-semibold active:scale-[0.98] transition-transform"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

const PWA_BANNER_DISMISSED_KEY = 'bathindabite_pwa_banner_dismissed_v1';

export const HomePWAInstallBanner: React.FC<{ isCartBarVisible?: boolean }> = ({
  isCartBarVisible = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(PWA_BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || dismissed || (!isInstallable && !isIOS)) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(PWA_BANNER_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  const handleInstallClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <div
        role="region"
        aria-label="Install BathindaBite App"
        className={`fixed left-3 right-3 z-30 mx-auto max-w-[424px] transition-all duration-200 ease-out ${
          isCartBarVisible ? 'bottom-[136px]' : 'bottom-[74px]'
        }`}
      >
        <div className="rounded-2xl bg-white border border-orange-200 shadow-xl px-3.5 py-2.5 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <img
              src="https://hoehzjodwurcuesqbsgg.supabase.co/storage/v1/object/public/app_assets/WhatsApp%20Image%202026-12-11%20at%201.16.18%20PM.jpeg"
              alt="BathindaBite App"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-xl shrink-0 border border-orange-100 object-cover"
            />
            <p className="font-display text-xs font-extrabold text-[#1C1C1C] leading-snug">
              Install BathindaBite App for 1-Tap Ordering
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleInstallClick}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#ea580c] text-white text-xs font-extrabold whitespace-nowrap shadow-sm shadow-[#ea580c]/25 active:scale-95 transition-transform inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Install</span>
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss install banner"
              className="min-h-[36px] min-w-[36px] rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-[2px]"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-[430px] rounded-t-3xl bg-white p-6 pb-8 shadow-2xl animate-sheet-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-neutral-300 rounded-full mx-auto mb-4" />
            <h3 className="text-lg font-bold text-[#1C1C1C]">Install on iPhone / iPad</h3>
            <p className="mt-2 text-sm text-neutral-600 leading-relaxed">
              1. Tap the <span className="font-semibold text-[#1C1C1C]">Share</span> icon in your Safari toolbar.
              <br />
              2. Scroll down and tap{' '}
              <span className="font-semibold text-[#1C1C1C]">Add to Home Screen</span>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full min-h-[48px] rounded-xl bg-[#ea580c] text-white text-sm font-semibold active:scale-[0.98] transition-transform"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="bg-amber-600 text-white px-4 py-2 text-xs font-medium flex items-center justify-center gap-2">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline mode — showing cached Bathinda menus</span>
    </div>
  );
};
