// client/src/components/common/GlobalBroadcastBanner.tsx
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Megaphone, X, Sparkles } from 'lucide-react';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

interface BroadcastData {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

export const GlobalBroadcastBanner: React.FC = () => {
  const [broadcast, setBroadcast] = useState<BroadcastData | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    fetchLatestBroadcast();
  }, []);

  const fetchLatestBroadcast = async () => {
    try {
      const res = await fetch(`${API_BASE}/admin/latest-broadcast`);
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.broadcast) {
          const dismissedId = sessionStorage.getItem('dismissed_broadcast_id');
          if (dismissedId !== data.broadcast.id) {
            setBroadcast(data.broadcast);
            setVisible(true);
          }
        }
      }
    } catch (e) {
      // Quiet fallback
    }
  };

  const handleDismiss = () => {
    if (broadcast) {
      sessionStorage.setItem('dismissed_broadcast_id', broadcast.id);
    }
    setVisible(false);
  };

  if (!visible || !broadcast) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: -40 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -40 }}
        className="relative z-[9990] w-full bg-gradient-to-r from-sky-500 via-indigo-600 to-purple-600 text-white shadow-lg border-b border-white/20 px-4 py-2 flex items-center justify-between text-xs sm:text-sm font-medium"
      >
        <div className="flex items-center gap-2.5 overflow-hidden pr-2">
          <div className="p-1 rounded-full bg-white/20 backdrop-blur-md flex-shrink-0 animate-pulse">
            <Megaphone className="w-4 h-4 text-amber-300" />
          </div>
          <div className="flex items-center gap-2 truncate">
            <span className="font-bold px-2 py-0.5 rounded-full bg-white/20 text-[11px] flex-shrink-0">
              {broadcast.title || '全站公告'}
            </span>
            <span className="truncate text-white/95">
              {broadcast.content}
            </span>
          </div>
        </div>

        <button
          onClick={handleDismiss}
          className="p-1 rounded-full hover:bg-white/20 transition cursor-pointer flex-shrink-0 ml-2"
          title="关闭广播"
        >
          <X className="w-4 h-4 text-white/80 hover:text-white" />
        </button>
      </motion.div>
    </AnimatePresence>
  );
};

export default GlobalBroadcastBanner;
