import React, { useEffect, useState } from 'react';
import {
  Bike,
  Check,
  LocateFixed,
  LogOut,
  MapPin,
  Phone,
  ShieldCheck,
  Store,
  User,
} from 'lucide-react';
import { upsertCustomerProfile } from '../lib/supabase';
import { CustomerSession, LocationData, PortalMode } from '../types';
import { PWAInstallButton } from './VegBadge';

interface ProfileScreenProps {
  session: CustomerSession;
  location: LocationData | null;
  onUpdateSession: (next: CustomerSession) => void;
  onOpenLocationSheet: () => void;
  onLogout: () => void;
  onSwitchPortal?: (mode: PortalMode) => void;
}

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  session,
  location,
  onUpdateSession,
  onOpenLocationSheet,
  onLogout,
  onSwitchPortal,
}) => {
  const [name, setName] = useState(session.name || 'Bathinda Foodie');
  const [savedAddress, setSavedAddress] = useState(
    session.saved_address || location?.full_address || ''
  );
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    setName(session.name || 'Bathinda Foodie');
    if (session.saved_address) {
      setSavedAddress(session.saved_address);
    } else if (location?.full_address) {
      setSavedAddress(location.full_address);
    }
  }, [session.name, session.saved_address, location?.full_address]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const nextAddress = savedAddress.trim();
    const prevLandmark = (session.house_landmark || '').trim();
    const keepLandmark =
      prevLandmark && nextAddress.toLowerCase().startsWith(prevLandmark.toLowerCase())
        ? prevLandmark
        : '';

    const updated: CustomerSession = {
      ...session,
      name: name.trim() || 'Bathinda Foodie',
      saved_address: nextAddress,
      house_landmark: keepLandmark,
      locality: location?.locality || session.locality || 'Model Town Phase 1',
      is_logged_in: true,
    };
    await upsertCustomerProfile(updated);
    onUpdateSession(updated);
    setSaving(false);
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 2200);
  };

  return (
    <div className="min-h-screen pb-32">
      <header className="bg-white border-b border-neutral-200/70 px-4 py-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#E23744] text-white flex items-center justify-center shrink-0 shadow-sm">
            <User className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg font-extrabold text-[#1C1C1C] truncate">
              {session.name || 'Bathinda Foodie'}
            </h1>
            <p className="text-xs font-semibold text-neutral-500 flex items-center gap-1.5 tabular-nums">
              <Phone className="w-3.5 h-3.5 text-[#24963F]" />
              +91 {session.phone.slice(-10)}
            </p>
          </div>
        </div>
      </header>

      <div className="p-4 space-y-4">
        {/* PWA Install Prompt */}
        <PWAInstallButton variant="card" />

        {/* Saved Address & Profile Form */}
        <form onSubmit={handleSave} className="rounded-2xl bg-white p-4 shadow-xs space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-extrabold text-[#1C1C1C]">
              Saved Bathinda Delivery Details
            </h2>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#24963F]">
              <ShieldCheck className="w-3.5 h-3.5" />
              Verified
            </span>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
              Your Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-neutral-200 bg-[#F4F5F7]/70 px-3 text-sm font-medium text-[#1C1C1C] focus:border-[#E23744] focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-semibold text-neutral-500">
                Active Bathinda Area
              </label>
              <button
                type="button"
                onClick={onOpenLocationSheet}
                className="text-xs font-bold text-[#E23744] inline-flex items-center gap-1"
              >
                <LocateFixed className="w-3 h-3" />
                Change
              </button>
            </div>
            <div className="min-h-[44px] rounded-xl border border-neutral-200 bg-[#F4F5F7]/70 px-3 py-2 flex items-center gap-2 text-sm font-semibold text-[#1C1C1C]">
              <MapPin className="w-4 h-4 text-[#E23744] shrink-0" />
              <span className="truncate">{location?.label || session.locality}</span>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
              Saved House / Street Address
            </label>
            <textarea
              rows={2}
              value={savedAddress}
              onChange={(e) => setSavedAddress(e.target.value)}
              placeholder="House No., Street, Landmark in Bathinda"
              className="w-full rounded-xl border border-neutral-200 bg-[#F4F5F7]/70 px-3 py-2.5 text-sm font-medium text-[#1C1C1C] focus:border-[#E23744] focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[48px] rounded-xl bg-[#1C1C1C] text-white text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            {savedToast ? (
              <>
                <Check className="w-4 h-4 text-[#24963F]" />
                Saved
              </>
            ) : saving ? (
              'Saving...'
            ) : (
              'Save Profile'
            )}
          </button>
        </form>

        {/* Partner Portals Card */}
        {onSwitchPortal && (
          <div className="rounded-2xl bg-white p-4 shadow-xs border border-neutral-200/70 space-y-2.5">
            <div>
              <h2 className="font-display text-sm font-extrabold text-[#1C1C1C]">
                Partner Operations Portals
              </h2>
              <p className="text-[11px] text-neutral-500">
                Manage kitchen readiness, Pickup PIN verification, and rider delivery updates
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onSwitchPortal('restaurant')}
                className="min-h-[44px] rounded-xl bg-[#111315] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
              >
                <Store className="w-4 h-4 text-[#FF5200]" />
                <span>Restaurant Panel</span>
              </button>
              <button
                type="button"
                onClick={() => onSwitchPortal('rider')}
                className="min-h-[44px] rounded-xl bg-[#1BA672] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
              >
                <Bike className="w-4 h-4" />
                <span>Rider App</span>
              </button>
            </div>
          </div>
        )}

        {/* Logout Card */}
        <button
          type="button"
          onClick={onLogout}
          className="w-full min-h-[52px] rounded-2xl bg-white border border-neutral-200 px-4 flex items-center justify-between text-[#E23744] font-display font-bold text-sm shadow-xs active:scale-[0.99] transition-transform"
        >
          <span>Log out</span>
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
