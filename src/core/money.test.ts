import { describe, expect, it } from 'vitest';
import {
  add,
  applyExchangeRate,
  computeNetPayable,
  deserializeMinor,
  formatCurrency,
  formatDate,
  minorToDecimalString,
  mulRate,
  parseDecimalToMinor,
  parseExchangeRateE6,
  parseScaledQuantity,
  roundByRule,
  serializeMinor,
  sub,
  sumMinor,
} from './money';

describe('Exact Money & Precision Layer (zero IEEE-754 floats)', () => {
  it('solves the classic 0.1 + 0.2 floating-point drift exactly', () => {
    const a = parseDecimalToMinor('0.1', 2);
    const b = parseDecimalToMinor('0.2', 2);
    const total = add(a, b);
    expect(total).toBe(30n);
    expect(minorToDecimalString(total, 2)).toBe('0.30');
    expect(sub(total, parseDecimalToMinor('0.1', 2))).toBe(20n);
  });

  it('handles exact piece-rate sums across 10,000 fractional logs with zero drift', () => {
    // 10,000 logs of 1.375 kg @ ₹12.40/kg = 10,000 * 17.05 = ₹170,500.00 (17050000n)
    const qty = parseScaledQuantity('1.375', 3);
    const rate = parseDecimalToMinor('12.40', 2);
    const singleLog = mulRate(qty, 3, rate);
    expect(singleLog).toBe(1705n);

    const logs = Array.from({ length: 10_000 }, () => singleLog);
    const grandTotal = sumMinor(logs);
    expect(grandTotal).toBe(17_050_000n);
    expect(formatCurrency(grandTotal, 'INR', { locale: 'indian' })).toBe('₹1,70,500.00');
  });

  it('handles 0, 2, and 3 quantity decimal places accurately', () => {
    // 0 decimals: 45 pieces @ ₹15.50
    expect(mulRate(parseScaledQuantity('45', 0), 0, parseDecimalToMinor('15.50', 2))).toBe(69_750n);

    // 2 decimals: 7.50 hours @ $18.33/hr = 137.475 -> HALF_UP => 137.48
    expect(mulRate(parseScaledQuantity('7.50', 2), 2, parseDecimalToMinor('18.33', 2))).toBe(13_748n);

    // 3 decimals: 2.345 m @ ₹100.00/m = 234.50
    expect(mulRate(parseScaledQuantity('2.345', 3), 3, parseDecimalToMinor('100.00', 2))).toBe(23_450n);
  });

  it('applies HALF_UP rounding on 0.01, 0.50, and 1 / 1.00 rules (positive & negative)', () => {
    // 0.01 rule (identity at scale 2)
    expect(roundByRule(12_345n, '0.01', 2)).toBe(12_345n);

    // 0.50 rule (nearest 50 paise / cents)
    expect(roundByRule(124n, '0.50', 2)).toBe(100n);
    expect(roundByRule(125n, '0.50', 2)).toBe(150n);
    expect(roundByRule(174n, '0.50', 2)).toBe(150n);
    expect(roundByRule(175n, '0.50', 2)).toBe(200n);
    expect(roundByRule(-125n, '0.50', 2)).toBe(-150n);

    // 1 / 1.00 rule (nearest whole unit)
    expect(roundByRule(149n, '1', 2)).toBe(100n);
    expect(roundByRule(150n, '1.00', 2)).toBe(200n);
    expect(roundByRule(-150n, '1', 2)).toBe(-200n);
  });

  it('rounds extra fractional digits during parsing without floating-point inaccuracy', () => {
    expect(parseDecimalToMinor('10.005', 2)).toBe(1001n);
    expect(parseDecimalToMinor('10.004', 2)).toBe(1000n);
    expect(parseDecimalToMinor('1,00,000.50', 2)).toBe(10_000_050n);
    expect(() => parseDecimalToMinor('1e5', 2)).toThrow();
    expect(() => parseDecimalToMinor('abc', 2)).toThrow();
  });

  it('converts amounts using locked exchange_rate_e6 snapshots', () => {
    // $100.00 @ 83.4525 INR/USD = ₹8,345.25
    const usd = parseDecimalToMinor('100.00', 2);
    const fx = parseExchangeRateE6('83.4525');
    expect(fx).toBe(83_452_500n);
    expect(applyExchangeRate(usd, fx)).toBe(834_525n);
  });

  it('formats Indian and International locales identically to spec examples', () => {
    const oneLakh = parseDecimalToMinor('100000.00', 2);
    expect(formatCurrency(oneLakh, 'INR', { locale: 'indian' })).toBe('₹1,00,000.00');
    expect(formatCurrency(oneLakh, 'USD', { locale: 'international' })).toBe('$100,000.00');

    const large = parseDecimalToMinor('-123456789.50', 2);
    expect(formatCurrency(large, 'INR', { locale: 'indian' })).toBe('-₹12,34,56,789.50');
    expect(formatCurrency(large, 'EUR', { locale: 'international' })).toBe('-€123,456,789.50');
  });

  it('formats ISO dates safely into DD/MM/YYYY and MM/DD/YYYY without timezone shift', () => {
    expect(formatDate('2026-04-01', 'DD/MM/YYYY')).toBe('01/04/2026');
    expect(formatDate('2026-04-01', 'MM/DD/YYYY')).toBe('04/01/2026');
    expect(formatDate('2026-12-31T00:00:00Z', 'DD/MM/YYYY')).toBe('31/12/2026');
  });

  it('serializes/deserializes minor units and computes Net Payable formula', () => {
    const raw = serializeMinor(9_007_199_254_740_993n); // > Number.MAX_SAFE_INTEGER
    expect(raw).toBe('9007199254740993');
    expect(deserializeMinor(raw)).toBe(9_007_199_254_740_993n);

    const net = computeNetPayable({
      grossEarningsMinor: 1_500_000n,
      bonusesAndAllowancesMinor: 200_000n,
      advancesAndDeductionsMinor: 350_000n,
      openingBalanceRolloverMinor: -50_000n,
    });
    expect(net).toBe(1_300_000n);
  });
});
