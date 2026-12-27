// client/src/components/chat/BannedWordsPanel.tsx
// 群组自定义敏感词管理面板（GroupSettings 与 RoomSettings 共用）

import React, { useState } from 'react';
import { ShieldBan, Plus, X, Trash2, Loader2, Save, Info } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  normalizeBannedWords,
  parseBannedWordInput,
  MAX_ROOM_BANNED_WORDS,
} from '../../utils/bannedWordFilter';

interface BannedWordsPanelProps {
  words: string[];
  onChange: (nextWords: string[]) => void;
  onSave: (nextWords: string[]) => Promise<void>;
  canManage: boolean;
  saving?: boolean;
}

export const BannedWordsPanel: React.FC<BannedWordsPanelProps> = ({
  words,
  onChange,
  onSave,
  canManage,
  saving = false,
}) => {
  const [inputValue, setInputValue] = useState('');

  const handleAdd = () => {
    const parsed = parseBannedWordInput(inputValue);
    if (parsed.length === 0) {
      toast.error('请输入要屏蔽的敏感词（支持逗号或换行批量添加）');
      return;
    }
    const merged = normalizeBannedWords([...words, ...parsed]);
    const addedCount = merged.length - words.length;
    if (merged.length >= MAX_ROOM_BANNED_WORDS && words.length + parsed.length > MAX_ROOM_BANNED_WORDS) {
      toast(`敏感词上限为 ${MAX_ROOM_BANNED_WORDS} 个，已截取前 ${MAX_ROOM_BANNED_WORDS} 个`);
    } else if (addedCount === 0) {
      toast('这些词条已存在（含简繁体等价词）');
    } else {
      toast.success(`已添加 ${addedCount} 个词条，记得点击保存`);
    }
    onChange(merged);
    setInputValue('');
  };

  const handleRemove = (target: string) => {
    onChange(words.filter((w) => w !== target));
  };

  const handleClearAll = () => {
    if (words.length === 0) return;
    onChange([]);
    toast('已清空当前列表，点击保存后生效');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleAdd();
    }
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <ShieldBan className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
              敏感词 / 粗口屏蔽
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 tabular-nums mt-0.5">
              已配置 {words.length} / {MAX_ROOM_BANNED_WORDS} 个词条
            </p>
          </div>
        </div>
        {canManage && words.length > 0 && (
          <button
            type="button"
            onClick={handleClearAll}
            className="min-h-[36px] px-2.5 rounded-lg text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            清空
          </button>
        )}
      </div>

      {/* 规则说明 */}
      <div className="flex items-start gap-2 rounded-xl bg-sky-50/80 dark:bg-sky-950/35 border border-sky-200/70 dark:border-sky-800/60 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
        <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
        <span>
          命中词条将在<strong>发送前与展示时</strong>自动替换为等长 <code>*</code>
          ，对<strong>全体成员生效（含群主与管理员）并实时同步</strong>。已自动启用本地
          <strong>简繁体互通</strong>及<strong>全角/零宽字符/行内符号防绕过</strong>
          （如 <code>b.a.d</code>、<code>廢_物</code>），历史消息也会按最新词库打码。
        </span>
      </div>

      {/* 新增词条输入 */}
      {canManage ? (
        <div className="space-y-2">
          <div className="flex gap-2 items-start">
            <textarea
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={2}
              placeholder="输入敏感词，支持中文/英文逗号、分号或换行批量添加..."
              className="flex-1 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-3.5 py-2.5 text-sm text-gray-900 dark:text-gray-100 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-400 resize-none"
            />
            <button
              type="button"
              onClick={handleAdd}
              disabled={!inputValue.trim() || words.length >= MAX_ROOM_BANNED_WORDS}
              className="min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-300 dark:disabled:bg-gray-700 text-white text-sm font-medium inline-flex items-center gap-1.5 shrink-0 transition"
            >
              <Plus className="w-4 h-4" />
              添加
            </button>
          </div>
        </div>
      ) : (
        <p className="text-xs text-gray-400">仅群主与管理员可编辑群敏感词词库</p>
      )}

      {/* 当前词库列表 */}
      <div className="min-h-[72px] rounded-xl border border-dashed border-gray-200 dark:border-gray-700 p-3">
        {words.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-4">
            暂未配置自定义敏感词
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {words.map((word) => (
              <span
                key={word}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700/80 text-xs font-medium text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-600"
              >
                <span className="max-w-[160px] truncate">{word}</span>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => handleRemove(word)}
                    aria-label={`移除敏感词 ${word}`}
                    className="w-5 h-5 rounded-md hover:bg-rose-100 dark:hover:bg-rose-900/40 text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 flex items-center justify-center transition"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 保存按钮 */}
      {canManage && (
        <button
          type="button"
          onClick={() => void onSave(words)}
          disabled={saving}
          className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition"
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              保存词库中...
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              保存敏感词配置
            </>
          )}
        </button>
      )}
    </div>
  );
};

export default BannedWordsPanel;
