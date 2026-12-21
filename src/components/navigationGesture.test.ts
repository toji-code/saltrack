import { describe, expect, it } from 'vitest';
import { computeSelectPlacement } from './ModernSelect';
import {
  GESTURE_COOLDOWN_MS,
  computeGestureProgress,
  isCooldownActive,
  shouldSuppressGestureAtBoundary,
} from './NavigationGestureIndicator';

describe('Navigation gestures & ModernSelect positioning', () => {
  it('suppresses gestures at history boundaries and enforces cooldown', () => {
    expect(shouldSuppressGestureAtBoundary('back', false, true)).toBe(true);
    expect(shouldSuppressGestureAtBoundary('forward', true, false)).toBe(true);
    expect(shouldSuppressGestureAtBoundary('back', true, false)).toBe(false);

    expect(isCooldownActive(1000, 800)).toBe(true);
    expect(isCooldownActive(1000 + GESTURE_COOLDOWN_MS, 1000)).toBe(false);
    expect(computeGestureProgress(0)).toBe(0);
    expect(computeGestureProgress(96)).toBe(1);
    expect(computeGestureProgress(200)).toBe(1.2);
  });

  it('positions ModernSelect downward normally and flips upward near viewport bottom', () => {
    const down = computeSelectPlacement({ top: 100, bottom: 132, left: 20, width: 180 }, 800, 200);
    expect(down.flippedUp).toBe(false);
    expect(down.top).toBe(136);

    const up = computeSelectPlacement({ top: 700, bottom: 732, left: 20, width: 180 }, 800, 200);
    expect(up.flippedUp).toBe(true);
    expect(up.top).toBeLessThan(700);
  });
});
