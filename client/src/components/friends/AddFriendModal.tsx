// client/src/components/friends/AddFriendModal.tsx
import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useFriend } from '../../contexts/friendContextShared';
import { useAppData } from '../../contexts/appDataContextShared';
import AvatarFrame from '../common/AvatarFrame';
import { RoleIdentityBadges } from '../common/RoleBadge';
import { X, Search, UserPlus, Clock, Send, Loader2, ArrowLeft, MessageCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { type SearchPersonaResult } from '../../services/friendApi';
import { useI18n } from '../../i18n/i18nContextShared';

export interface AddFriendPersonaOption {
  _id?: string;
  id?: string;
  name?: string;
  displayName?: string;
  avatar?: string;
  status?: string;
  avatarFrame?: string | null;
  equipped?: {
    avatarFrame?: string | null;
  } | null;
}

export interface AddFriendModalProps {
  isOpen: boolean;
  onClose: () => void;
  availablePersonas?: AddFriendPersonaOption[];
}

const AddFriendModal: React.FC<AddFriendModalProps> = ({
  isOpen,
  onClose,
  availablePersonas,
}) => {
  const navigate = useNavigate();
  const { sendRequest, acceptRequest, searchPersonas } = useFriend();
  const { personas: appPersonas, currentPersona } = useAppData();
  const { t } = useI18n();

  const allSourcePersonas = useMemo<AddFriendPersonaOption[]>(() => {
    return availablePersonas && availablePersonas.length > 0 ? availablePersonas : appPersonas || [];
  }, [availablePersonas, appPersonas]);

  const approvedPersonas = useMemo(() => {
    return allSourcePersonas.filter((p) => !p?.status || p.status === 'approved');
  }, [allSourcePersonas]);

  const [searchTerm, setSearchTerm] = useState('');
  const [results, setResults] = useState<SearchPersonaResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [selectedTarget, setSelectedTarget] = useState<SearchPersonaResult | null>(null);
  const [selectedPersona, setSelectedPersona] = useState<AddFriendPersonaOption | null>(null);
  const [step, setStep] = useState<'search' | 'confirm'>('search');

  const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const effectivePersonas = useMemo(() => {
    if (selectedTarget?.category === 'ai' && approvedPersonas.length === 0) {
      return allSourcePersonas;
    }
    return approvedPersonas;
  }, [allSourcePersonas, approvedPersonas, selectedTarget?.category]);

  useEffect(() => {
    if (!isOpen) {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      const t = setTimeout(() => {
        setStep('search');
        setSelectedTarget(null);
        setSelectedPersona(null);
        setMessage('');
        setSearchTerm('');
        setResults([]);
        setSearchError('');
      }, 200);
      return () => clearTimeout(t);
    }
  }, [isOpen]);

  const handleSearch = useCallback(
    async (term: string) => {
      const trimmed = term.trim();
      if (!trimmed) {
        setResults([]);
        setSearchError('');
        return;
      }
      setSearching(true);
      setSearchError('');
      try {
        const data = await searchPersonas(trimmed);
        setResults(data);
      } catch (err: unknown) {
        setSearchError(err instanceof Error ? err.message : '搜索角色失败，请重试');
        setResults([]);
      } finally {
        setSearching(false);
      }
    },
    [searchPersonas]
  );

  const onSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const term = e.target.value;
    setSearchTerm(term);
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
    timeoutRef.current = setTimeout(() => {
      void handleSearch(term);
    }, 350);
  };

  const handleSelectTarget = (persona: SearchPersonaResult) => {
    if (persona.isFriend) {
      onClose();
      navigate(`/private-chat/${persona.id}`);
      return;
    }
    if (persona.requestStatus === 'sent') {
      toast(t('friends.requestSent'));
      return;
    }
    if (persona.requestStatus === 'received') {
      return;
    }

    setSelectedTarget(persona);
    const pool =
      persona.category === 'ai' && approvedPersonas.length === 0
        ? allSourcePersonas
        : approvedPersonas;
    if (pool.length > 0) {
      const preferred =
        (currentPersona &&
          pool.find((p) => String(p._id || p.id) === String(currentPersona._id))) ||
        pool[0];
      setSelectedPersona(preferred);
    } else {
      setSelectedPersona(null);
    }
    setStep('confirm');
  };

  const handleAcceptDirect = async (e: React.MouseEvent, persona: SearchPersonaResult) => {
    e.stopPropagation();
    if (!persona.pendingRequestId || acceptingId) return;
    setAcceptingId(persona.pendingRequestId);
    const ok = await acceptRequest(persona.pendingRequestId);
    setAcceptingId(null);
    if (ok) {
      setResults((prev) =>
        prev.map((item) =>
          item.id === persona.id
            ? { ...item, isFriend: true, requestStatus: null, pendingRequestId: undefined }
            : item
        )
      );
    }
  };

  const handleSend = async () => {
    if (!selectedTarget) return;
    if (!selectedPersona) {
      toast.error(t('friends.noCardWarning'));
      return;
    }

    const toPersonaId = selectedTarget.id;
    const fromPersonaId = String(selectedPersona._id || selectedPersona.id || '');
    setSendingId(toPersonaId);
    const success = await sendRequest(toPersonaId, message.trim() || undefined, fromPersonaId);
    setSendingId(null);

    if (success) {
      setStep('search');
      setSelectedTarget(null);
      setSelectedPersona(null);
      setMessage('');
      setSearchTerm('');
      setResults([]);
      onClose();
    }
  };

  const handleBack = () => {
    setStep('search');
    setSelectedTarget(null);
    setSelectedPersona(null);
    setMessage('');
  };

  if (!isOpen) return null;

  if (step === 'search') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-md sm:max-w-lg h-[82dvh] sm:h-auto sm:max-h-[86dvh] min-h-[360px] flex flex-col bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden"
        >
          <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-sky-500" />
              {t('friends.addTitle')}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              aria-label={t('common.close')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder={t('friends.addSearchPlaceholder')}
                value={searchTerm}
                onChange={onSearchChange}
                className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-sky-500 text-sm"
                autoFocus
              />
              {searching && (
                <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-sky-500" />
              )}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {searchError && (
              <div className="text-center py-8 px-4 text-sm text-rose-500">{searchError}</div>
            )}
            {!searchError && !searchTerm.trim() && (
              <div className="text-center py-10 px-4 text-xs text-slate-400 dark:text-slate-500">
                {t('friends.addSearchEmptyHint')}
              </div>
            )}
            {!searchError && searchTerm.trim().length > 0 && results.length === 0 && !searching && (
              <div className="text-center py-10 px-4 text-sm text-slate-500 dark:text-slate-400">
                {t('friends.addNoResult')}
              </div>
            )}
            {results.map((persona) => {
              const displayName = persona.displayName || persona.name;
              const frameName =
                persona.avatarFrame ||
                (typeof persona.equipped?.avatarFrame === 'object'
                  ? persona.equipped?.avatarFrame?.image || persona.equipped?.avatarFrame?.name || null
                  : persona.equipped?.avatarFrame || null);

              return (
                <div
                  key={persona.id}
                  className="p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition cursor-pointer flex items-center gap-3"
                  onClick={() => handleSelectTarget(persona)}
                >
                  <AvatarFrame avatarUrl={persona.avatar || ''} frameName={frameName} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                        {displayName}
                      </span>
                      <RoleIdentityBadges
                        category={persona.category}
                        roleMode={persona.roleMode}
                        aiOrigin={persona.aiOrigin}
                        instanceNumber={persona.instanceNumber}
                        sameNameNumber={persona.sameNameNumber}
                      />
                      {persona.friendCode && (
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                          {persona.friendCode}
                        </span>
                      )}
                    </div>
                    {persona.signature && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {persona.signature}
                      </p>
                    )}
                  </div>

                  {persona.isFriend && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onClose();
                        navigate(`/private-chat/${persona.id}`);
                      }}
                      className="min-h-[34px] px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60 text-xs font-medium flex items-center gap-1 shrink-0 whitespace-nowrap hover:bg-emerald-100 transition"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      私聊
                    </button>
                  )}
                  {persona.requestStatus === 'sent' && (
                    <span className="text-xs font-medium text-amber-600 dark:text-amber-400 flex items-center gap-1 shrink-0 whitespace-nowrap">
                      <Clock className="w-3.5 h-3.5" />
                      {t('friends.requestSent')}
                    </span>
                  )}
                  {persona.requestStatus === 'received' && (
                    <button
                      type="button"
                      onClick={(e) => handleAcceptDirect(e, persona)}
                      disabled={acceptingId === persona.pendingRequestId}
                      className="min-h-[36px] px-3 rounded-lg bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold shrink-0 whitespace-nowrap disabled:opacity-50"
                    >
                      {acceptingId === persona.pendingRequestId ? t('friends.processing') : t('friends.acceptRequest')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 12 }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md sm:max-w-lg max-h-[90dvh] sm:max-h-[86dvh] flex flex-col bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="p-4 bg-gradient-to-r from-sky-500 to-cyan-500 text-white shrink-0">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleBack}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-white/20 transition"
              aria-label={t('common.back')}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <AvatarFrame
              avatarUrl={selectedTarget?.avatar || ''}
              frameName={selectedTarget?.avatarFrame || null}
              size="md"
            />
            <div className="min-w-0 flex-1">
              <h3 className="font-bold text-base truncate">
                {selectedTarget?.displayName || selectedTarget?.name}
              </h3>
              {selectedTarget?.friendCode && (
                <p className="text-xs text-sky-100 font-mono">
                  {t('friends.friendCodeLabel')} {selectedTarget.friendCode}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {t('friends.chooseCardPrompt')}
            </label>
            {effectivePersonas.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-2.5">
                <p className="text-xs sm:text-sm text-amber-800 dark:text-amber-200 leading-relaxed">
                  {allSourcePersonas.length > 0
                    ? '你当前的角色卡还在审核中，通过审核或前往「角色大厅」领用公开角色后即可向真人玩家发送好友申请。'
                    : t('friends.noCardWarning')}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate('/personas');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold transition"
                >
                  前往角色管理 / 领用角色
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {effectivePersonas.map((persona) => {
                  const pid = String(persona._id || persona.id);
                  const isSelected = String(selectedPersona?._id || selectedPersona?.id) === pid;
                  const displayName = persona.displayName || persona.name;
                  return (
                    <button
                      type="button"
                      key={pid}
                      onClick={() => setSelectedPersona(persona)}
                      className={`min-h-[44px] flex items-center gap-2 px-3 py-1.5 rounded-xl transition ${
                        isSelected
                          ? 'bg-sky-500 text-white shadow-md'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      <AvatarFrame
                        avatarUrl={persona.avatar || ''}
                        frameName={persona.avatarFrame || persona.equipped?.avatarFrame}
                        size="sm"
                      />
                      <span className="text-sm font-medium">{displayName}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {t('friends.requestMsgLabel')}{' '}
              <span className="text-slate-400 font-normal">({t('common.optional')})</span>
            </label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value.slice(0, 100))}
              placeholder={t('friends.requestMsgPlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border-none focus:ring-2 focus:ring-sky-500 resize-none text-sm"
              rows={3}
              maxLength={100}
            />
            <p className="text-right text-xs text-slate-400 mt-1">{message.length}/100</p>
          </div>
        </div>

        <div className="px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] flex gap-3 shrink-0 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={handleBack}
            className="flex-1 min-h-[44px] py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition font-medium text-sm"
          >
            {t('common.back')}
          </button>
          <button
            type="button"
            onClick={handleSend}
            disabled={!selectedPersona || sendingId !== null}
            className="flex-1 min-h-[44px] py-2 rounded-xl font-semibold text-sm transition flex items-center justify-center gap-2 bg-sky-500 hover:bg-sky-600 text-white disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed"
          >
            {sendingId !== null ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {t('friends.sendRequest')}
          </button>
        </div>
      </motion.div>
    </div>
  );
};

export default AddFriendModal;