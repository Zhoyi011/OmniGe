// client/src/components/common/PersonaSwitchPanel.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { UserPlus } from 'lucide-react';
import { type Persona } from '../../services/api';
import AvatarFrame from '../common/AvatarFrame';
import { isOriginalPersona, resolvePersonaNumber } from '../../utils/personaNumber';

interface Props {
  personas: Persona[];
  currentPersona: Persona | null;
  onSelect: (persona: Persona) => void;
  onClose: () => void;
  onApplyNewPersona?: () => void;
  applyButtonLabel?: string;
  emptyHint?: string;
  position?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'left' | 'right';
}

const getFrameNameFromUrl = (url: unknown): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    const frameObj = url as { image?: unknown; name?: unknown };
    urlStr =
      typeof frameObj.image === 'string'
        ? frameObj.image
        : typeof frameObj.name === 'string'
        ? frameObj.name
        : '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

const PersonaSwitchPanel: React.FC<Props> = ({ 
  personas, 
  currentPersona, 
  onSelect, 
  onClose,
  onApplyNewPersona,
  applyButtonLabel = '申请新角色入群',
  emptyHint = '暂无已入群角色',
  align = 'left'
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [recentPersonas, setRecentPersonas] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('recentPersonas');
      if (saved) {
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed) ? parsed : [];
      }
    } catch {
      // ignore corrupted storage
    }
    return [];
  });

  const saveRecent = useCallback((personaId: string) => {
    setRecentPersonas((prev) => {
      const newRecent = [personaId, ...prev.filter((id) => id !== personaId)].slice(0, 5);
      try {
        localStorage.setItem('recentPersonas', JSON.stringify(newRecent));
      } catch {
        // ignore storage quota errors
      }
      return newRecent;
    });
  }, []);

  const filteredPersonas = personas.filter(p =>
    (p.displayName || p.name).toLowerCase().includes(searchTerm.toLowerCase())
  );

  const sortedPersonas = [...filteredPersonas].sort((a, b) => {
    const aIndex = recentPersonas.indexOf(a._id);
    const bIndex = recentPersonas.indexOf(b._id);
    if (aIndex === -1 && bIndex === -1) return 0;
    if (aIndex === -1) return 1;
    if (bIndex === -1) return -1;
    return aIndex - bIndex;
  });

  // 🔧 Tab 快捷键：按 Tab 切换到下一个角色
  useEffect(() => {
    if (personas.length === 0) return;
    
    const handleKeyDown = (e: KeyboardEvent) => {
      // 只处理 Tab 键，且不与其他修饰键组合
      if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        
        const currentIndex = personas.findIndex(p => p._id === currentPersona?._id);
        if (currentIndex === -1) {
          // 如果没有当前角色，选择第一个
          if (personas[0]) {
            saveRecent(personas[0]._id);
            onSelect(personas[0]);
          }
          return;
        }
        
        const nextIndex = (currentIndex + 1) % personas.length;
        const nextPersona = personas[nextIndex];
        if (nextPersona) {
          saveRecent(nextPersona._id);
          onSelect(nextPersona);
        }
      }
      
      // Shift + Tab 切换到上一个角色
      if (e.key === 'Tab' && e.shiftKey) {
        e.preventDefault();
        
        const currentIndex = personas.findIndex(p => p._id === currentPersona?._id);
        if (currentIndex === -1) {
          if (personas[0]) {
            saveRecent(personas[0]._id);
            onSelect(personas[0]);
          }
          return;
        }
        
        const prevIndex = (currentIndex - 1 + personas.length) % personas.length;
        const prevPersona = personas[prevIndex];
        if (prevPersona) {
          saveRecent(prevPersona._id);
          onSelect(prevPersona);
        }
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [personas, currentPersona, onSelect, saveRecent]);

  // 点击 ESC 关闭面板
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  return (
    <motion.div
      data-unified-ui="true"
      initial={{ opacity: 0, y: -10, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, scale: 0.95 }}
      transition={{ duration: 0.15 }}
      className={`fixed z-[9999] backdrop-blur-2xl bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 border border-sky-100 dark:border-slate-700 rounded-3xl shadow-2xl shadow-sky-900/10 p-4 w-80 max-w-[calc(100vw-2rem)] flex flex-col gap-3 ${
        align === 'right' ? 'top-16 right-4' : 'top-16 left-4'
      }`}
    >
      {/* 头部 */}
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
        <span className="font-bold text-sm text-slate-800 dark:text-slate-100">
          切换角色 ({personas.length})
        </span>
        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/60 flex items-center gap-1 font-semibold">
          Tab 切换
        </span>
      </div>

      {/* 搜索框 */}
      <div className="relative">
        <input
          type="text"
          placeholder="搜索角色..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          autoFocus
          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition"
        />
      </div>

      {/* 角色列表 */}
      <div className="max-h-60 overflow-y-auto space-y-1.5 custom-scrollbar pr-1">
        {sortedPersonas.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">
            {personas.length === 0 ? emptyHint : '暂无匹配角色'}
          </div>
        ) : (
          sortedPersonas.map(persona => {
            const isCurrent = currentPersona?._id === persona._id;
            const frameName = getFrameNameFromUrl(persona.avatarFrame || persona.equipped?.avatarFrame);
            return (
              <button
                key={persona._id}
                type="button"
                className={`w-full p-2.5 rounded-2xl flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                  isCurrent 
                    ? 'bg-sky-500 text-white shadow-md shadow-sky-500/20 font-bold' 
                    : 'bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-700/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
                onClick={() => {
                  saveRecent(persona._id);
                  onSelect(persona);
                  onClose();
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <AvatarFrame
                    avatarUrl={persona.avatar || ''}
                    frameName={frameName}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{persona.displayName || persona.name}</div>
                    {isOriginalPersona(persona) ? (
                      <div className={`text-[10px] font-medium ${isCurrent ? 'text-sky-100' : 'text-amber-600 dark:text-amber-400'}`}>原创</div>
                    ) : resolvePersonaNumber(persona) ? (
                      <div className={`text-[10px] font-mono ${isCurrent ? 'text-sky-100' : 'text-slate-400 dark:text-slate-400'}`}>
                        #{resolvePersonaNumber(persona)}
                      </div>
                    ) : null}
                  </div>
                </div>
                {isCurrent && (
                  <span className="text-white text-xs flex-shrink-0 font-bold">✓ 当前</span>
                )}
              </button>
            );
          })
        )}
      </div>

      {onApplyNewPersona && (
        <button
          type="button"
          onClick={() => {
            onClose();
            onApplyNewPersona();
          }}
          className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-600 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60 text-xs font-semibold transition flex items-center justify-center gap-1.5"
        >
          <UserPlus className="w-3.5 h-3.5" />
          <span>{applyButtonLabel}</span>
        </button>
      )}

      {/* 底部提示 */}
      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono whitespace-nowrap">
        <span className="flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-bold text-slate-700 dark:text-slate-200">Tab</kbd> 切换
        </span>
        <span className="flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-bold text-slate-700 dark:text-slate-200">Shift+Tab</kbd> 上一个
        </span>
        <span className="flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-bold text-slate-700 dark:text-slate-200">Esc</kbd> 关闭
        </span>
      </div>
    </motion.div>
  );
};

export default PersonaSwitchPanel;