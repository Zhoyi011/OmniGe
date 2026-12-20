import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPermissionGuideCopy,
  normalizePermissionState,
  shouldOpenSystemSettingsAfterAttempt,
  shouldShowStartupNotificationPrompt,
} from './permissionHelpers.ts';

test('normalizePermissionState normalizes native and browser states accurately', () => {
  assert.equal(normalizePermissionState('granted'), 'granted');
  assert.equal(normalizePermissionState(' GRANTED '), 'granted');
  assert.equal(normalizePermissionState('denied'), 'denied');
  assert.equal(normalizePermissionState('blocked'), 'denied');
  assert.equal(normalizePermissionState('default'), 'prompt');
  assert.equal(normalizePermissionState('prompt-with-rationale'), 'prompt');
  assert.equal(normalizePermissionState('unavailable'), 'unsupported');
  assert.equal(normalizePermissionState('unsupported'), 'unsupported');
  assert.equal(normalizePermissionState(undefined), 'prompt');
  assert.equal(normalizePermissionState('unknown-value'), 'prompt');
});

test('shouldOpenSystemSettingsAfterAttempt only allows OS jump on capacitor native when not granted', () => {
  assert.equal(
    shouldOpenSystemSettingsAfterAttempt({
      platform: 'capacitor',
      state: 'denied',
      permanentlyDenied: true,
    }),
    true
  );
  assert.equal(
    shouldOpenSystemSettingsAfterAttempt({
      platform: 'capacitor',
      state: 'prompt',
      permanentlyDenied: false,
      nativeRequestFailed: true,
    }),
    true
  );
  assert.equal(
    shouldOpenSystemSettingsAfterAttempt({
      platform: 'capacitor',
      state: 'granted',
      permanentlyDenied: false,
    }),
    false
  );
  assert.equal(
    shouldOpenSystemSettingsAfterAttempt({
      platform: 'web',
      state: 'denied',
      permanentlyDenied: true,
    }),
    false
  );
  assert.equal(
    shouldOpenSystemSettingsAfterAttempt({
      platform: 'tauri',
      state: 'denied',
      permanentlyDenied: true,
    }),
    false
  );
});

test('shouldShowStartupNotificationPrompt enforces granted, neverRemind, and session dismissal rules', () => {
  assert.equal(
    shouldShowStartupNotificationPrompt({
      state: 'granted',
      neverRemind: false,
      dismissedThisSession: false,
    }),
    false
  );
  assert.equal(
    shouldShowStartupNotificationPrompt({
      state: 'unsupported',
      neverRemind: false,
      dismissedThisSession: false,
    }),
    false
  );
  assert.equal(
    shouldShowStartupNotificationPrompt({
      state: 'prompt',
      neverRemind: true,
      dismissedThisSession: false,
    }),
    false
  );
  assert.equal(
    shouldShowStartupNotificationPrompt({
      state: 'denied',
      neverRemind: false,
      dismissedThisSession: true,
    }),
    false
  );
  assert.equal(
    shouldShowStartupNotificationPrompt({
      state: 'prompt',
      neverRemind: false,
      dismissedThisSession: false,
    }),
    true
  );
  assert.equal(
    shouldShowStartupNotificationPrompt({
      state: 'denied',
      neverRemind: false,
      dismissedThisSession: false,
    }),
    true
  );
});

test('getPermissionGuideCopy returns platform-appropriate guidance without OS jump on web/tauri', () => {
  const nativeCamera = getPermissionGuideCopy('camera', 'capacitor');
  assert.equal(nativeCamera.canOpenSettings, true);
  assert.match(nativeCamera.hint, /系统设置/);

  const webCamera = getPermissionGuideCopy('camera', 'web');
  assert.equal(webCamera.canOpenSettings, false);
  assert.match(webCamera.hint, /地址栏/);

  const tauriNotif = getPermissionGuideCopy('notifications', 'tauri');
  assert.equal(tauriNotif.canOpenSettings, false);
  assert.match(tauriNotif.title, /通知权限/);
});
