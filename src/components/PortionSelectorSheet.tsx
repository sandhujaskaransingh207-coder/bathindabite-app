import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';
import { MenuItem } from '../types';
import { VegBadge } from './VegBadge';

interface PortionSelectorSheetProps {
  item: MenuItem | null;
  onClose: () => void;
  onConfirmPortion: (item: MenuItem, portion: 'Half' | 'Full') => void;
}

export const PortionSelectorSheet: React.FC<PortionSelectorSheetProps> = ({
  item,
  onClose,
  onConfirmPortion,
}) => {
  const [selectedPortion, setSelectedPortion] = useState<'Half' | 'Full'>('Half');

  useEffect(() => {
    if (item) {
      setSelectedPortion('Half');
    }
  }, [item?.id]);

  useEffect(() => {
    if (!item) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [item]);

  if (!item) return null;

  const halfPrice = Number(item.half_price ?? 0);
  const fullPrice = Number(item.full_price ?? 0);
  const selectedPrice = selectedPortion === 'Half' ? halfPrice : fullPrice;
  const fullDiff = fullPrice - halfPrice;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Customise ${item.name}`}
      className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[1px] flex items-end justify-center"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl bg-[#F4F5F7] overflow-hidden shadow-2xl animate-sheet-up"
      >
        {/* Top White Header */}
        <div className="bg-white px-4 pt-4 pb-3.5 border-b border-neutral-200/80 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="pt-1 shrink-0">
              <VegBadge isVeg={item.is_veg} size="sm" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-extrabold text-[#111111] leading-snug">
                {item.name}
              </h3>
              <p className="text-xs font-medium text-neutral-500 mt-0.5">
                Customise your portion
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close portion selector"
            className="w-8 h-8 rounded-full bg-neutral-100 hover:bg-neutral-200 text-neutral-600 flex items-center justify-center shrink-0 active:scale-95 transition-transform"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Portion Radio Card */}
        <div className="p-4">
          <div className="rounded-2xl bg-white p-4 shadow-xs border border-neutral-100 space-y-3">
            <div>
              <h4 className="font-display text-sm font-extrabold text-[#111111]">
                Quantity
              </h4>
              <p className="text-[11px] font-medium text-neutral-500 mt-0.5">
                Required · Select any 1 option
              </p>
            </div>

            <div className="divide-y divide-neutral-100 border-t border-neutral-100">
              {/* Half Option (Default Selected) */}
              <button
                type="button"
                role="radio"
                aria-checked={selectedPortion === 'Half'}
                onClick={() => {
                  triggerHaptic(10);
                  setSelectedPortion('Half');
                }}
                className="w-full min-h-[50px] py-2.5 flex items-center justify-between gap-3 text-left"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <VegBadge isVeg={item.is_veg} size="sm" />
                  <span
                    className={`text-sm ${
                      selectedPortion === 'Half'
                        ? 'font-bold text-[#111111]'
                        : 'font-medium text-neutral-700'
                    }`}
                  >
                    Half
                  </span>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-sm font-bold text-[#111111] tabular-nums">
                    ₹{halfPrice}
                  </span>
                  <span
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                      selectedPortion === 'Half'
                        ? 'border-[#1BA672]'
                        : 'border-neutral-300'
                    }`}
                  >
                    {selectedPortion === 'Half' && (
                      <span className="w-2.5 h-2.5 rounded-full bg-[#1BA672]" />
                    )}
                  </span>
                </div>
              </button>

              {/* Full Option */}
              <button
                type="button"
                role="radio"
                aria-checked={selectedPortion === 'Full'}
                onClick={() => {
                  triggerHaptic(10);
                  setSelectedPortion('Full');
                }}
                className="w-full min-h-[50px] py-2.5 flex items-center justify-between gap-3 text-left"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <VegBadge isVeg={item.is_veg} size="sm" />
                  <span
                    className={`text-sm ${
                      selectedPortion === 'Full'
                        ? 'font-bold text-[#111111]'
                        : 'font-medium text-neutral-700'
                    }`}
                  >
                    Full
                  </span>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right tabular-nums">
                    <span className="text-sm font-bold text-[#111111]">
                      ₹{fullPrice}
                    </span>
                    {fullDiff > 0 && (
                      <span className="ml-1.5 text-[11px] font-medium text-neutral-400">
                        (+ ₹{fullDiff})
                      </span>
                    )}
                  </div>
                  <span
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                      selectedPortion === 'Full'
                        ? 'border-[#1BA672]'
                        : 'border-neutral-300'
                    }`}
                  >
                    {selectedPortion === 'Full' && (
                      <span className="w-2.5 h-2.5 rounded-full bg-[#1BA672]" />
                    )}
                  </span>
                </div>
              </button>
            </div>
          </div>
        </div>

        {/* Sticky Bottom Green Add Button */}
        <div className="bg-white border-t border-neutral-200 px-4 py-3.5 pb-[max(env(safe-area-inset-bottom,0px),14px)] shadow-[0_-4px_16px_rgba(0,0,0,0.05)]">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(18);
              onConfirmPortion(item, selectedPortion);
            }}
            className="w-full min-h-[48px] rounded-xl bg-[#1BA672] hover:bg-[#169362] text-white font-display text-sm font-extrabold shadow-md shadow-[#1BA672]/25 active:scale-[0.98] transition-transform flex items-center justify-center tabular-nums"
          >
            Add Item | ₹{selectedPrice}
          </button>
        </div>
      </div>
    </div>
  );
};
