// client/src/components/onboarding/OnboardingProfile.tsx
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import BirthdayPicker from '../common/BirthdayPicker';
import { formatLocalDateISO } from '../../utils/zodiacHelpers';
import { useI18n } from '../../i18n/i18nContextShared';
import { checkUsernameAvailability } from '../../lib/supabase';
import { filterUsernameInput, validateUsername } from '../../utils/usernameHelpers';

interface OnboardingProfileProps {
  onComplete: (data: { username: string; displayName: string; birthday: string | null }) => void;
}

const OnboardingProfile: React.FC<OnboardingProfileProps> = ({ onComplete }) => {
  const { t } = useI18n();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [birthday, setBirthday] = useState<Date | null>(null);
  const [loading, setLoading] = useState(false);
  const [usernameError, setUsernameError] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const checkTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (checkTimerRef.current !== null) {
        window.clearTimeout(checkTimerRef.current);
      }
    };
  }, []);

  const handleUsernameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const filtered = filterUsernameInput(e.target.value);
    const nextValue = filtered.sanitized;
    setUsername(nextValue);

    if (checkTimerRef.current !== null) {
      window.clearTimeout(checkTimerRef.current);
      checkTimerRef.current = null;
    }

    if (filtered.hasInvalid) {
      setUsernameError(filtered.reason || '仅允许英文字母、数字及 . _ - 符号');
      setUsernameStatus('idle');
      return;
    }

    const validation = validateUsername(nextValue);
    if (!validation.valid) {
      setUsernameError(nextValue ? validation.error || '' : '');
      setUsernameStatus('idle');
      return;
    }

    setUsernameError('');
    setUsernameStatus('checking');
    checkTimerRef.current = window.setTimeout(() => {
      void checkUsernameAvailability(nextValue).then((res) => {
        if (!res.valid || (!res.checkSkipped && !res.available)) {
          setUsernameStatus('taken');
          setUsernameError(res.error || '该用户名已被占用，请更换其他用户名');
          return;
        }
        setUsernameStatus(res.checkSkipped ? 'idle' : 'available');
        setUsernameError('');
      });
    }, 350);
  };

  const handleSubmit = async () => {
    const validation = validateUsername(username);
    if (!validation.valid) {
      const msg = validation.error || '请填写合法的用户名';
      setUsernameError(msg);
      toast.error(msg);
      return;
    }
    if (usernameStatus === 'taken') {
      toast.error(usernameError || '该用户名已被占用，请更换其他用户名');
      return;
    }

    setLoading(true);
    try {
      const availability = await checkUsernameAvailability(username);
      if (!availability.valid || (!availability.checkSkipped && !availability.available)) {
        const msg = availability.error || '该用户名已被占用，请更换其他用户名';
        setUsernameStatus('taken');
        setUsernameError(msg);
        toast.error(msg);
        return;
      }
      toast.success(t('common.success', '信息保存成功！'));
      onComplete({
        username: username.trim(),
        displayName: displayName.trim(),
        birthday: birthday ? formatLocalDateISO(birthday) : null,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-purple-600 via-pink-500 to-orange-400 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md"
      >
        <div className="bg-white/10 backdrop-blur-xl rounded-2xl shadow-2xl border border-white/20 overflow-hidden">
          {/* 头部 */}
          <div className="bg-gradient-to-r from-purple-500 to-pink-500 px-6 py-4">
            <h1 className="text-xl font-bold text-white text-center">
              ✨ 欢迎来到 万物阁 ✨
            </h1>
            <p className="text-white/80 text-sm text-center mt-1">
              让我们先认识一下你
            </p>
          </div>
          
          {/* 表单 */}
          <div className="p-6 space-y-5">
            {/* 用户名（用于登录与唯一标识） */}
            <div>
              <label className="block text-sm font-medium text-white mb-1">
                用户名 <span className="text-red-300">*</span>
                <span className="text-white/60 text-xs ml-2">（3-20 位字母、数字或 . _ -）</span>
              </label>
              <input
                type="text"
                value={username}
                onChange={handleUsernameChange}
                placeholder="例如：star_rider.01"
                maxLength={20}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className={`w-full px-4 py-2.5 rounded-xl bg-white/20 border ${
                  usernameError
                    ? 'border-red-400'
                    : usernameStatus === 'available'
                    ? 'border-emerald-300'
                    : 'border-white/30'
                } text-white placeholder-white/50 focus:outline-none focus:ring-2 focus:ring-white/50 transition`}
                autoComplete="username"
              />
              {usernameError && (
                <p className="text-xs text-red-200 mt-1">{usernameError}</p>
              )}
              {!usernameError && usernameStatus === 'checking' && (
                <p className="text-xs text-white/70 mt-1">检查用户名是否可用...</p>
              )}
              {!usernameError && usernameStatus === 'available' && (
                <p className="text-xs text-emerald-200 mt-1">该用户名可以使用</p>
              )}
            </div>
            
            {/* 昵称（可选） */}
            <div>
              <label className="block text-sm font-medium text-white mb-1">
                昵称 <span className="text-white/60 text-xs">（可选，支持中文与个性符号）</span>
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="给自己取个昵称吧"
                className="w-full px-4 py-2.5 rounded-xl bg-white/20 border border-white/30 text-white placeholder-white/50 focus:outline-none focus:ring-2 focus:ring-white/50 transition"
              />
            </div>
            
            {/* 生日 */}
            <div>
              <label className="block text-sm font-medium text-white mb-1">
                {t('onboarding.birthdayLabel', '生日')}{' '}
                <span className="text-white/60 text-xs">{t('onboarding.birthdayOptional', '（可选，用于星座展示）')}</span>
              </label>
              <BirthdayPicker
                value={birthday}
                onChange={(_iso, d) => setBirthday(d)}
                placeholder={t('birthday.placeholder', '选择你的生日')}
                triggerVariant="translucent"
              />
            </div>
            
            {/* 下一步按钮 */}
            <motion.button
              whileTap={{ scale: 0.98 }}
              onClick={handleSubmit}
              disabled={loading || !!usernameError || usernameStatus === 'checking' || usernameStatus === 'taken' || username.length < 3}
              className="w-full py-3 mt-4 bg-gradient-to-r from-purple-500 to-pink-500 text-white font-semibold rounded-xl hover:from-purple-600 hover:to-pink-600 transition disabled:opacity-50 disabled:cursor-not-allowed shadow-lg"
            >
              {loading ? '保存中...' : '🎉 开始旅程 →'}
            </motion.button>
          </div>
          
          {/* 提示 */}
          <div className="bg-white/5 px-6 py-3">
            <p className="text-white/60 text-xs text-center">
              用户名将作为你的唯一登录标识（不区分大小写），后续可在设置中修改
            </p>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default OnboardingProfile;