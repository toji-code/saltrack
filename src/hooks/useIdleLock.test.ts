import { describe, expect, it } from 'vitest';
import { idleTimeoutToMs } from './useIdleLock';

describe('Idle lock timeout conversion', () => {
  it('maps 5m, 15m, 30m, and Never accurately', () => {
    expect(idleTimeoutToMs('5m')).toBe(300_000);
    expect(idleTimeoutToMs('15m')).toBe(900_000);
    expect(idleTimeoutToMs('30m')).toBe(1_800_000);
    expect(idleTimeoutToMs('Never')).toBeNull();
  });
});
