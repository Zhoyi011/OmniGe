// ==================== 字体管理 Hook ====================

import { useState, useEffect, useCallback } from 'react';

interface FontInfo {
  name: string;
  displayName: string;
  isLoaded: boolean;
}

export const useFont = () => {
  const [fonts, setFonts] = useState<FontInfo[]>([]);
  const [currentFont, setCurrentFont] = useState<string>('system');

  // 加载可用字体
  useEffect(() => {
    const loadFonts = async () => {
      // 从 localStorage 读取
      const saved = localStorage.getItem('selectedFont');
      if (saved) {
        setCurrentFont(saved);
      }
      
      // 预设字体
      const presetFonts: FontInfo[] = [
        { name: 'system', displayName: '系统默认', isLoaded: true },
        { name: 'default', displayName: '万物阁 圆体', isLoaded: true },
      ];
      
      // 尝试加载 custom fonts 目录的字体
      // 这里需要后端提供字体列表API，或前端预置
      
      setFonts(presetFonts);
    };
    
    loadFonts();
  }, []);

  // 切换字体
  const switchFont = useCallback((fontName: string, fontValue: string) => {
    document.documentElement.style.setProperty('--font-family-base', fontValue);
    document.body.style.fontFamily = fontValue;
    localStorage.setItem('selectedFont', fontName);
    setCurrentFont(fontName);
  }, []);

  // 加载自定义字体
  const loadCustomFont = useCallback(async (fontName: string, fontUrl: string) => {
    try {
      const font = new FontFace(fontName, `url(${fontUrl})`);
      await font.load();
      document.fonts.add(font);
      
      setFonts(prev => [...prev, {
        name: fontName,
        displayName: fontName,
        isLoaded: true
      }]);
      
      return true;
    } catch (error) {
      console.error(`❌ [useFont] 字体加载失败:`, error);
      return false;
    }
  }, []);

  return {
    fonts,
    currentFont,
    switchFont,
    loadCustomFont,
  };
};