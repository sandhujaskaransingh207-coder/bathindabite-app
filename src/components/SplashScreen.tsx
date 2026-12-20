import { useEffect, useState } from 'react';

const SPLASH_SESSION_KEY = 'bathindabite_splash_seen_v1';

function hasSeenSplashThisSession(): boolean {
  try {
    return window.sessionStorage.getItem(SPLASH_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function markSplashSeen(): void {
  try {
    window.sessionStorage.setItem(SPLASH_SESSION_KEY, '1');
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export function SplashScreen() {
  const [shouldRender, setShouldRender] = useState<boolean>(
    () => !hasSeenSplashThisSession()
  );
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    if (!shouldRender) return;

    markSplashSeen();

    // 1.2s: start smooth upward swipe exit (duration 300ms -> finishes at 1.5s total)
    const exitTimer = window.setTimeout(() => {
      setIsExiting(true);
    }, 1200);

    // 1.5s: unmount completely so the splash never blocks interactions
    const unmountTimer = window.setTimeout(() => {
      setShouldRender(false);
    }, 1500);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(unmountTimer);
    };
  }, [shouldRender]);

  if (!shouldRender) return null;

  return (
    <div
      role="presentation"
      aria-hidden="true"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#FC8019] px-6 select-none transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
        isExiting ? '-translate-y-full pointer-events-none' : 'translate-y-0'
      }`}
    >
      <div className="flex flex-col items-center text-center">
        {/* Expanding pulse ring + spring-zoomed white rounded B badge */}
        <div className="relative flex items-center justify-center w-24 h-24">
          <span className="absolute inset-0 rounded-full border-2 border-white/60 bg-white/15 animate-splash-ring" />
          <div className="relative w-24 h-24 rounded-[28px] bg-white shadow-[0_18px_40px_rgba(120,42,0,0.28)] flex items-center justify-center animate-splash-badge">
            <span className="font-display text-[56px] font-black leading-none tracking-tight text-[#FC8019] translate-y-[-1px]">
              B
            </span>
          </div>
        </div>

        {/* BathindaBite wordmark */}
        <h1 className="mt-5 font-display text-3xl font-extrabold tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.08)] animate-splash-text">
          BathindaBite
        </h1>

        {/* Subtle tagline */}
        <p className="mt-1.5 text-sm font-medium tracking-wide text-white/90 animate-splash-tagline">
          Bathinda&apos;s Food &amp; Daily Essentials
        </p>
      </div>
    </div>
  );
}
