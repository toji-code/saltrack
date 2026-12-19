/**
 * SalTrack Multi-Currency FX Conversion & Consolidated Reporting Engine
 *
 * Implements (docs/SCOPE.md Pass 4):
 * - STRICTLY uses `bigint` minor units and fixed-point `exchange_rate_e6` (×1,000,000).
 * - ZERO raw IEEE-754 floats for money or exchange-rate multiplication.
 * - Locked Historical Immutability: Consolidated reports convert each `WorkLog` / `LedgerEntry`
 *   using the transaction's own snapshotted `exchange_rate_e6` so historical net pay and reports
 *   never shift when forward/live exchange rates are updated.
 */

import {
  FX_SCALE_FACTOR,
  applyExchangeRate,
  deserializeMinor,
  type MinorUnits,
} from './money';
import type { LedgerEntry, WorkLog } from './types';

export const FORWARD_FX_SETTINGS_KEY = 'forward_exchange_rates_e6';

/** Currency ISO code (uppercase) -> serialized fixed-point `exchange_rate_e6` integer string. */
export type ForwardFxRateMap = Record<string, string>;

export const DEFAULT_FORWARD_FX_RATES_E6: ForwardFxRateMap = {
  INR: '1000000',
  USD: '83500000',
  EUR: '90500000',
  AED: '22730000',
  GBP: '106000000',
  SGD: '62000000',
};

export interface CurrencyBreakdownRow {
  currencyCode: string;
  nativeAmountMinor: MinorUnits;
  consolidatedBaseMinor: MinorUnits;
  entryCount: number;
}

export interface ConsolidatedReportResult {
  baseCurrencyCode: string;
  totalBaseMinor: MinorUnits;
  byCurrency: CurrencyBreakdownRow[];
}

export type ConsolidationMode = 'native' | 'consolidated';

/** Converts a minor-unit amount to base currency using a locked `exchange_rate_e6`. */
export function convertToBaseMinor(params: {
  amountMinor: MinorUnits;
  currencyCode: string;
  baseCurrencyCode: string;
  lockedExchangeRateE6: string | bigint;
}): MinorUnits {
  const src = params.currencyCode.toUpperCase();
  const base = params.baseCurrencyCode.toUpperCase();
  if (src === base) return params.amountMinor;

  const rateE6 =
    typeof params.lockedExchangeRateE6 === 'bigint'
      ? params.lockedExchangeRateE6
      : deserializeMinor(params.lockedExchangeRateE6);

  if (rateE6 <= 0n || rateE6 === FX_SCALE_FACTOR) {
    return params.amountMinor;
  }
  return applyExchangeRate(params.amountMinor, rateE6);
}

/**
 * Consolidates mixed-currency `WorkLog` entries into the company's base currency
 * using ONLY each log's locked `exchange_rate_e6` snapshot.
 */
export function consolidateWorkLogs(
  workLogs: readonly WorkLog[],
  baseCurrencyCode: string,
): ConsolidatedReportResult {
  const base = baseCurrencyCode.toUpperCase();
  const map = new Map<string, CurrencyBreakdownRow>();
  let totalBaseMinor = 0n;

  for (const log of workLogs) {
    if (log.is_deleted === 1) continue;
    const code = log.currency_code.toUpperCase();
    const nativeMinor = deserializeMinor(log.computed_amount_minor);
    const convertedMinor = convertToBaseMinor({
      amountMinor: nativeMinor,
      currencyCode: code,
      baseCurrencyCode: base,
      lockedExchangeRateE6: log.exchange_rate_e6,
    });

    const prev = map.get(code) ?? {
      currencyCode: code,
      nativeAmountMinor: 0n,
      consolidatedBaseMinor: 0n,
      entryCount: 0,
    };
    prev.nativeAmountMinor += nativeMinor;
    prev.consolidatedBaseMinor += convertedMinor;
    prev.entryCount += 1;
    map.set(code, prev);
    totalBaseMinor += convertedMinor;
  }

  return {
    baseCurrencyCode: base,
    totalBaseMinor,
    byCurrency: Array.from(map.values()).sort((a, b) =>
      a.currencyCode.localeCompare(b.currencyCode),
    ),
  };
}

/**
 * Consolidates mixed-currency `LedgerEntry` rows into the company's base currency
 * using ONLY each entry's locked `exchange_rate_e6` snapshot.
 */
export function consolidateLedgerEntries(
  entries: readonly LedgerEntry[],
  baseCurrencyCode: string,
): ConsolidatedReportResult {
  const base = baseCurrencyCode.toUpperCase();
  const map = new Map<string, CurrencyBreakdownRow>();
  let totalBaseMinor = 0n;

  for (const entry of entries) {
    if (entry.is_deleted === 1) continue;
    const code = entry.currency_code.toUpperCase();
    const rawMinor = deserializeMinor(entry.amount_minor);
    const signedNative = entry.direction === 'credit' ? rawMinor : -rawMinor;
    const convertedMinor = convertToBaseMinor({
      amountMinor: signedNative,
      currencyCode: code,
      baseCurrencyCode: base,
      lockedExchangeRateE6: entry.exchange_rate_e6,
    });

    const prev = map.get(code) ?? {
      currencyCode: code,
      nativeAmountMinor: 0n,
      consolidatedBaseMinor: 0n,
      entryCount: 0,
    };
    prev.nativeAmountMinor += signedNative;
    prev.consolidatedBaseMinor += convertedMinor;
    prev.entryCount += 1;
    map.set(code, prev);
    totalBaseMinor += convertedMinor;
  }

  return {
    baseCurrencyCode: base,
    totalBaseMinor,
    byCurrency: Array.from(map.values()).sort((a, b) =>
      a.currencyCode.localeCompare(b.currencyCode),
    ),
  };
}

/**
 * Resolves the forward-only exchange rate for NEW entries (never applied retroactively).
 */
export function resolveForwardRateE6(
  forwardRates: ForwardFxRateMap,
  currencyCode: string,
  baseCurrencyCode: string,
): string {
  const code = currencyCode.toUpperCase();
  const base = baseCurrencyCode.toUpperCase();
  if (code === base) return FX_SCALE_FACTOR.toString(10);
  return forwardRates[code] ?? FX_SCALE_FACTOR.toString(10);
}
