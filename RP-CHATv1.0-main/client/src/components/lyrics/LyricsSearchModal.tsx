import React, { useState } from 'react';
import type { LyricSearchResult } from '../../services/lyricsApi';
import { lyricsApi } from '../../services/lyricsApi';
import { Search, Music, Send, Quote, X, Loader2, Sparkles, Check, ChevronDown, ChevronUp } from 'lucide-react';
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
  const [activeTab, setActiveTab] = useState<'all' | 'snippet'>('all');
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
    } catch (err) {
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
      .map(line => line.replace(/\[\d{2}:\d{2}\.\d{2,3}\]/g, '').trim())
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div 
        className="w-full max-w-2xl overflow-hidden rounded-2xl bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-purple-500/20 shadow-2xl flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-purple-500/10 bg-slate-900/50">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400">
              <Music className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                🎵 歌词库与对戏引用
                <span className="px-2 py-0.5 text-xs rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30">
                  多源AI增强
                </span>
              </h3>
              <p className="text-xs text-slate-400">支持歌词片段、歌名、歌手高精检索与对戏表达一键引用</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search Bar */}
        <div className="p-5 border-b border-slate-800/80 bg-slate-900/30">
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-purple-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="输入歌词片段、歌名或歌手（例如：海阔天空、晴天、能不能给我一首歌的时间）..."
                className="w-full pl-10 pr-4 py-2.5 bg-slate-950/80 border border-purple-500/20 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500/50 transition-all"
                autoFocus
              />
            </div>
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="px-5 py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 disabled:opacity-50 text-white font-medium text-sm rounded-xl transition-all shadow-md shadow-purple-600/20 flex items-center gap-1.5 shrink-0"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              搜索歌词
            </button>
          </form>

          {/* Preset Lyric Tags */}
          <div className="flex flex-wrap items-center gap-1.5 mt-3">
            <span className="text-xs text-slate-400 mr-1">热门推荐:</span>
            {['晴天', '海阔天空', '能不能给我一首歌的时间', '后来', '稻香'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setQuery(preset);
                  lyricsApi.searchLyrics(preset).then(res => {
                    setResults(res);
                    setHasSearched(true);
                    if (res.length > 0) {
                      setExpandedId(res[0].id);
                      setSelectedText(res[0].plainLyrics || `${res[0].trackName} - ${res[0].artistName}`);
                    }
                  });
                }}
                className="px-2.5 py-1 text-xs rounded-lg bg-slate-800/80 hover:bg-purple-900/30 text-slate-300 hover:text-purple-300 border border-slate-700/50 transition-all"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {/* Results List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3 custom-scrollbar">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 text-slate-400">
              <Loader2 className="w-8 h-8 text-purple-400 animate-spin mb-3" />
              <p className="text-sm">正在检索多源歌词库与AI清洗提取中...</p>
            </div>
          ) : results.length === 0 ? (
            <div className="text-center py-12">
              <div className="w-12 h-12 rounded-2xl bg-slate-800/50 border border-slate-700/50 flex items-center justify-center mx-auto mb-3 text-slate-500">
                <Music className="w-6 h-6" />
              </div>
              <p className="text-sm font-medium text-slate-300">
                {hasSearched ? '未找到相关歌词，请更换歌词关键词或歌名搜索' : '输入歌词关键词或歌名，即可精准匹配歌词与对话引用'}
              </p>
            </div>
          ) : (
            results.map((item) => {
              const isExpanded = expandedId === item.id;
              const lines = cleanLyricsLines(item.plainLyrics || item.syncedLyrics);

              return (
                <div 
                  key={item.id}
                  className={`rounded-xl border transition-all ${
                    isExpanded 
                      ? 'bg-slate-800/60 border-purple-500/40 shadow-lg shadow-purple-900/10' 
                      : 'bg-slate-900/40 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div 
                    onClick={() => handleToggleExpand(item)}
                    className="flex items-center justify-between p-4 cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="p-2 rounded-lg bg-purple-500/10 text-purple-400 border border-purple-500/20 shrink-0">
                        <Music className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm font-medium text-white truncate flex items-center gap-2">
                          {item.trackName}
                          <span className="text-xs font-normal text-purple-300 bg-purple-950/60 px-2 py-0.5 rounded border border-purple-800/40">
                            {item.artistName}
                          </span>
                        </h4>
                        {item.albumName && (
                          <p className="text-xs text-slate-400 truncate mt-0.5">专辑: {item.albumName}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleQuote(item);
                        }}
                        className="px-2.5 py-1.5 text-xs rounded-lg bg-purple-600/20 hover:bg-purple-600/40 text-purple-300 border border-purple-500/30 flex items-center gap-1 transition-all"
                      >
                        <Quote className="w-3.5 h-3.5" />
                        对戏引用
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSend(item);
                        }}
                        className="px-2.5 py-1.5 text-xs rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium flex items-center gap-1 shadow transition-all"
                      >
                        <Send className="w-3.5 h-3.5" />
                        发送
                      </button>
                      <span className="text-slate-400 p-1">
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </span>
                    </div>
                  </div>

                  {/* Expanded Lyric Lines Body */}
                  {isExpanded && (
                    <div className="px-4 pb-4 border-t border-slate-700/40 pt-3">
                      <div className="bg-slate-950/60 rounded-lg p-3 max-h-48 overflow-y-auto space-y-1 text-xs text-slate-300 custom-scrollbar border border-slate-800">
                        {lines.length > 0 ? (
                          lines.map((line, idx) => (
                            <p 
                              key={idx} 
                              onClick={() => {
                                setSelectedText(line);
                                toast.success(`已选定歌词: "${line}"`);
                              }}
                              className={`px-2 py-1 rounded cursor-pointer hover:bg-purple-500/20 hover:text-purple-200 transition-colors ${
                                selectedText === line ? 'bg-purple-600/30 text-purple-200 font-medium border-l-2 border-purple-400' : ''
                              }`}
                            >
                              {line}
                            </p>
                          ))
                        ) : (
                          <p className="text-slate-500 italic">暂无完整无时间轴歌词</p>
                        )}
                      </div>

                      {/* Selected line action banner */}
                      {selectedText && (
                        <div className="mt-3 p-2.5 rounded-lg bg-purple-950/40 border border-purple-500/30 flex items-center justify-between">
                          <p className="text-xs text-purple-200 truncate pr-2">
                            <span className="text-purple-400 font-medium mr-1">已选歌词:</span>
                            "{selectedText}"
                          </p>
                          <div className="flex gap-1.5 shrink-0">
                            <button
                              onClick={() => handleQuote(item, selectedText)}
                              className="px-2 py-1 text-xs rounded bg-purple-600/30 hover:bg-purple-600/50 text-purple-200 border border-purple-400/30"
                            >
                              以该句对戏
                            </button>
                            <button
                              onClick={() => handleSend(item, selectedText)}
                              className="px-2 py-1 text-xs rounded bg-purple-600 hover:bg-purple-500 text-white"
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

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-800/80 bg-slate-950/50 text-xs text-slate-500 flex items-center justify-between">
          <span>💡 提示：在歌词展开列表中可点击任意单句歌词进行精准引用</span>
          <button
            onClick={onClose}
            className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
