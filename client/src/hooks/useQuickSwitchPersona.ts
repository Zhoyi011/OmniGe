import { useEffect, useCallback } from 'react';
import type { Persona } from '../services/api';
import { roomApi } from '../services/api';

interface UseQuickSwitchPersonaOptions {
  enabled: boolean;
  personas: Persona[];
  currentPersona: Persona | null;
  onSwitch: (persona: Persona) => void;
  shortcutKey?: string;
}

export const useQuickSwitchPersona = ({
  enabled,
  personas,
  currentPersona,
  onSwitch,
  shortcutKey = 'Tab'
}: UseQuickSwitchPersonaOptions) => {
  const canSwitch = enabled && personas.length > 1;

  const getNextPersona = useCallback(() => {
    if (personas.length === 0) return null;
    if (!currentPersona) return personas[0];
    
    const currentIndex = personas.findIndex(p => p._id === currentPersona._id);
    const nextIndex = (currentIndex + 1) % personas.length;
    return personas[nextIndex];
  }, [personas, currentPersona]);

  const getPrevPersona = useCallback(() => {
    if (personas.length === 0) return null;
    if (!currentPersona) return personas[0];
    
    const currentIndex = personas.findIndex(p => p._id === currentPersona._id);
    const prevIndex = (currentIndex - 1 + personas.length) % personas.length;
    return personas[prevIndex];
  }, [personas, currentPersona]);

  // 执行切换（包含 API 调用）
  const performSwitch = useCallback(async (targetPersona: Persona) => {
    if (!targetPersona || targetPersona._id === currentPersona?._id) return;
    
    try {
      await roomApi.setActivePersona(targetPersona._id);
      localStorage.setItem('lastUsedPersonaId', targetPersona._id);
      
      // 触发自定义事件，通知其他组件角色已切换
      window.dispatchEvent(new CustomEvent('personaChanged', { detail: targetPersona }));
      
      // 调用传入的回调
      onSwitch(targetPersona);
    } catch (error) {
      console.error('⌨️ [useQuickSwitchPersona] 切换失败:', error);
    }
  }, [currentPersona, onSwitch]);

  useEffect(() => {
    if (!canSwitch) {
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      // Tab 键切换
      if (e.key === shortcutKey && !e.shiftKey) {
        e.preventDefault();
        const nextPersona = getNextPersona();
        if (nextPersona && nextPersona._id !== currentPersona?._id) {
          performSwitch(nextPersona);
        }
      }
      
      // Shift + Tab 反向切换
      if (e.key === 'Tab' && e.shiftKey) {
        e.preventDefault();
        const prevPersona = getPrevPersona();
        if (prevPersona && prevPersona._id !== currentPersona?._id) {
          performSwitch(prevPersona);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [canSwitch, shortcutKey, getNextPersona, getPrevPersona, currentPersona, performSwitch]);

  return {
    getNextPersona,
    getPrevPersona,
    personaCount: personas.length,
    canSwitch
  };
};