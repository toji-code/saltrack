import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK_SKEW_THRESHOLD_MS, evaluateClockSkew } from './clockSkew';

describe('Clock Skew Guard', () => {
  it('allows normal forward clock progression and empty databases', () => {
    expect(evaluateClockSkew(Date.now(), null).isSkewed).toBe(false);

    const latest = '2026-04-10T12:00:00.000Z';
    const latestMs = Date.parse(latest);
    expect(evaluateClockSkew(latestMs + 10_000, latest).isSkewed).toBe(false);
    // Slight backward drift within 5-minute tolerance is allowed
    expect(evaluateClockSkew(latestMs - DEFAULT_CLOCK_SKEW_THRESHOLD_MS, latest).isSkewed).toBe(false);
  });

  it('blocks when device clock jumps backward by more than 5 minutes', () => {
    const latest = '2026-04-10T12:00:00.000Z';
    const latestMs = Date.parse(latest);
    const tenMinutesBehind = latestMs - 10 * 60_000;

    const status = evaluateClockSkew(tenMinutesBehind, latest);
    expect(status.isSkewed).toBe(true);
    expect(status.deltaMs).toBe(-10 * 60_000);
    expect(status.message).toContain('10 minute(s) behind');
  });
});
