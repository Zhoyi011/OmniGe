import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CARD_ENTRANCE_EASE,
  CARD_VIEWPORT_CONFIG,
  buildCardEntranceMotion,
  createCardMountMotionProps,
  createCardScrollMotionProps,
  createSubCardMotionProps,
  getCardStaggerDelay,
} from './cardMotion';

test('getCardStaggerDelay clamps negative indices and caps max delay', () => {
  assert.equal(getCardStaggerDelay(-2), 0);
  assert.equal(getCardStaggerDelay(0), 0);
  assert.equal(getCardStaggerDelay(2, 0.06, 0.24), 0.12);
  assert.equal(getCardStaggerDelay(10, 0.06, 0.24), 0.24);
  assert.equal(getCardStaggerDelay(2, 0.05, 0.2, 0.1), 0.2);
});

test('buildCardEntranceMotion uses compositor-only opacity and transform keys', () => {
  const spec = buildCardEntranceMotion({ index: 1, y: 18, scale: 0.96, duration: 0.42 });
  assert.deepEqual(Object.keys(spec.initial).sort(), ['opacity', 'scale', 'y']);
  assert.deepEqual(Object.keys(spec.visible).sort(), ['opacity', 'scale', 'y']);
  assert.equal(spec.initial.opacity, 0);
  assert.equal(spec.visible.opacity, 1);
  assert.ok(spec.initial.scale >= 0.94 && spec.initial.scale < 1);
  assert.equal(spec.visible.scale, 1);
  assert.equal(spec.visible.y, 0);
  assert.equal(spec.delay, 0.06);
});

test('createCardMountMotionProps returns animate state with shared easing curve', () => {
  const props = createCardMountMotionProps({ index: 0 });
  assert.equal(props.animate.opacity, 1);
  assert.equal(props.animate.scale, 1);
  assert.equal(props.animate.y, 0);
  assert.equal(props.transition.ease, CARD_ENTRANCE_EASE);
  assert.ok(props.transition.duration > 0 && props.transition.duration <= 0.5);
});

test('createCardScrollMotionProps uses once viewport trigger with amount some', () => {
  const props = createCardScrollMotionProps({ index: 3 });
  assert.deepEqual(props.viewport, CARD_VIEWPORT_CONFIG);
  assert.equal(props.viewport.once, true);
  assert.equal(props.viewport.amount, 'some');
  assert.equal(props.whileInView.opacity, 1);
  assert.equal(props.whileInView.scale, 1);
  assert.equal(props.transition.delay, 0.18);
});

test('createSubCardMotionProps includes matching exit animation for AnimatePresence', () => {
  const props = createSubCardMotionProps();
  assert.equal(props.exit.opacity, 0);
  assert.equal(props.exit.scale, props.initial.scale);
  assert.ok(props.exit.y > 0);
  assert.ok(props.transition.duration <= 0.35);
});
