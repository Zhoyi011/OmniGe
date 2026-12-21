import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MAINTENANCE_CONFIG,
  computeMaintenanceCountdown,
  format24HourDateTime,
  hasValidMaintenanceBypass,
  isLandingPageRoute,
  normalizeMaintenanceConfig,
  normalizeMaintenanceRole,
  shouldBlockForMaintenance,
} from './maintenanceHelpers.ts';

describe('maintenanceHelpers', () => {
  it('normalizes legacy exemptAdmin and new allow_admin_during_maintenance fields', () => {
    const legacyFalse = normalizeMaintenanceConfig({
      enabled: true,
      message: '维护升级中',
      exemptAdmin: false,
    });
    assert.equal(legacyFalse.enabled, true);
    assert.equal(legacyFalse.allow_admin_during_maintenance, false);
    assert.equal(legacyFalse.message, '维护升级中');

    const newOverridesLegacy = normalizeMaintenanceConfig({
      enabled: true,
      exemptAdmin: true,
      allow_admin_during_maintenance: false,
      estimatedEnd: '2026-12-25T10:30:00.000Z',
    });
    assert.equal(newOverridesLegacy.allow_admin_during_maintenance, false);
    assert.equal(newOverridesLegacy.estimatedEnd, '2026-12-25T10:30:00.000Z');

    const empty = normalizeMaintenanceConfig(null);
    assert.deepEqual(empty, DEFAULT_MAINTENANCE_CONFIG);
  });

  it('allows landing pages regardless of maintenance mode', () => {
    assert.equal(isLandingPageRoute('/'), true);
    assert.equal(isLandingPageRoute('/?portal=1'), true);
    assert.equal(isLandingPageRoute('/privacy'), true);
    assert.equal(isLandingPageRoute('/terms'), true);
    assert.equal(isLandingPageRoute('/download'), true);
    assert.equal(isLandingPageRoute('/app/download'), true);
    assert.equal(isLandingPageRoute('/chat'), false);
    assert.equal(isLandingPageRoute('/login'), false);
    assert.equal(isLandingPageRoute('/register'), false);
    assert.equal(isLandingPageRoute('/admin/dashboard'), false);
    assert.equal(isLandingPageRoute('/voice-room/abc'), false);
    assert.equal(isLandingPageRoute('/music-pavilion/xyz'), false);
  });

  it('enforces strict role hierarchy when maintenance mode is enabled', () => {
    const maintAdminAllowed = normalizeMaintenanceConfig({
      enabled: true,
      allow_admin_during_maintenance: true,
    });
    const maintAdminBlocked = normalizeMaintenanceConfig({
      enabled: true,
      allow_admin_during_maintenance: false,
    });

    assert.equal(normalizeMaintenanceRole('superadmin', true), 'super_admin');
    assert.equal(normalizeMaintenanceRole('owner', false), 'guest');

    // owner / super_admin always allowed
    for (const cfg of [maintAdminAllowed, maintAdminBlocked]) {
      assert.equal(
        shouldBlockForMaintenance({
          pathname: '/admin/dashboard',
          config: cfg,
          role: 'owner',
          isAuthenticated: true,
          bypassValid: false,
        }).blocked,
        false
      );
      assert.equal(
        shouldBlockForMaintenance({
          pathname: '/chat',
          config: cfg,
          role: 'super_admin',
          isAuthenticated: true,
          bypassValid: false,
        }).blocked,
        false
      );
      assert.equal(
        shouldBlockForMaintenance({
          pathname: '/chat',
          config: cfg,
          role: 'superadmin',
          isAuthenticated: true,
          bypassValid: false,
        }).blocked,
        false
      );
    }

    // admin respects toggle
    assert.equal(
      shouldBlockForMaintenance({
        pathname: '/admin/dashboard',
        config: maintAdminAllowed,
        role: 'admin',
        isAuthenticated: true,
        bypassValid: false,
      }).blocked,
      false
    );
    const adminBlockedResult = shouldBlockForMaintenance({
      pathname: '/admin/dashboard',
      config: maintAdminBlocked,
      role: 'admin',
      isAuthenticated: true,
      bypassValid: false,
    });
    assert.equal(adminBlockedResult.blocked, true);
    assert.equal(adminBlockedResult.reason, 'admin_disallowed');

    // normal user & guest blocked on non-landing routes (including /login & /register)
    assert.deepEqual(
      shouldBlockForMaintenance({
        pathname: '/login',
        config: maintAdminAllowed,
        role: null,
        isAuthenticated: false,
        bypassValid: false,
      }),
      { blocked: true, reason: 'guest' }
    );
    assert.deepEqual(
      shouldBlockForMaintenance({
        pathname: '/register',
        config: maintAdminAllowed,
        role: 'user',
        isAuthenticated: true,
        bypassValid: false,
      }),
      { blocked: true, reason: 'user' }
    );

    // 24h passcode bypass allows access
    assert.equal(
      shouldBlockForMaintenance({
        pathname: '/chat',
        config: maintAdminBlocked,
        role: 'user',
        isAuthenticated: true,
        bypassValid: true,
      }).blocked,
      false
    );

    // Landing page always allowed even for guests
    assert.equal(
      shouldBlockForMaintenance({
        pathname: '/',
        config: maintAdminBlocked,
        role: null,
        isAuthenticated: false,
        bypassValid: false,
      }).blocked,
      false
    );
  });

  it('validates 24h bypass expiry timestamp', () => {
    const now = 1_700_000_000_000;
    assert.equal(hasValidMaintenanceBypass(String(now + 1000), now), true);
    assert.equal(hasValidMaintenanceBypass(String(now - 1000), now), false);
    assert.equal(hasValidMaintenanceBypass('invalid', now), false);
    assert.equal(hasValidMaintenanceBypass(null, now), false);
  });

  it('computes countdown and formats 24h datetime safely', () => {
    const now = Date.parse('2026-12-21T00:00:00.000Z');
    const target = new Date(now + ((1 * 24 + 2) * 3600 + 3 * 60 + 4) * 1000).toISOString();
    const cd = computeMaintenanceCountdown(target, now);
    assert.deepEqual(cd, {
      days: 1,
      hours: 2,
      minutes: 3,
      seconds: 4,
      totalMs: ((1 * 24 + 2) * 3600 + 3 * 60 + 4) * 1000,
    });
    assert.equal(computeMaintenanceCountdown(new Date(now - 1).toISOString(), now), null);
    assert.match(format24HourDateTime(target), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    assert.equal(format24HourDateTime('not-a-date'), '');
  });
});
