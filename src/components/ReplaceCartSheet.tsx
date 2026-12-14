import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface ReplaceCartSheetProps {
  isOpen: boolean;
  existingRestaurantName: string;
  newRestaurantName: string;
  pendingItemCount?: number;
  onCancel: () => void;
  onConfirmReplace: () => void;
}

export const ReplaceCartSheet: React.FC<ReplaceCartSheetProps> = ({
  isOpen,
  existingRestaurantName,
  newRestaurantName,
  pendingItemCount = 1,
  onCancel,
  onConfirmReplace,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-[2px]"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-[430px] rounded-t-3xl bg-white p-5 pb-8 shadow-2xl animate-sheet-up space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-neutral-300 rounded-full mx-auto" />
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-display text-lg font-extrabold text-[#1C1C1C]">
              Replace cart items?
            </h3>
            <p className="text-sm text-neutral-600 mt-1 leading-relaxed">
              Replace current cart items from{' '}
              <span className="font-semibold text-[#1C1C1C]">{existingRestaurantName}</span>{' '}
              and add{' '}
              {pendingItemCount > 1 ? `${pendingItemCount} items ` : ''}
              from <span className="font-semibold text-[#1C1C1C]">{newRestaurantName}</span>?
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[48px] rounded-xl border border-neutral-300 text-sm font-bold text-[#1C1C1C] active:scale-[0.98] transition-transform"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirmReplace}
            className="min-h-[48px] rounded-xl bg-[#E23744] text-white text-sm font-bold shadow-md active:scale-[0.98] transition-transform"
          >
            Replace &amp; Add
          </button>
        </div>
      </div>
    </div>
  );
};
