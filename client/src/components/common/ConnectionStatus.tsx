//client/src/components/common/ConnectionStatus.tsx
import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAFK } from '../../contexts/afkContextShared';

interface ConnectionStatusProps {
  className?: string;
  showText?: boolean;
}

type StatusType = 'online' | 'afk';

interface StatusConfig {
  color: string;
  bgColor: string;
  text: string;
  pulse: boolean;
}

const statusConfig: Record<StatusType, StatusConfig> = {
  online: {
    color: 'bg-green-500',
    bgColor: 'bg-green-50 dark:bg-green-900/20',
    text: '在线',
    pulse: true,
  },
  afk: {
    color: 'bg-amber-500',
    bgColor: 'bg-amber-50 dark:bg-amber-900/20',
    text: '挂机中',
    pulse: false,
  },
};

export const ConnectionStatus: React.FC<ConnectionStatusProps> = ({
  className = '',
  showText = true,
}) => {
  const { isAFK } = useAFK();
  const [showTooltip, setShowTooltip] = useState(false);

  const status: StatusType = isAFK ? 'afk' : 'online';
  const currentConfig = statusConfig[status];

  return (
    <div className={`relative inline-flex items-center ${className}`}>
      <div
        className={`flex items-center gap-2 px-3 py-1.5 rounded-full ${currentConfig.bgColor} transition-all duration-300 cursor-help`}
        onMouseEnter={() => setShowTooltip(true)}
        onMouseLeave={() => setShowTooltip(false)}
      >
        <div className="relative">
          <div className={`w-2.5 h-2.5 ${currentConfig.color} rounded-full ${currentConfig.pulse ? 'animate-pulse' : ''}`} />
        </div>
        {showText && (
          <span
            className={`text-xs font-medium ${
              status === 'online' ? 'text-green-600 dark:text-green-400' : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {currentConfig.text}
          </span>
        )}
      </div>

      <AnimatePresence>
        {showTooltip && status === 'afk' && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            className="absolute top-full left-0 mt-2 px-3 py-1.5 bg-gray-900 text-white text-xs rounded-lg shadow-lg z-50 whitespace-nowrap"
          >
            用户暂时离开，回复后自动恢复
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};