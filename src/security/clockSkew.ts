/**
 * SalTrack Clock Skew Guard (docs/SCOPE.md Pass 8 & docs/SECURITY.md §4)
 *
 * Offline PCs/phones can suffer reset or backward-shifted system clocks (e.g., dead CMOS battery),
 * corrupting FY assignment, audit timestamps, and breaking TOTP 2FA validation.
 * Compares `Date.now()` against `storage.getLatestStoredTimestamp()`; if the device clock
 * jumps backward by more than 5 minutes, returns a structured blocking warning.
 */

import type { StorageAdapter } from '../storage/adapter';

export const DEFAULT_CLOCK_SKEW_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes

export interface ClockSkewStatus {
  isSkewed: boolean;
  deltaMs: number;
  latestStoredAt: string | null;
  currentDeviceAt: string;
  message: string | null;
}

/** Pure helper comparing device time against the latest stored UTC ISO-8601 timestamp. */
export function evaluateClockSkew(
  nowMs: number,
  latestStoredIso: string | null,
  thresholdMs: number = DEFAULT_CLOCK_SKEW_THRESHOLD_MS,
): ClockSkewStatus {
  const currentDeviceAt = new Date(nowMs).toISOString();

  if (!latestStoredIso) {
    return {
      isSkewed: false,
      deltaMs: 0,
      latestStoredAt: null,
      currentDeviceAt,
      message: null,
    };
  }

  const latestMs = Date.parse(latestStoredIso);
  if (Number.isNaN(latestMs)) {
    return {
      isSkewed: false,
      deltaMs: 0,
      latestStoredAt: latestStoredIso,
      currentDeviceAt,
      message: null,
    };
  }

  const deltaMs = nowMs - latestMs;
  if (deltaMs < -thresholdMs) {
    const minutesBehind = Math.ceil(Math.abs(deltaMs) / 60_000);
    return {
      isSkewed: true,
      deltaMs,
      latestStoredAt: latestStoredIso,
      currentDeviceAt,
      message: `Device clock appears to be ~${minutesBehind} minute(s) behind the latest recorded timestamp (${latestStoredIso}). Fix your system date/time before saving new ledger entries or validating TOTP codes.`,
    };
  }

  return {
    isSkewed: false,
    deltaMs,
    latestStoredAt: latestStoredIso,
    currentDeviceAt,
    message: null,
  };
}

/** Storage-backed Clock Skew Guard invoked before ledger writes or TOTP verification. */
export async function checkClockSkew(
  adapter: StorageAdapter,
  nowMs: number = Date.now(),
  thresholdMs: number = DEFAULT_CLOCK_SKEW_THRESHOLD_MS,
): Promise<ClockSkewStatus> {
  const latestStoredAt = await adapter.getLatestStoredTimestamp();
  return evaluateClockSkew(nowMs, latestStoredAt, thresholdMs);
}
