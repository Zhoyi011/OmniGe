import React, { useState } from 'react';
import type { LyricSearchResult } from '../../services/lyricsApi';
import { lyricsApi } from '../../services/lyricsApi';
import { Search, Music, Send, Quote, X, Loader2, Sparkles, ChevronDown, ChevronUp } from 'lucide-react';
import toast from 'react-hot-toast';

interface LyricsSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectLyric: (lyricText: string, mode: 'send' | 'quote', songInfo?: { title: string; artist: string }) => void;
}

export const LyricsSearchModal: React.FC<LyricsSearchModalProps> = ({
  isOpen,
  onClose,
  onSelectLyric,
}) => {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<LyricSearchResult[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedText, setSelectedText] = useState<string>('');
  const [hasSearched, setHasSearched] = useState(false);

  if (!isOpen) return null;

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!query.trim()) return;

    setLoading(true);
    setHasSearched(true);
    try {
      const res = await lyricsApi.searchLyrics(query.trim());
      setResults(res);
      if (res.length > 0) {
        setExpandedId(res[0].id);
        setSelectedText(res[0].plainLyrics || `${res[0].trackName} - ${res[0].artistName}`);
      }
    } catch {
      toast.error('搜索歌词出现异常');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleExpand = (item: LyricSearchResult) => {
    if (expandedId === item.id) {
      setExpandedId(null);
    } else {
      setExpandedId(item.id);
      setSelectedText(item.plainLyrics || `${item.trackName} - ${item.artistName}`);
    }
  };

  const cleanLyricsLines = (text?: string) => {
    if (!text) return [];
    return text
      .split('\n')
      .map((line) => line.replace(/\[\d{2}:\d{2}\.\d{2,3}\]/g, '').trim())
      .filter(Boolean);
  };

  const handleSend = (item: LyricSearchResult, textOverride?: string) => {
    const textToUse = textOverride || selectedText || item.plainLyrics || item.trackName;
    const formatted = `🎵 《${item.trackName}》 - ${item.artistName}\n"${textToUse.trim()}"`;
    onSelectLyric(formatted, 'send', { title: item.trackName, artist: item.artistName });
    toast.success('已发送歌词引用');
    onClose();
  };

  const handleQuote = (item: LyricSearchResult, textOverride?: string) => {
    const textToUse = textOverride || selectedText || item.plainLyrics || item.trackName;
    const formatted = `*哼唱着《${item.trackName}》* "${textToUse.trim()}"`;
    onSelectLyric(formatted, 'quote', { title: item.trackName, artist: item.artistName });
    toast.success('已引用至对戏输入框');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/60 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-t-3xl sm:rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border-t sm:border border-sky-100 dark:border-slate-800 shadow-2xl flex flex-col max-h-[88dvh] text-slate-800 dark:text-slate-100 pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-sky-100/80 dark:border-slate-800 bg-gradient-to-r from-sky-50/80 via-white to-cyan-50/70 dark:from-slate-900 dark:via-slate-900 dark:to-slate-900">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white flex items-center justify-center shadow-md shadow-sky-500/20 shrink-0">
              <Music className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2 truncate">
                <span>歌词库与对戏引用</span>
                <span className="px-2 py-0.5 text-[11px] font-semibold rounded-lg bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60 shrink-0">
                  智能检索
                </span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                支持歌词片段、歌名、歌手高精检索与对戏表达一键引用
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-800 transition shrink-0"
            aria-label="关闭歌词库"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 搜索栏 */}
        <div className="shrink-0 p-4 sm:p-5 border-b border-sky-100/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-sky-500 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="输入歌词片段、歌名或歌手..."
                className="w-full min-h-[44px] pl-10 pr-4 py-2 bg-white dark:bg-slate-800 border border-sky-200/80 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:border-sky-500 transition-all"
                autoFocus
              />
            </div>
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="min-h-[44px] px-4 sm:px-5 bg-gradient-to-r from-sky-500 to-cyan-500 hover:brightness-105 disabled:opacity-50 text-white font-semibold text-xs sm:text-sm rounded-xl transition-all shadow-md shadow-sky-500/20 flex items-center gap-1.5 shrink-0"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>搜索</span>
            </button>
          </form>

          {/* 快捷热词 */}
          <div className="flex flex-wrap items-center gap-1.5 mt-3">
            <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">热门推荐:</span>
            {['晴天', '海阔天空', '后来', '稻香', '泡沫'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setQuery(preset);
                  setLoading(true);
                  setHasSearched(true);
                  lyricsApi
                    .searchLyrics(preset)
                    .then((res) => {
                      setResults(res);
                      if (res.length > 0) {
                        setExpandedId(res[0].id);
                        setSelectedText(res[0].plainLyrics || `${res[0].trackName} - ${res[0].artistName}`);
                      }
                    })
                    .catch(() => {
                      toast.error('搜索歌词出现异常');
                    })
                    .finally(() => setLoading(false));
                }}
                className="px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-lg bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-900/30 text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-300 border border-slate-200 dark:border-slate-700 transition-all"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {/* 搜索结果区 */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 text-slate-500 dark:text-slate-400">
              <Loader2 className="w-8 h-8 text-sky-500 animate-spin mb-3" />
              <p className="text-sm">正在检索歌词库与智能排版...</p>
            </div>
          ) : results.length === 0 ? (
            <div className="text-center py-12 px-4">
              <div className="w-12 h-12 rounded-2xl bg-sky-50 dark:bg-slate-800 border border-sky-100 dark:border-slate-700 flex items-center justify-center mx-auto mb-3 text-sky-500">
                <Music className="w-6 h-6" />
              </div>
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                {hasSearched ? '未找到相关歌词，请更换关键词或歌名搜索' : '输入歌词片段或歌名，即可匹配并一键引用进对话'}
              </p>
            </div>
          ) : (
            results.map((item) => {
              const isExpanded = expandedId === item.id;
              const lines = cleanLyricsLines(item.plainLyrics || item.syncedLyrics);

              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border transition-all ${
                    isExpanded
                      ? 'bg-sky-50/50 dark:bg-slate-800/80 border-sky-300 dark:border-sky-700 shadow-sm'
                      : 'bg-white dark:bg-slate-900/50 border-slate-200/80 dark:border-slate-800 hover:border-sky-200 dark:hover:border-slate-700'
                  }`}
                >
                  <div
                    onClick={() => handleToggleExpand(item)}
                    className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-3.5 sm:p-4 cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-900/40 text-sky-600 dark:text-sky-400 border border-sky-200/60 dark:border-sky-800/50 flex items-center justify-center shrink-0">
                        <Music className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate flex items-center gap-2">
                          <span className="truncate">{item.trackName}</span>
                          <span className="text-[11px] font-medium text-sky-700 dark:text-sky-300 bg-sky-100/80 dark:bg-sky-950/60 px-2 py-0.5 rounded-lg border border-sky-200/60 dark:border-sky-800/40 shrink-0">
                            {item.artistName}
                          </span>
                        </h4>
                        {item.albumName && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            专辑: {item.albumName}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleQuote(item);
                        }}
                        className="min-h-[36px] px-2.5 py-1.5 text-xs font-semibold rounded-xl bg-sky-100 dark:bg-sky-900/40 hover:bg-sky-200/70 dark:hover:bg-sky-800/60 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-700/60 flex items-center gap-1 transition-all"
                      >
                        <Quote className="w-3.5 h-3.5" />
                        <span>对戏引用</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSend(item);
                        }}
                        className="min-h-[36px] px-2.5 py-1.5 text-xs font-semibold rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:brightness-105 text-white flex items-center gap-1 shadow-sm transition-all"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>发送</span>
                      </button>
                      <span className="text-slate-400 p-1">
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </span>
                    </div>
                  </div>

                  {/* 展开的歌词逐句列表 */}
                  {isExpanded && (
                    <div className="px-3.5 sm:px-4 pb-4 border-t border-sky-100 dark:border-slate-700/60 pt-3">
                      <div className="bg-white dark:bg-slate-950/70 rounded-xl p-3 max-h-48 overflow-y-auto space-y-1 text-xs text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800">
                        {lines.length > 0 ? (
                          lines.map((line, idx) => (
                            <p
                              key={idx}
                              onClick={() => {
                                setSelectedText(line);
                                toast.success(`已选定歌词: "${line}"`);
                              }}
                              className={`px-2.5 py-1.5 rounded-lg cursor-pointer hover:bg-sky-50 dark:hover:bg-sky-900/30 hover:text-sky-700 dark:hover:text-sky-200 transition-colors ${
                                selectedText === line
                                  ? 'bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-200 font-semibold border-l-2 border-sky-500'
                                  : ''
                              }`}
                            >
                              {line}
                            </p>
                          ))
                        ) : (
                          <p className="text-slate-400 italic">暂无完整无时间轴歌词</p>
                        )}
                      </div>

                      {selectedText && (
                        <div className="mt-3 p-2.5 rounded-xl bg-sky-100/70 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/50 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                          <p className="text-xs text-sky-900 dark:text-sky-200 truncate flex-1 min-w-0">
                            <span className="text-sky-600 dark:text-sky-400 font-semibold mr-1">已选歌词:</span>
                            &ldquo;{selectedText}&rdquo;
                          </p>
                          <div className="flex gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleQuote(item, selectedText)}
                              className="min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-slate-700 transition"
                            >
                              以该句对戏
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSend(item, selectedText)}
                              className="min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg bg-gradient-to-r from-sky-500 to-cyan-500 text-white hover:brightness-105 transition"
                            >
                              发该句
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* 底部 */}
        <div className="shrink-0 px-5 py-3 border-t border-sky-100/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/90 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
          <span className="truncate">提示：展开歌词列表后可点击任意单句进行精准引用</span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] px-3.5 rounded-xl bg-slate-200/70 dark:bg-slate-800 hover:bg-slate-300/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-medium transition shrink-0"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
