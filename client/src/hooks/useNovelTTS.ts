// client/src/hooks/useNovelTTS.ts
import { useState, useEffect, useRef, useCallback } from 'react';

export interface UseNovelTTSProps {
  paragraphs: string[];
  chapterTitle?: string;
  onParagraphChange?: (index: number) => void;
}

export const useNovelTTS = ({ paragraphs, chapterTitle, onParagraphChange }: UseNovelTTSProps) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [currentParagraphIndex, setCurrentParagraphIndex] = useState(-1);
  
  // Speed (rate): 0.5 to 2.0
  const [rate, setRate] = useState<number>(() => {
    const saved = localStorage.getItem('moxiangge_tts_rate');
    return saved ? parseFloat(saved) : 1.0;
  });
  
  // Pitch: 0.5 to 2.0
  const [pitch, setPitch] = useState<number>(() => {
    const saved = localStorage.getItem('moxiangge_tts_pitch');
    return saved ? parseFloat(saved) : 1.0;
  });

  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoice, setSelectedVoice] = useState<SpeechSynthesisVoice | null>(null);

  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const paragraphsRef = useRef<string[]>(paragraphs);
  const rateRef = useRef(rate);
  const pitchRef = useRef(pitch);
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);

  // Keep refs in sync to prevent stale closure issues in callbacks
  useEffect(() => {
    paragraphsRef.current = paragraphs;
  }, [paragraphs]);

  useEffect(() => {
    rateRef.current = rate;
    localStorage.setItem('moxiangge_tts_rate', String(rate));
  }, [rate]);

  useEffect(() => {
    pitchRef.current = pitch;
    localStorage.setItem('moxiangge_tts_pitch', String(pitch));
  }, [pitch]);

  useEffect(() => {
    voiceRef.current = selectedVoice;
    if (selectedVoice) {
      localStorage.setItem('moxiangge_tts_voice_name', selectedVoice.name);
    }
  }, [selectedVoice]);

  // Load available voices
  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;

    const loadVoices = () => {
      const allVoices = window.speechSynthesis.getVoices();
      
      // Filter for Chinese voices first, then fall back to all if needed
      // Prioritize Mainland China (zh-CN, zh_CN) for Mandarin
      const zhVoices = allVoices.filter(v => 
        v.lang.toLowerCase().includes('zh') || 
        v.lang.toLowerCase().includes('cmn') || 
        v.lang.toLowerCase().includes('wuu')
      );
      
      // Sort Chinese voices so zh-CN/zh-cmn-Hans-CN Mandarin is preferred over zh-HK/zh-TW
      const sortedZhVoices = [...zhVoices].sort((a, b) => {
        const aLang = a.lang.toLowerCase();
        const bLang = b.lang.toLowerCase();
        const aIsCn = aLang.includes('cn') || aLang.includes('hans');
        const bIsCn = bLang.includes('cn') || bLang.includes('hans');
        if (aIsCn && !bIsCn) return -1;
        if (!aIsCn && bIsCn) return 1;
        return 0;
      });

      setAvailableVoices(sortedZhVoices.length > 0 ? sortedZhVoices : allVoices);
      
      // Restore saved voice or select default
      const savedVoiceName = localStorage.getItem('moxiangge_tts_voice_name');
      if (savedVoiceName) {
        const found = allVoices.find(v => v.name === savedVoiceName);
        if (found) {
          setSelectedVoice(found);
          return;
        }
      }

      // Auto-select a Chinese voice if available
      if (sortedZhVoices.length > 0) {
        // Try to find a default or premium zh-CN voice first
        const defaultZh = sortedZhVoices.find(v => v.lang.toLowerCase().includes('cn') && v.default) || 
                          sortedZhVoices.find(v => v.lang.toLowerCase().includes('cn')) || 
                          sortedZhVoices[0];
        setSelectedVoice(defaultZh);
      } else if (allVoices.length > 0) {
        setSelectedVoice(allVoices[0]);
      }
    };

    loadVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }, []);

  const stop = useCallback(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    
    activeUtteranceRef.current = null;
    window.speechSynthesis.cancel();
    setIsPlaying(false);
    setIsPaused(false);
    setCurrentParagraphIndex(-1);
    if (onParagraphChange) onParagraphChange(-1);
  }, [onParagraphChange]);

  const speakParagraph = useCallback((index: number) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;

    // Clear any active speech first
    window.speechSynthesis.cancel();

    const currentParagraphs = paragraphsRef.current;
    if (index < 0 || index >= currentParagraphs.length) {
      stop();
      return;
    }

    setCurrentParagraphIndex(index);
    if (onParagraphChange) onParagraphChange(index);
    setIsPlaying(true);
    setIsPaused(false);

    const text = currentParagraphs[index].trim();
    
    // If the paragraph is empty, skip to next one
    if (!text) {
      // Small timeout to prevent call stack overflow
      setTimeout(() => {
        if (activeUtteranceRef.current) {
          speakParagraph(index + 1);
        }
      }, 50);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    
    if (voiceRef.current) {
      utterance.voice = voiceRef.current;
    }
    utterance.rate = rateRef.current;
    utterance.pitch = pitchRef.current;

    utterance.onend = () => {
      // Ensure we only advance if this utterance is indeed the active one
      if (activeUtteranceRef.current === utterance) {
        if (index + 1 < currentParagraphs.length) {
          speakParagraph(index + 1);
        } else {
          stop();
        }
      }
    };

    utterance.onerror = (e) => {
      // Ignore 'interrupted' errors since they occur when we cancel manually
      if (e.error !== 'interrupted' && activeUtteranceRef.current === utterance) {
        console.error('SpeechSynthesis error:', e);
        stop();
      }
    };

    activeUtteranceRef.current = utterance;
    window.speechSynthesis.speak(utterance);
  }, [stop, onParagraphChange]);

  const startReading = useCallback((startIndex = 0) => {
    speakParagraph(startIndex);
  }, [speakParagraph]);

  const pause = useCallback(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.pause();
    setIsPaused(true);
  }, []);

  const resume = useCallback(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.resume();
    setIsPaused(false);
  }, []);

  const next = useCallback(() => {
    if (currentParagraphIndex < paragraphsRef.current.length - 1) {
      speakParagraph(currentParagraphIndex + 1);
    } else {
      stop();
    }
  }, [currentParagraphIndex, speakParagraph, stop]);

  const previous = useCallback(() => {
    if (currentParagraphIndex > 0) {
      speakParagraph(currentParagraphIndex - 1);
    }
  }, [currentParagraphIndex, speakParagraph]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  return {
    isPlaying,
    isPaused,
    currentParagraphIndex,
    rate,
    setRate,
    pitch,
    setPitch,
    availableVoices,
    selectedVoice,
    setSelectedVoice,
    startReading,
    pause,
    resume,
    stop,
    next,
    previous,
    speakParagraph,
  };
};
