import { useState, useEffect, useRef } from 'react';
import { evaluateKeyboardOpenState } from '../utils/viewportHelpers';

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
    let lastBaselineHeight = window.innerHeight;
    let lastWindowHeight = window.innerHeight;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const closeKeyboardState = () => {
      if (!openStateRef.current) return;
      openStateRef.current = false;
      setKeyboardHeight(0);
      setIsKeyboardOpen(false);
    };

    const evaluateViewport = () => {
      const visualViewport = window.visualViewport;
      const result = evaluateKeyboardOpenState({
        hasVisualViewport: Boolean(visualViewport),
        windowHeight: window.innerHeight,
        visualHeight: visualViewport?.height ?? window.innerHeight,
        lastBaselineHeight,
        lastWindowHeight,
        editableFocused: isEditableElementFocused(),
        wasKeyboardOpen: openStateRef.current,
      });

      lastBaselineHeight = result.nextBaselineHeight;
      lastWindowHeight = result.nextWindowHeight;

      if (result.isKeyboardOpen !== openStateRef.current) {
        openStateRef.current = result.isKeyboardOpen;
        setIsKeyboardOpen(result.isKeyboardOpen);
      }
      setKeyboardHeight((prev) => (prev === result.keyboardHeight ? prev : result.keyboardHeight));
    };

    const handleResize = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(evaluateViewport, 50);
    };

    const handleFocusChange = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (!isEditableElementFocused()) {
          lastBaselineHeight = window.innerHeight;
          lastWindowHeight = window.innerHeight;
          closeKeyboardState();
        } else {
          evaluateViewport();
        }
      }, 90);
    };

    document.addEventListener('focusout', handleFocusChange);
    document.addEventListener('focusin', handleFocusChange);
    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('orientationchange', handleResize, { passive: true });

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', handleResize, { passive: true });
      window.visualViewport.addEventListener('scroll', handleResize, { passive: true });
    }

    return () => {
      document.removeEventListener('focusout', handleFocusChange);
      document.removeEventListener('focusin', handleFocusChange);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('scroll', handleResize);
      if (timer) clearTimeout(timer);
    };
  }, []);

  return { keyboardHeight, isKeyboardOpen, isIOS };
};