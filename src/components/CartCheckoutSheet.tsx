import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  Check,
  CreditCard,
  Lock,
  Minus,
  Plus,
  Receipt,
  Trash2,
  X,
} from 'lucide-react';
import {
  BATHINDA_LOCALITIES,
  DELIVERY_FEE,
  PLATFORM_FEE,
  QUICK_INSTRUCTIONS,
} from '../data/bathindaData';
import { BATHINDA_CENTER, saveLocation } from '../lib/location';
import { launchRazorpayCheckout } from '../lib/razorpay';
import { createOrder, upsertCustomerProfile } from '../lib/supabase';
import {
  CartItem,
  CustomerSession,
  LocationData,
  Order,
  PaymentMethod,
  PendingBufferOrder,
  Restaurant,
} from '../types';
import { DoorstepPinResult, LeafletDoorstepPicker } from './LeafletDoorstepPicker';
import { VegBadge } from './VegBadge';

interface CartCheckoutSheetProps {
  isOpen: boolean;
  onClose: () => void;
  cart: CartItem[];
  restaurant: Restaurant | null;
  session: CustomerSession;
  location: LocationData | null;
  onLocationUpdated: (loc: LocationData) => void;
  onIncrementItem: (itemId: string) => void;
  onDecrementItem: (itemId: string) => void;
  onClearCart: () => void;
  onStagePendingOrder: (
    pending: PendingBufferOrder,
    updatedSession: CustomerSession
  ) => void;
  onOnlineOrderConfirmed: (
    order: Order,
    updatedSession: CustomerSession
  ) => void;
}

export const CartCheckoutSheet: React.FC<CartCheckoutSheetProps> = ({
  isOpen,
  onClose,
  cart,
  restaurant,
  session,
  location,
  onLocationUpdated,
  onIncrementItem,
  onDecrementItem,
  onClearCart,
  onStagePendingOrder,
  onOnlineOrderConfirmed,
}) => {
  const [customerName, setCustomerName] = useState(session.name || 'Bathinda Foodie');
  const [locality, setLocality] = useState(
    location?.locality || session.locality || 'Model Town Phase 1'
  );
  const [houseLandmark, setHouseLandmark] = useState('');
  const [streetAddress, setStreetAddress] = useState(
    location?.full_address || session.saved_address || ''
  );
  const [pinLat, setPinLat] = useState<number>(
    location?.latitude ?? BATHINDA_CENTER.lat
  );
  const [pinLng, setPinLng] = useState<number>(
    location?.longitude ?? BATHINDA_CENTER.lng
  );
  const [selectedPills, setSelectedPills] = useState<string[]>([]);
  const [customNote, setCustomNote] = useState('');
  const [placingMethod, setPlacingMethod] = useState<PaymentMethod | null>(null);
  const [errorInfo, setErrorInfo] = useState<{ message: string; details?: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setErrorInfo(null);
      if (location?.locality) setLocality(location.locality);
      if (location?.full_address && !streetAddress) setStreetAddress(location.full_address);
      if (location?.latitude && location?.longitude) {
        setPinLat(location.latitude);
        setPinLng(location.longitude);
      }
    }
  }, [isOpen]);

  if (!isOpen || cart.length === 0 || !restaurant) return null;

  const itemTotal = cart.reduce((sum, c) => sum + c.item.price * c.quantity, 0);
  const grandTotal = itemTotal + DELIVERY_FEE + PLATFORM_FEE;

  const toggleInstructionPill = (pill: string) => {
    setSelectedPills((prev) =>
      prev.includes(pill) ? prev.filter((p) => p !== pill) : [...prev, pill]
    );
  };

  const handlePinResolved = (res: DoorstepPinResult) => {
    setPinLat(res.lat);
    setPinLng(res.lng);
    setStreetAddress(res.streetAddress);
    setLocality(res.locality);

    const combinedAddress = [houseLandmark.trim(), res.streetAddress.trim()]
      .filter(Boolean)
      .join(', ');

    const updatedLoc: LocationData = {
      label: res.label,
      full_address: combinedAddress || res.streetAddress,
      locality: res.locality,
      latitude: res.lat,
      longitude: res.lng,
      maps_link: res.mapsLink,
      source: res.source,
      updated_at: new Date().toISOString(),
    };
    saveLocation(updatedLoc);
    onLocationUpdated(updatedLoc);
  };

  const submitOrder = async (method: PaymentMethod) => {
    setErrorInfo(null);
    const cleanName = customerName.trim();
    const cleanAddress = [houseLandmark.trim(), streetAddress.trim()]
      .filter(Boolean)
      .join(', ');

    if (!cleanName) {
      setErrorInfo({ message: 'Please enter your name for the rider.' });
      return;
    }
    if (cleanAddress.length < 5) {
      setErrorInfo({
        message: 'Please pin your doorstep or enter your House / Street address in Bathinda.',
      });
      return;
    }

    setPlacingMethod(method);

    const instructionsCombined = [...selectedPills, customNote.trim()]
      .filter(Boolean)
      .join(', ');

    const mapsLink = `https://www.google.com/maps?q=${pinLat},${pinLng}`;
    const persistedLocation: LocationData = {
      label: `${locality}, Bathinda`,
      full_address: cleanAddress,
      locality,
      latitude: pinLat,
      longitude: pinLng,
      maps_link: mapsLink,
      source: location?.source || 'gps',
      updated_at: new Date().toISOString(),
    };
    saveLocation(persistedLocation);
    onLocationUpdated(persistedLocation);

    const updatedSession: CustomerSession = {
      ...session,
      name: cleanName,
      saved_address: cleanAddress,
      locality,
    };

    try {
      await upsertCustomerProfile(updatedSession);
      const generatedOrderId = `BB-${Date.now().toString().slice(-6)}`;
      const normalizedCartItems = cart.map((c) => ({
        id: c.item.id,
        name: c.item.name,
        price: c.item.price,
        quantity: c.quantity,
        is_veg: c.item.is_veg,
      }));

      if (method === 'ONLINE' || method === 'Online') {
        const payResult = await launchRazorpayCheckout<Order>({
          totalAmount: grandTotal,
          customerName: cleanName,
          customerPhone: session.phone,
          restaurantName: restaurant.name,
          onPaymentSuccess: async (response) => {
            return createOrder({
              order_id: generatedOrderId,
              restaurant_id: restaurant.restaurant_id || restaurant.id,
              restaurant_name: restaurant.name,
              customer_name: cleanName,
              customer_phone: session.phone,
              delivery_address: cleanAddress,
              locality,
              latitude: pinLat,
              longitude: pinLng,
              maps_link: mapsLink,
              items_json: normalizedCartItems,
              item_total: itemTotal,
              delivery_fee: DELIVERY_FEE,
              platform_fee: PLATFORM_FEE,
              grand_total: grandTotal,
              payment_method: 'Online',
              payment_status: 'paid',
              razorpay_payment_id: response.razorpay_payment_id,
              instructions: instructionsCombined,
            });
          },
        });

        setPlacingMethod(null);

        if (payResult.status === 'cancelled') {
          setErrorInfo({
            message: 'Online payment was cancelled. You can retry or place a COD order.',
          });
          return;
        }

        if (payResult.status === 'error') {
          setErrorInfo({
            message: payResult.message,
            details: payResult.details,
          });
          return;
        }

        onOnlineOrderConfirmed(payResult.result, updatedSession);
        return;
      }

      const nowIso = new Date().toISOString();
      const pendingOrder: PendingBufferOrder = {
        order_id: generatedOrderId,
        created_at: nowIso,
        expires_at: Date.now() + 30_000,
        payload: {
          order_id: generatedOrderId,
          restaurant_id: restaurant.restaurant_id || restaurant.id,
          restaurant_name: restaurant.name,
          customer_name: cleanName,
          customer_phone: session.phone,
          delivery_address: cleanAddress,
          locality,
          latitude: pinLat,
          longitude: pinLng,
          maps_link: mapsLink,
          items_json: normalizedCartItems,
          item_total: itemTotal,
          delivery_fee: DELIVERY_FEE,
          platform_fee: PLATFORM_FEE,
          grand_total: grandTotal,
          payment_method: 'COD',
          payment_status: 'Pending',
          instructions: instructionsCombined,
        },
      };

      setPlacingMethod(null);
      onStagePendingOrder(pendingOrder, updatedSession);
    } catch (err) {
      setPlacingMethod(null);
      setErrorInfo({
        message:
          err instanceof Error
            ? err.message
            : 'Unable to prepare order right now. Please try again.',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[430px] max-h-[92vh] rounded-t-3xl bg-[#F4F5F7] shadow-2xl flex flex-col animate-sheet-up overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sheet Header */}
        <div className="bg-white px-5 pt-3 pb-3 border-b border-neutral-200/80 shrink-0">
          <div className="w-10 h-1.5 bg-neutral-300 rounded-full mx-auto mb-3" />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-lg font-extrabold text-[#1C1C1C] truncate">
                {restaurant.name}
              </h2>
              <p className="text-xs text-neutral-500">
                Direct menu pricing · {restaurant.delivery_time}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onClearCart}
                aria-label="Clear cart"
                className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-neutral-400 hover:text-[#E23744] hover:bg-neutral-100"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close cart"
                className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-neutral-500 hover:bg-neutral-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Sheet Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Cart Items Card */}
          <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3">
            {cart.map(({ item, quantity }) => (
              <div key={item.id} className="flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <div className="pt-0.5">
                    <VegBadge isVeg={item.is_veg} size="sm" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1C1C1C] leading-snug">
                      {item.name}
                    </p>
                    <p className="text-xs text-neutral-500 tabular-nums mt-0.5">
                      ₹{item.price} each
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="h-8 rounded-xl border border-[#E23744]/40 bg-[#E23744]/5 text-[#E23744] flex items-center gap-1.5 px-1.5">
                    <button
                      type="button"
                      onClick={() => onDecrementItem(item.id)}
                      className="w-6 h-7 flex items-center justify-center"
                      aria-label="Decrease quantity"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-extrabold tabular-nums min-w-[14px] text-center">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => onIncrementItem(item.id)}
                      className="w-6 h-7 flex items-center justify-center"
                      aria-label="Increase quantity"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <span className="text-sm font-bold text-[#1C1C1C] tabular-nums min-w-[48px] text-right">
                    ₹{item.price * quantity}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Automatic Bill Calculation Card */}
          <div className="rounded-2xl bg-white p-4 shadow-xs space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-[#1C1C1C]">
              <Receipt className="w-4 h-4 text-[#E23744]" />
              <span>Bill Summary (Zero Menu Markup)</span>
            </div>

            <div className="space-y-1.5 text-sm pt-1">
              <div className="flex justify-between text-neutral-600">
                <span>Item Total</span>
                <span className="font-semibold text-[#1C1C1C] tabular-nums">
                  ₹{itemTotal}
                </span>
              </div>
              <div className="flex justify-between text-neutral-600">
                <span>Rider Delivery Fee (direct to rider)</span>
                <span className="font-semibold text-[#1C1C1C] tabular-nums">
                  ₹{DELIVERY_FEE}
                </span>
              </div>
              <div className="flex justify-between text-neutral-600">
                <span>Platform Fee</span>
                <span className="font-semibold text-[#1C1C1C] tabular-nums">
                  ₹{PLATFORM_FEE}
                </span>
              </div>
              <div className="pt-2 border-t border-dashed border-neutral-200 flex justify-between items-center">
                <span className="font-display text-base font-extrabold text-[#1C1C1C]">
                  To Pay
                </span>
                <span className="font-display text-lg font-extrabold text-[#1C1C1C] tabular-nums">
                  ₹{grandTotal}
                </span>
              </div>
            </div>
          </div>

          {/* Doorstep Map Picker & Auto-Filled Checkout Form */}
          <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3.5">
            <h3 className="font-display text-sm font-extrabold text-[#1C1C1C]">
              Delivery Location &amp; Details
            </h3>

            {/* Interactive Leaflet + OpenStreetMap Pin Picker */}
            <LeafletDoorstepPicker
              initialLat={location?.latitude}
              initialLng={location?.longitude}
              autoDetectOnMount={true}
              heightClassName="h-48"
              onCoordsChange={(lat, lng) => {
                setPinLat(lat);
                setPinLng(lng);
              }}
              onPinResolved={handlePinResolved}
            />

            <div className="grid grid-cols-1 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
                  Customer Name
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full min-h-[44px] rounded-xl border border-neutral-200 bg-[#F4F5F7]/60 px-3 text-sm font-medium text-[#1C1C1C] focus:border-[#E23744] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
                  Verified Mobile Number
                </label>
                <div className="w-full min-h-[44px] rounded-xl border border-neutral-200 bg-neutral-100 px-3 flex items-center justify-between text-sm font-bold text-neutral-600 tabular-nums">
                  <span>+91 {session.phone}</span>
                  <Lock className="w-3.5 h-3.5 text-[#24963F]" />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
                  Bathinda Locality
                </label>
                <select
                  value={locality}
                  onChange={(e) => setLocality(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-neutral-200 bg-[#F4F5F7]/60 px-3 text-sm font-medium text-[#1C1C1C] focus:border-[#E23744] focus:bg-white focus:outline-none"
                >
                  {BATHINDA_LOCALITIES.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
                  House No. / Flat / Landmark
                </label>
                <input
                  type="text"
                  value={houseLandmark}
                  onChange={(e) => setHouseLandmark(e.target.value)}
                  placeholder="e.g. House No. 114, Street 4, Near Park"
                  className="w-full min-h-[44px] rounded-xl border border-neutral-200 bg-[#F4F5F7]/60 px-3 text-sm font-medium text-[#1C1C1C] focus:border-[#E23744] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
                  Street / Area Address (Auto-filled from map pin)
                </label>
                <textarea
                  rows={2}
                  value={streetAddress}
                  onChange={(e) => setStreetAddress(e.target.value)}
                  placeholder="Street, Area, Bathinda"
                  className="w-full rounded-xl border border-neutral-200 bg-[#F4F5F7]/60 px-3 py-2 text-xs font-medium text-[#1C1C1C] focus:border-[#E23744] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-500 mb-1.5">
                  Cooking &amp; Delivery Instructions
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {QUICK_INSTRUCTIONS.map((pill) => {
                    const active = selectedPills.includes(pill);
                    return (
                      <button
                        key={pill}
                        type="button"
                        onClick={() => toggleInstructionPill(pill)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-semibold border transition-colors inline-flex items-center gap-1 ${
                          active
                            ? 'bg-[#1C1C1C] text-white border-[#1C1C1C]'
                            : 'bg-[#F4F5F7] text-neutral-700 border-neutral-200'
                        }`}
                      >
                        {active && <Check className="w-3 h-3" />}
                        {pill}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  placeholder="Any other note for kitchen or rider..."
                  className="w-full min-h-[42px] rounded-xl border border-neutral-200 bg-[#F4F5F7]/60 px-3 text-xs font-medium text-[#1C1C1C] focus:border-[#E23744] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </div>

          {errorInfo && (
            <div
              role="alert"
              className="rounded-2xl bg-red-600 text-white p-4 shadow-lg border-2 border-red-700 space-y-1.5"
            >
              <div className="flex items-center gap-2 font-display text-sm font-extrabold">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <span>Order Error</span>
              </div>
              <p className="text-xs font-bold break-words leading-relaxed">
                error.message: {errorInfo.message}
              </p>
              {errorInfo.details && (
                <p className="text-xs text-red-100 font-mono break-words bg-red-700/70 rounded-lg p-2">
                  error.details: {errorInfo.details}
                </p>
              )}
            </div>
          )}

          {/* Two Clean Payment Cards */}
          <div className="space-y-2.5 pb-4">
            <h3 className="font-display text-sm font-extrabold text-[#1C1C1C] px-1">
              Choose Payment Method
            </h3>

            <button
              type="button"
              disabled={placingMethod !== null}
              onClick={() => void submitOrder('ONLINE')}
              className="w-full min-h-[60px] rounded-2xl bg-[#E23744] text-white p-4 shadow-md shadow-[#E23744]/20 flex items-center justify-between gap-3 active:scale-[0.99] transition-transform disabled:opacity-60"
            >
              <div className="flex items-center gap-3 text-left">
                <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-display text-sm font-extrabold">
                    {placingMethod === 'ONLINE'
                      ? 'Processing UPI / Razorpay...'
                      : 'Pay Online (UPI / GPay / PhonePe / Paytm)'}
                  </p>
                  <p className="text-[11px] text-white/85">
                    Instant Razorpay checkout · Zero extra convenience fee
                  </p>
                </div>
              </div>
              <span className="font-display text-base font-extrabold tabular-nums shrink-0">
                ₹{grandTotal}
              </span>
            </button>

            <button
              type="button"
              disabled={placingMethod !== null}
              onClick={() => void submitOrder('COD')}
              className="w-full min-h-[60px] rounded-2xl bg-white border border-neutral-200 text-[#1C1C1C] p-4 shadow-xs flex items-center justify-between gap-3 active:scale-[0.99] transition-transform disabled:opacity-60"
            >
              <div className="flex items-center gap-3 text-left">
                <div className="w-10 h-10 rounded-xl bg-[#24963F]/10 text-[#24963F] flex items-center justify-center shrink-0">
                  <Banknote className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-display text-sm font-extrabold">
                    {placingMethod === 'COD'
                      ? 'Placing COD Order...'
                      : 'Cash on Delivery (COD)'}
                  </p>
                  <p className="text-[11px] text-neutral-500">
                    1-tap order placement · Pay cash or UPI to rider at door
                  </p>
                </div>
              </div>
              <span className="font-display text-base font-extrabold tabular-nums shrink-0">
                ₹{grandTotal}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
