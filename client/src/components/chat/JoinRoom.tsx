import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { personaApi } from '../../services/personaApi';
import { mapDbRoom } from '../../services/mappers';
import { supabase } from '../../lib/supabase';
import SmartBackButton from '../common/SmartBackButton';

interface PersonaOption {
  _id: string;
  name: string;
  displayName?: string;
  avatar?: string;
  description: string;
}

const JoinRoom = () => {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const [room, setRoom] = useState<any>(null);
  const [message, setMessage] = useState('');
  const [personas, setPersonas] = useState<PersonaOption[]>([]);
  const [selectedPersona, setSelectedPersona] = useState('');
  const [roomPersonas, setRoomPersonas] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showPersonaSelect, setShowPersonaSelect] = useState(false);

  const loadRoomAndPersonas = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data: roomRow, error: roomErr }, myPersonas] = await Promise.all([
        supabase.from('rooms').select('*').eq('id', roomId).maybeSingle(),
        personaApi.getMyPersonas(),
      ]);
      if (roomErr) throw roomErr;
      if (roomRow) {
        setRoom(mapDbRoom(roomRow as Record<string, any>));
      }

      if (roomId) {
        const { data: members } = await supabase
          .from('room_members')
          .select('persona_id')
          .eq('room_id', roomId)
          .in('status', ['active', 'pending']);
        setRoomPersonas((members || []).map((m: any) => String(m.persona_id || '')).filter(Boolean));
      }

      const approved = myPersonas.filter((p) => p.status === 'approved');
      setPersonas(approved);
      if (approved.length > 0) {
        setSelectedPersona(approved[0]._id);
      }
    } catch (error: any) {
      console.error('加载失败:', error);
      toast.error(error?.message || '加载群组信息失败');
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    void loadRoomAndPersonas();
  }, [loadRoomAndPersonas]);

  const getSelectedPersona = () => personas.find((p) => p._id === selectedPersona);
  const isPersonaInRoom = (personaId: string) => roomPersonas.includes(personaId);

  const handleApply = async () => {
    if (!roomId) return;
    if (!selectedPersona) {
      toast.error('请选择一个角色');
      return;
    }

    if (isPersonaInRoom(selectedPersona)) {
      toast.error('该角色已在群中或正在审核，请勿重复申请');
      return;
    }

    setSubmitting(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error('请先登录');

      const needApproval = Boolean(room?.requireApproval);
      const { error } = await supabase.from('room_members').upsert(
        {
          room_id: roomId,
          user_id: user.id,
          persona_id: selectedPersona,
          role: 'member',
          status: needApproval ? 'pending' : 'active',
          application_message: message.trim(),
        },
        { onConflict: 'room_id,user_id' }
      );
      if (error) throw error;

      toast.success(needApproval ? '入群申请已提交，等待管理员审核' : '已成功加入群组！');
      navigate('/chat');
    } catch (err: any) {
      toast.error(err?.message || '加入群组失败');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 to-sky-50 dark:from-slate-950 dark:to-slate-900 flex items-center justify-center">
        <div className="text-slate-400 dark:text-slate-500">加载中...</div>
      </div>
    );
  }

  const selected = getSelectedPersona();
  const availablePersonas = personas.filter((p) => !isPersonaInRoom(p._id));

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-sky-50 dark:from-slate-950 dark:to-slate-900 p-4">
      <div className="max-w-md mx-auto">
        <SmartBackButton
          fallback="/chat"
          variant="ghost"
          showLabel
          label="返回"
          className="mb-4 -ml-2"
        />

        <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-2xl shadow-xl border border-slate-200/70 dark:border-slate-800 overflow-hidden">
          <div className="h-2 bg-gradient-to-r from-sky-500 to-cyan-500"></div>

          <div className="p-6">
            <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mb-2">申请加入群组</h2>

            <div className="bg-gradient-to-r from-sky-50 to-cyan-50 dark:from-sky-950/40 dark:to-cyan-950/30 border border-sky-100 dark:border-sky-800/40 rounded-xl p-4 mb-6">
              <p className="font-medium text-slate-800 dark:text-slate-100">{room?.name || '未知群组'}</p>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{room?.description || '欢迎加入群聊交流'}</p>
            </div>

            <div className="mb-5">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                选择角色 <span className="text-rose-500">*</span>
              </label>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowPersonaSelect(!showPersonaSelect)}
                  className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 flex items-center justify-between hover:border-sky-400 transition"
                >
                  {selected ? (
                    <div className="flex items-center gap-3 min-w-0">
                      {selected.avatar ? (
                        <img
                          src={selected.avatar}
                          alt={selected.displayName || selected.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-sky-400 to-cyan-500 flex items-center justify-center text-white text-sm font-bold shrink-0">
                          {(selected?.displayName || selected?.name || '?').charAt(0)}
                        </div>
                      )}
                      <div className="text-left min-w-0">
                        <p className="font-medium text-slate-800 dark:text-slate-100 truncate">{selected.displayName || selected.name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">{selected.description}</p>
                      </div>
                    </div>
                  ) : (
                    <span className="text-slate-400 dark:text-slate-500">请选择角色</span>
                  )}
                  <svg className={`w-5 h-5 text-slate-400 transition-transform shrink-0 ${showPersonaSelect ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {showPersonaSelect && (
                  <div className="absolute z-10 mt-1 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg max-h-64 overflow-y-auto">
                    {availablePersonas.length === 0 ? (
                      <div className="p-4 text-center text-slate-500 dark:text-slate-400">
                        所有角色都已加入或待审
                        <button
                          onClick={() => navigate('/persona/create')}
                          className="block mx-auto mt-2 text-sky-500 hover:text-sky-600 font-medium"
                        >
                          创建新角色 →
                        </button>
                      </div>
                    ) : (
                      availablePersonas.map((persona) => {
                        const isInRoom = isPersonaInRoom(persona._id);
                        return (
                          <button
                            key={persona._id}
                            onClick={() => {
                              if (!isInRoom) {
                                setSelectedPersona(persona._id);
                                setShowPersonaSelect(false);
                              }
                            }}
                            disabled={isInRoom}
                            className={`w-full px-4 py-3 flex items-center gap-3 hover:bg-sky-50 dark:hover:bg-slate-800 transition text-left ${
                              selectedPersona === persona._id
                                ? 'bg-sky-50/90 dark:bg-sky-950/40 ring-1 ring-inset ring-sky-300 dark:ring-sky-700'
                                : ''
                            } ${isInRoom ? 'opacity-50 cursor-not-allowed' : ''}`}
                          >
                            {persona.avatar ? (
                              <img
                                src={persona.avatar}
                                alt={persona.displayName || persona.name}
                                referrerPolicy="no-referrer"
                                className="w-10 h-10 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-sky-400 to-cyan-500 flex items-center justify-center text-white font-bold shrink-0">
                                {(persona?.displayName || persona?.name || '?').charAt(0)}
                              </div>
                            )}
                            <div className="flex-1 min-w-0">
                              <p className="font-medium text-slate-800 dark:text-slate-100 truncate">{persona.displayName || persona.name}</p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">{persona.description}</p>
                            </div>
                            {selectedPersona === persona._id && !isInRoom && (
                              <svg className="w-5 h-5 text-sky-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                              </svg>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="mb-6">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                申请加入原因 <span className="text-slate-400">(可选)</span>
              </label>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="说说你为什么想加入这个群组..."
                className="w-full p-3 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent resize-none"
                rows={3}
                maxLength={200}
              />
              <p className="text-xs text-slate-400 mt-1">{message.length}/200</p>
            </div>

            <button
              onClick={handleApply}
              disabled={submitting || !selectedPersona}
              className="w-full bg-gradient-to-r from-sky-500 to-cyan-500 text-white py-3 rounded-xl font-medium hover:from-sky-600 hover:to-cyan-600 transition disabled:opacity-50 shadow-md"
            >
              {submitting ? '提交中...' : '提交申请'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default JoinRoom;