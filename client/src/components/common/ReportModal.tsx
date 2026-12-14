import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { reportApi, type ReportTargetType } from '../../services/reportApi';

interface ReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetType: ReportTargetType;
  targetId: string;
  targetName: string;
}

export const ReportModal: React.FC<ReportModalProps> = ({
  isOpen,
  onClose,
  targetType,
  targetId,
  targetName,
}) => {
  const [reason, setReason] = useState('垃圾广告');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      toast.error('请提供具体举报描述');
      return;
    }

    setSubmitting(true);
    try {
      await reportApi.createReport({
        targetType,
        targetId,
        targetName,
        reason,
        description: description.trim(),
      });
      toast.success('举报提交成功，管理员将尽快核实处理！');
      setDescription('');
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '提交举报失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  const categories = [
    '垃圾广告',
    '色情低俗',
    '言语辱骂/攻击',
    '政治敏感',
    '侵权/抄袭',
    '恶意引战/刷屏',
    '其他',
  ];

  const typeLabels: Record<string, string> = {
    room: '房间/群组',
    persona: '角色/皮相',
    post: '动态/帖子',
    comment: '评论',
    user: '用户账号',
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center z-[10000] p-4"
      onClick={onClose}
    >
      <div
        className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-sky-100 dark:border-slate-800 rounded-3xl shadow-2xl shadow-sky-900/10 w-full max-w-md overflow-hidden transform transition-all text-slate-800 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-red-500 to-rose-600 px-6 py-5 flex items-center justify-between text-white">
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
            <h3 className="font-bold text-lg">举报不良内容</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white transition-colors p-1 hover:bg-white/10 rounded-full cursor-pointer"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4">
          <div className="bg-red-50 dark:bg-red-950/20 rounded-2xl p-4 border border-red-100 dark:border-red-900/30">
            <p className="text-xs text-red-500 dark:text-red-400 font-medium">
              您正在举报的{typeLabels[targetType] || '目标'}:
            </p>
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-200 mt-0.5 truncate">
              {targetName}
            </p>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-1">ID: {targetId}</p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 mb-2 uppercase tracking-wider">
              选择举报原因
            </label>
            <div className="grid grid-cols-2 gap-2">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setReason(cat)}
                  className={`px-3 py-2 min-h-[38px] rounded-xl text-xs font-medium border text-center transition-all ${
                    reason === cat
                      ? 'bg-red-500 border-red-500 text-white shadow-sm'
                      : 'border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1 uppercase tracking-wider">
              具体描述
            </label>
            <textarea
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="请详细描述该违规行为或情况，以便管理员核实处理..."
              className="w-full px-4 py-3 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 text-sm text-gray-800 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent transition-all resize-none"
            />
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[44px] py-3 px-4 border border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-300 rounded-2xl text-sm font-semibold hover:bg-gray-50 dark:hover:bg-gray-800 transition-all"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 min-h-[44px] py-3 px-4 bg-gradient-to-r from-red-500 to-rose-600 text-white rounded-2xl text-sm font-semibold shadow-lg hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {submitting ? (
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                '提交举报'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
