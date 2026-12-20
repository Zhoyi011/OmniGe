// client/src/components/shop/ShopModal.tsx
import React from 'react';
import { X } from 'lucide-react';
import Shop from './Shop';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export const ShopModal: React.FC<Props> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-2 sm:p-4 animate-fadeIn overflow-y-auto">
      <div className="relative w-full max-w-5xl bg-slate-950 border border-pink-500/30 rounded-3xl overflow-hidden shadow-2xl max-h-[90dvh] flex flex-col">
        {/* 关闭按钮 */}
        <button
          onClick={onClose}
          className="absolute top-3 right-3 z-30 p-2 rounded-full bg-slate-800/80 text-slate-300 hover:text-white hover:bg-slate-700 transition"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex-1 overflow-y-auto">
          <Shop />
        </div>
      </div>
    </div>
  );
};
