// client/src/utils/viewportHelpers.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveViewportSize,
  computeViewportBreakpoints,
  evaluateKeyboardOpenState,
  resolveMobileChatWindowSync,
  shouldHideMobileBottomNav,
} from './viewportHelpers';

test('resolveViewportSize keeps previous positive size on transient zero resize frame', () => {
  const prev = { width: 1280, height: 720 };
  assert.deepEqual(
    resolveViewportSize({ innerWidth: 0, innerHeight: 0, visualHeight: 0 }, prev),
    { width: 1280, height: 720 }
  );
  assert.deepEqual(
    resolveViewportSize({ innerWidth: 412, innerHeight: 915, visualHeight: 860 }, prev),
    { width: 412, height: 860 }
  );
});

test('computeViewportBreakpoints handles mobile, tablet, desktop and zero fallback', () => {
  assert.deepEqual(computeViewportBreakpoints(0), {
    isMobile: false,
    isTablet: false,
    isDesktop: true,
  });
  assert.deepEqual(computeViewportBreakpoints(420), {
    isMobile: true,
    isTablet: false,
    isDesktop: false,
  });
  assert.deepEqual(computeViewportBreakpoints(800), {
    isMobile: false,
    isTablet: true,
    isDesktop: false,
  });
  assert.deepEqual(computeViewportBreakpoints(1200), {
    isMobile: false,
    isTablet: false,
    isDesktop: true,
  });
});

test('evaluateKeyboardOpenState avoids false positive during fullscreen shrink with visualViewport', () => {
  const res = evaluateKeyboardOpenState({
    hasVisualViewport: true,
    windowHeight: 620,
    visualHeight: 620,
    lastBaselineHeight: 1080,
    lastWindowHeight: 1080,
    editableFocused: true,
    wasKeyboardOpen: false,
  });
  assert.equal(res.isKeyboardOpen, false);
  assert.equal(res.keyboardHeight, 0);
  assert.equal(res.nextWindowHeight, 620);
});

test('evaluateKeyboardOpenState detects real soft keyboard when focused and visualViewport shrinks', () => {
  const res = evaluateKeyboardOpenState({
    hasVisualViewport: true,
    windowHeight: 840,
    visualHeight: 540,
    lastBaselineHeight: 840,
    lastWindowHeight: 840,
    editableFocused: true,
    wasKeyboardOpen: false,
  });
  assert.equal(res.isKeyboardOpen, true);
  assert.equal(res.keyboardHeight, 300);
});

test('evaluateKeyboardOpenState resets keyboard state immediately when input blurs', () => {
  const res = evaluateKeyboardOpenState({
    hasVisualViewport: true,
    windowHeight: 840,
    visualHeight: 540,
    lastBaselineHeight: 840,
    lastWindowHeight: 840,
    editableFocused: false,
    wasKeyboardOpen: true,
  });
  assert.equal(res.isKeyboardOpen, false);
  assert.equal(res.keyboardHeight, 0);
});

test('resolveMobileChatWindowSync keeps active room open when shrinking from desktop to mobile', () => {
  assert.equal(
    resolveMobileChatWindowSync({
      isMobile: true,
      showChatWindow: false,
      roomId: 'room-123',
      tabParam: null,
      hasSelectedRoom: true,
      hasSelectedPrivateChat: false,
      showUserList: false,
    }),
    true
  );
});

test('resolveMobileChatWindowSync collapses dead-end empty chat window back to list on /chat', () => {
  assert.equal(
    resolveMobileChatWindowSync({
      isMobile: true,
      showChatWindow: true,
      tabParam: null,
      hasSelectedRoom: false,
      hasSelectedPrivateChat: false,
      showUserList: false,
    }),
    false
  );
  assert.equal(
    resolveMobileChatWindowSync({
      isMobile: true,
      showChatWindow: true,
      tabParam: 'private',
      hasSelectedRoom: false,
      hasSelectedPrivateChat: false,
      showUserList: true,
    }),
    false
  );
});

test('shouldHideMobileBottomNav does not hide nav when mobile state is stuck empty', () => {
  assert.equal(
    shouldHideMobileBottomNav({
      showChatWindow: true,
      hasSelectedRoom: false,
      hasSelectedPrivateChat: false,
      showUserList: false,
    }),
    false
  );
  assert.equal(
    shouldHideMobileBottomNav({
      showChatWindow: true,
      roomId: 'room-1',
      hasSelectedRoom: true,
      hasSelectedPrivateChat: false,
      showUserList: false,
    }),
    true
  );
});
