import { useState, useEffect, useRef } from 'react';

function isEditableElementFocused(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  if (active.isContentEditable) return true;
  if (active.tagName === 'TEXTAREA') {
    return !(active as HTMLTextAreaElement).readOnly && !(active as HTMLTextAreaElement).disabled;
  }
  if (active.tagName === 'INPUT') {
    const input = active as HTMLInputElement;
    if (input.readOnly || input.disabled) return false;
    const type = (input.type || 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'file', 'hidden', 'color'].includes(type);
  }
  return active.getAttribute('role') === 'textbox';
}

export const useKeyboardHeight = () => {
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const [isIOS] = useState(() =>
    typeof navigator !== 'undefined' ? /iPad|iPhone|iPod/.test(navigator.userAgent) : false
  );
  const openStateRef = useRef(false);

  useEffect(() => {
    let lastVisualHeight = window.visualViewport?.height || window.innerHeight;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const closeKeyboardState = () => {
      if (!openStateRef.current) return;
      openStateRef.current = false;
      setKeyboardHeight(0);
      setIsKeyboardOpen(false);
    };

    const evaluateViewport = () => {
      const visualViewport = window.visualViewport;
      const editableFocused = isEditableElementFocused();

      if (visualViewport) {
        const currentVisualHeight = visualViewport.height;
        const windowHeight = window.innerHeight;
        const diff = windowHeight - currentVisualHeight;

        // 仅当输入框聚焦且视口明显缩小时判定软键盘弹出，避免系统栏/播放器切换误判隐藏悬浮条
        if (diff > 160 && editableFocused) {
          openStateRef.current = true;
          setKeyboardHeight(diff);
          setIsKeyboardOpen(true);
        } else if (diff < 85 || !editableFocused) {
          closeKeyboardState();
        }
      } else {
        const currentHeight = window.innerHeight;
        const heightDiff = lastVisualHeight - currentHeight;

        if (heightDiff > 160 && editableFocused) {
          openStateRef.current = true;
          setKeyboardHeight(heightDiff);
          setIsKeyboardOpen(true);
        } else if ((heightDiff < -100 || !editableFocused) && openStateRef.current) {
          closeKeyboardState();
        }
        lastVisualHeight = currentHeight;
      }
    };

    const handleResize = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(evaluateViewport, 50);
    };

    const handleFocusChange = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (!isEditableElementFocused()) {
          closeKeyboardState();
        } else {
          evaluateViewport();
        }
      }, 90);
    };

    document.addEventListener('focusout', handleFocusChange);
    document.addEventListener('focusin', handleFocusChange);

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', handleResize);
      window.visualViewport.addEventListener('scroll', handleResize);

      return () => {
        document.removeEventListener('focusout', handleFocusChange);
        document.removeEventListener('focusin', handleFocusChange);
        window.visualViewport?.removeEventListener('resize', handleResize);
        window.visualViewport?.removeEventListener('scroll', handleResize);
        if (timer) clearTimeout(timer);
      };
    }

    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('focusout', handleFocusChange);
      document.removeEventListener('focusin', handleFocusChange);
      window.removeEventListener('resize', handleResize);
      if (timer) clearTimeout(timer);
    };
  }, []);

  return { keyboardHeight, isKeyboardOpen, isIOS };
};