// client/src/components/common/PersonaSwitchPanel.tsx
import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { type Persona } from '../../services/api';
import AvatarFrame from '../common/AvatarFrame';

interface Props {
  personas: Persona[];
  currentPersona: Persona | null;
  onSelect: (persona: Persona) => void;
  onClose: () => void;
  position?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'left' | 'right';
}

const getFrameNameFromUrl = (url: any): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    urlStr = url.image || url.name || '';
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
  position = 'bottom',
  align = 'left'
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [recentPersonas, setRecentPersonas] = useState<string[]>([]);

  useEffect(() => {
    const saved = localStorage.getItem('recentPersonas');
    if (saved) {
      setRecentPersonas(JSON.parse(saved));
    }
  }, []);

  const saveRecent = (personaId: string) => {
    const newRecent = [personaId, ...recentPersonas.filter(id => id !== personaId)].slice(0, 5);
    setRecentPersonas(newRecent);
    localStorage.setItem('recentPersonas', JSON.stringify(newRecent));
  };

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

  const positionClass = `persona-switch-panel ${position} ${align === 'right' ? 'right-align' : 'left-align'}`;

  return (
    <motion.div
      initial={{ opacity: 0, y: -10, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, scale: 0.95 }}
      transition={{ duration: 0.15 }}
      className={`fixed z-[9999] backdrop-blur-xl bg-slate-900/90 text-slate-100 border border-slate-800/80 rounded-3xl shadow-2xl p-4 w-80 max-w-sm flex flex-col gap-3 ${
        position === 'top-right' ? 'top-16 right-4' : 'top-16 left-4'
      }`}
    >
      {/* 头部 */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
        <span className="font-bold text-sm bg-gradient-to-r from-purple-200 to-pink-200 bg-clip-text text-transparent">
          切换角色 ({personas.length})
        </span>
        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center gap-1 font-semibold">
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
          className="w-full bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-purple-500/60 transition"
        />
      </div>

      {/* 角色列表 */}
      <div className="max-h-60 overflow-y-auto space-y-1.5 custom-scrollbar pr-1">
        {sortedPersonas.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">暂无匹配角色</div>
        ) : (
          sortedPersonas.map(persona => {
            const isCurrent = currentPersona?._id === persona._id;
            const frameName = getFrameNameFromUrl(persona.avatarFrame || persona.equipped?.avatarFrame);
            return (
              <button
                key={persona._id}
                className={`w-full p-2.5 rounded-2xl flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                  isCurrent 
                    ? 'bg-purple-600/20 border border-purple-500/40 text-purple-200 font-bold' 
                    : 'bg-slate-950/40 border border-slate-800/60 hover:bg-slate-800/60 text-slate-300'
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
                    <div className="text-[10px] text-slate-400 font-mono">#{persona.sameNameNumber || '?'}</div>
                  </div>
                </div>
                {isCurrent && (
                  <span className="text-emerald-400 text-xs flex-shrink-0">✓ 当前</span>
                )}
              </button>
            );
          })
        )}
      </div>

      {/* 底部提示: 使用 Flex 优雅对齐防止换行 */}
      <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400 font-mono whitespace-nowrap">
        <span className="flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] font-bold text-slate-200">Tab</kbd> 切换
        </span>
        <span className="flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] font-bold text-slate-200">Shift+Tab</kbd> 上一个
        </span>
        <span className="flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] font-bold text-slate-200">Esc</kbd> 关闭
        </span>
      </div>
    </motion.div>
  );
};

export default PersonaSwitchPanel;