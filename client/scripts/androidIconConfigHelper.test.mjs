// client/scripts/androidIconConfigHelper.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ANDROID_LAUNCHER_BG_COLOR,
  ANDROID_LAUNCHER_DENSITIES,
  FOREGROUND_ICON_CANDIDATES,
  PROTECTED_NOTIFICATION_ICONS,
  buildAdaptiveIconXml,
  buildLauncherBackgroundColorXml,
  buildSolidLauncherBackgroundDrawableXml,
  resolveLauncherIconSourcesForDensity,
  updateIcLauncherBackgroundColorInValuesXml,
} from './androidIconConfigHelper.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDir = path.resolve(__dirname, '..');
const androidIconsDir = path.join(__dirname, 'android-icons');
const publicDir = path.join(clientDir, 'public');

test('Android adaptive icon background color is pure white #FFFFFF', () => {
  assert.equal(ANDROID_LAUNCHER_BG_COLOR, '#FFFFFF');
  const bgXml = buildLauncherBackgroundColorXml();
  assert.match(bgXml, /<color name="ic_launcher_background">#FFFFFF<\/color>/);

  const patched = updateIcLauncherBackgroundColorInValuesXml(
    '<resources><color name="ic_launcher_background">#121212</color></resources>'
  );
  assert.equal(patched.changed, true);
  assert.match(patched.content, /#FFFFFF/);
  assert.doesNotMatch(patched.content, /#121212/);

  const unchanged = updateIcLauncherBackgroundColorInValuesXml(
    '<resources><color name="other_color">#121212</color></resources>'
  );
  assert.equal(unchanged.changed, false);
  assert.match(unchanged.content, /#121212/);
});

test('adaptive icon XML references @color/ic_launcher_background and @mipmap/ic_launcher_foreground', () => {
  const xml = buildAdaptiveIconXml();
  assert.match(xml, /<background android:drawable="@color\/ic_launcher_background"\/>/);
  assert.match(xml, /<foreground android:drawable="@mipmap\/ic_launcher_foreground"\/>/);

  const drawableXml = buildSolidLauncherBackgroundDrawableXml();
  assert.match(drawableXml, /@color\/ic_launcher_background/);
});

test('foreground fallback prioritizes transparent favicon.png over maskable icon', () => {
  assert.equal(FOREGROUND_ICON_CANDIDATES[0], 'icons/favicon.png');
});

test('all Android mipmap densities resolve to existing pre-rendered PNGs with expected dimensions', () => {
  const expectedDims = {
    'mipmap-mdpi': { legacy: 48, fg: 108 },
    'mipmap-hdpi': { legacy: 72, fg: 162 },
    'mipmap-xhdpi': { legacy: 96, fg: 216 },
    'mipmap-xxhdpi': { legacy: 144, fg: 324 },
    'mipmap-xxxhdpi': { legacy: 192, fg: 432 },
  };

  function readPngHeader(filePath) {
    const buf = fs.readFileSync(filePath);
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    return {
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
      colorType: buf.readUInt8(25), // 6 = RGBA, 2 = RGB
    };
  }

  for (const density of ANDROID_LAUNCHER_DENSITIES) {
    const resolved = resolveLauncherIconSourcesForDensity({
      density,
      androidIconsDir,
      publicDir,
    });
    assert.equal(resolved.usedPreRendered, true, `${density} should use pre-rendered PNGs`);
    assert.ok(resolved.launcher && resolved.round && resolved.foreground);

    const legacy = readPngHeader(resolved.launcher);
    const round = readPngHeader(resolved.round);
    const fg = readPngHeader(resolved.foreground);

    assert.equal(legacy.width, expectedDims[density].legacy);
    assert.equal(legacy.height, expectedDims[density].legacy);
    assert.equal(round.width, expectedDims[density].legacy);
    assert.equal(round.height, expectedDims[density].legacy);
    assert.equal(round.colorType, 6, `${density} round icon must keep alpha channel`);
    assert.equal(fg.width, expectedDims[density].fg);
    assert.equal(fg.height, expectedDims[density].fg);
    assert.equal(fg.colorType, 6, `${density} adaptive foreground must be RGBA transparent PNG`);
  }
});

test('protected notification icons remain present and untouched in public/icons', () => {
  for (const name of PROTECTED_NOTIFICATION_ICONS) {
    const iconPath = path.join(publicDir, 'icons', name);
    assert.ok(fs.existsSync(iconPath), `${name} must exist`);
    assert.ok(fs.statSync(iconPath).size > 0, `${name} must be non-empty`);
  }
});
