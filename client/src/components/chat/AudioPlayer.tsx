// client/src/components/chat/AudioPlayer.tsx
import React, { useRef, useState, useEffect } from 'react';
import { motion } from 'framer-motion';

interface AudioPlayerProps {
  audioUrl: string;
  duration: number;
  isOwn?: boolean;
}

const CompactSoundWave: React.FC<{ isPlaying: boolean; isOwn: boolean }> = ({ isPlaying, isOwn }) => {
  const heights = [8, 14, 18, 12, 16, 10, 14, 8];
  
  return (
    <div className="flex items-center gap-[3px] h-5 px-1 flex-shrink-0">
      {heights.map((h, i) => (
        <motion.div
          key={i}
          className={`w-[2.5px] rounded-full ${
            isOwn ? 'bg-white/80' : 'bg-gray-400 dark:bg-gray-500'
          }`}
          animate={
            isPlaying
              ? {
                  height: [6, h, 6],
                  backgroundColor: isOwn ? ['rgba(255,255,255,0.8)', 'rgba(255,255,255,1)', 'rgba(255,255,255,0.8)'] : ['#9ca3af', '#3b82f6', '#9ca3af']
                }
              : {
                  height: 6,
                }
          }
          transition={{
            duration: 1.0,
            repeat: Infinity,
            delay: i * 0.1,
            ease: 'easeInOut',
          }}
          style={{ height: '6px' }}
        />
      ))}
    </div>
  );
};

const AudioPlayer: React.FC<AudioPlayerProps> = ({ audioUrl, duration, isOwn = false }) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(duration);

  // 获取实际时长
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    
    const handleLoadedMetadata = () => {
      if (audio.duration && !isNaN(audio.duration)) {
        setAudioDuration(audio.duration);
      }
    };
    
    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    return () => {
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
    };
  }, [audioUrl]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    
    const handleTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
    };
    
    audio.addEventListener('timeupdate', handleTimeUpdate);
    return () => {
      audio.removeEventListener('timeupdate', handleTimeUpdate);
    };
  }, []);

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!audioRef.current) return;
    
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.play()
        .then(() => setIsPlaying(true))
        .catch(err => console.error('播放失败:', err));
    }
  };

  const displayDuration = Math.round(audioDuration || duration || 0);

  if (!audioUrl) {
    return (
      <div className="flex items-center gap-1.5 py-1 text-xs text-red-500">
        <span>语音地址无效</span>
      </div>
    );
  }

  // 动态宽度算法：随着音频时长增加而变宽，范围限制在 100px - 200px 之间
  const bubbleWidth = Math.min(200, Math.max(100, 80 + displayDuration * 4));

  return (
    <div 
      onClick={togglePlay}
      className="flex items-center justify-between gap-2.5 py-1 px-1 rounded-xl cursor-pointer select-none active:scale-98 transition-all duration-150"
      style={{ width: `${bubbleWidth}px` }}
    >
      <div className="flex items-center gap-2">
        {/* 极简播放按钮 */}
        <button
          onClick={togglePlay}
          className={`w-6 h-6 rounded-full flex items-center justify-center transition flex-shrink-0 ${
            isOwn 
              ? 'bg-white/20 hover:bg-white/30 text-white' 
              : 'bg-blue-50 dark:bg-blue-900/40 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-500'
          }`}
        >
          {isPlaying ? (
            <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24">
              <rect x="5" y="4" width="3" height="16" rx="1" />
              <rect x="13" y="4" width="3" height="16" rx="1" />
            </svg>
          ) : (
            <svg className="w-3 h-3 ml-0.5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </button>

        {/* 动态微型声波 */}
        <CompactSoundWave isPlaying={isPlaying} isOwn={isOwn} />
      </div>

      {/* 极简时长 */}
      <span className={`text-xs font-semibold flex-shrink-0 tabular-nums ${
        isOwn ? 'text-white/90' : 'text-gray-500 dark:text-gray-400'
      }`}>
        {displayDuration}"
      </span>

      {/* 隐藏的 audio 元素 */}
      <audio
        ref={audioRef}
        src={audioUrl}
        preload="metadata"
        onEnded={() => setIsPlaying(false)}
      />
    </div>
  );
};

export default AudioPlayer;
