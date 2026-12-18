/**
 * SalTrack Exact Money & Precision Layer
 *
 * RULE (docs/SCOPE.md Pass 4 & docs/ANTIGRAVITY_WORKFLOW.md):
 * NEVER use raw IEEE-754 floating-point math for money.
 * All monetary amounts are represented strictly as scaled integer minor units (`bigint`)
 * and serialized as exact base-10 integer strings (e.g., "12550" for $125.50 at scale 2).
 * Quantities are scaled separately by the unit's `decimal_places` (0 pcs, 2 hrs, 3 kg/m).
 */

export type MinorUnits = bigint;
export type MinorUnitString = string;
export type RoundingRule = '0.01' | '0.50' | '1' | '1.00';
export type RoundingMode = 'HALF_UP' | 'HALF_EVEN' | 'TRUNC';
export type NumberLocale = 'indian' | 'international';
export type DateFormat = 'DD/MM/YYYY' | 'MM/DD/YYYY';

export const DEFAULT_CURRENCY_SCALE = 2;
export const FX_SCALE_DIGITS = 6;
export const FX_SCALE_FACTOR = 1_000_000n;

const CURRENCY_SYMBOLS: Readonly<Record<string, string>> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  AED: 'AED ',
  SGD: 'S$',
  JPY: '¥',
  AUD: 'A$',
  CAD: 'C$',
  BDT: '৳',
  PKR: '₨',
  NPR: 'Rs ',
  LKR: 'Rs ',
};

const INTEGER_STRING_RE = /^-?\d+$/;
const DECIMAL_STRING_RE = /^(-)?(\d+)(?:\.(\d+))?$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/;

function pow10(exp: number): bigint {
  if (!Number.isInteger(exp) || exp < 0) {
    throw new RangeError(`Exponent must be a non-negative integer, received: ${exp}`);
  }
  return 10n ** BigInt(exp);
}

/**
 * Exact integer division with configurable rounding (zero float math).
 * Always rounds symmetrically for negative numbers in HALF_UP mode.
 */
export function divRoundBigInt(
  numerator: bigint,
  denominator: bigint,
  mode: RoundingMode = 'HALF_UP',
): bigint {
  if (denominator === 0n) {
    throw new RangeError('Division by zero in exact integer arithmetic');
  }

  const isNegative = (numerator < 0n) !== (denominator < 0n);
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;

  const quotient = absNum / absDen;
  const remainder = absNum % absDen;

  if (remainder === 0n || mode === 'TRUNC') {
    return isNegative ? -quotient : quotient;
  }

  const twiceRemainder = remainder * 2n;
  let roundUp = false;

  if (mode === 'HALF_UP') {
    roundUp = twiceRemainder >= absDen;
  } else {
    // HALF_EVEN (banker's rounding)
    if (twiceRemainder > absDen) {
      roundUp = true;
    } else if (twiceRemainder === absDen) {
      roundUp = quotient % 2n !== 0n;
    }
  }

  const absResult = roundUp ? quotient + 1n : quotient;
  return isNegative ? -absResult : absResult;
}

/**
 * Parses a decimal string (e.g., "125.50", "-0.1", "1,00,000.25") into exact integer minor units.
 * Rejects scientific notation and non-numeric inputs.
 */
export function parseDecimalToMinor(
  input: string,
  scale: number = DEFAULT_CURRENCY_SCALE,
  roundingMode: RoundingMode = 'HALF_UP',
): MinorUnits {
  const cleaned = input.trim().replaceAll(',', '');
  const match = DECIMAL_STRING_RE.exec(cleaned);
  if (!match) {
    throw new SyntaxError(`Invalid decimal monetary string: "${input}"`);
  }

  const sign = match[1] === '-' ? -1n : 1n;
  const wholePart = match[2] ?? '0';
  const fracPart = match[3] ?? '';
  const scaleFactor = pow10(scale);

  if (fracPart.length <= scale) {
    const paddedFrac = fracPart.padEnd(scale, '0');
    const combined = BigInt(wholePart) * scaleFactor + (scale > 0 ? BigInt(paddedFrac) : 0n);
    return sign * combined;
  }

  // Extra fractional digits: round using exact integer division (no floats).
  const rawDigits = BigInt(`${wholePart}${fracPart}`);
  const divisor = pow10(fracPart.length - scale);
  return sign * divRoundBigInt(rawDigits, divisor, roundingMode);
}

/**
 * Parses a quantity string into a scaled integer according to the unit's decimal places.
 * (e.g., 0 for pieces, 2 for hours, 3 for kg/meters)
 */
export function parseScaledQuantity(
  input: string,
  decimalPlaces: number,
  roundingMode: RoundingMode = 'HALF_UP',
): bigint {
  return parseDecimalToMinor(input, decimalPlaces, roundingMode);
}

/**
 * Parses a decimal exchange rate string (e.g., "83.4525") into fixed-point ×1,000,000 (`exchange_rate_e6`).
 */
export function parseExchangeRateE6(input: string): bigint {
  return parseDecimalToMinor(input, FX_SCALE_DIGITS, 'HALF_UP');
}

/**
 * Converts a stored base-10 integer string back into `bigint` minor units.
 */
export function deserializeMinor(value: MinorUnitString | bigint): MinorUnits {
  if (typeof value === 'bigint') return value;
  if (!INTEGER_STRING_RE.test(value.trim())) {
    throw new SyntaxError(`Invalid serialized minor-unit integer: "${value}"`);
  }
  return BigInt(value.trim());
}

/**
 * Serializes `bigint` minor units into an exact base-10 integer string for JSON / DB storage.
 */
export function serializeMinor(value: MinorUnits): MinorUnitString {
  return value.toString(10);
}

/**
 * Exact addition of minor units.
 */
export function add(a: MinorUnits, b: MinorUnits): MinorUnits {
  return a + b;
}

/**
 * Exact subtraction of minor units (`a - b`).
 */
export function sub(a: MinorUnits, b: MinorUnits): MinorUnits {
  return a - b;
}

/**
 * Exact multiplication of a scaled quantity by a minor-unit rate.
 * Formula: `(quantityScaled * rateMinor) / 10^quantityDecimals` rounded via integer math.
 */
export function mulRate(
  quantityScaled: bigint,
  quantityDecimals: number,
  rateMinor: MinorUnits,
  roundingMode: RoundingMode = 'HALF_UP',
): MinorUnits {
  const divisor = pow10(quantityDecimals);
  return divRoundBigInt(quantityScaled * rateMinor, divisor, roundingMode);
}

/**
 * Converts a minor-unit amount using a locked `exchange_rate_e6` snapshot (×1,000,000).
 */
export function applyExchangeRate(
  amountMinor: MinorUnits,
  exchangeRateE6: bigint,
  roundingMode: RoundingMode = 'HALF_UP',
): MinorUnits {
  return divRoundBigInt(amountMinor * exchangeRateE6, FX_SCALE_FACTOR, roundingMode);
}

/**
 * Rounds an amount in minor units according to company/currency rule:
 * - `'0.01'`: nearest 0.01 major unit (1 minor unit when scale === 2)
 * - `'0.50'`: nearest 0.50 major unit (50 minor units when scale === 2)
 * - `'1'` / `'1.00'`: nearest 1.00 major unit (100 minor units when scale === 2)
 */
export function roundByRule(
  amountMinor: MinorUnits,
  rule: RoundingRule,
  scale: number = DEFAULT_CURRENCY_SCALE,
  roundingMode: RoundingMode = 'HALF_UP',
): MinorUnits {
  const unitFactor = pow10(scale);

  let step: bigint;
  switch (rule) {
    case '0.01':
      if (scale === 2) return amountMinor;
      if (scale > 2) {
        step = pow10(scale - 2);
        return divRoundBigInt(amountMinor, step, roundingMode) * step;
      }
      return amountMinor;
    case '0.50':
      if (scale === 0) return amountMinor;
      step = unitFactor / 2n;
      if (step <= 0n) return amountMinor;
      return divRoundBigInt(amountMinor, step, roundingMode) * step;
    case '1':
    case '1.00':
      step = unitFactor;
      return divRoundBigInt(amountMinor, step, roundingMode) * step;
  }
}

/**
 * Converts minor units to a plain decimal string (no grouping separators).
 */
export function minorToDecimalString(
  amountMinor: MinorUnits,
  scale: number = DEFAULT_CURRENCY_SCALE,
): string {
  const isNegative = amountMinor < 0n;
  const abs = isNegative ? -amountMinor : amountMinor;
  if (scale === 0) {
    return `${isNegative ? '-' : ''}${abs.toString(10)}`;
  }
  const factor = pow10(scale);
  const whole = abs / factor;
  const frac = (abs % factor).toString(10).padStart(scale, '0');
  return `${isNegative ? '-' : ''}${whole.toString(10)}.${frac}`;
}

function groupDigitsIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${groupedRest},${lastThree}`;
}

function groupDigitsInternational(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export interface FormatCurrencyOptions {
  scale?: number;
  locale?: NumberLocale;
  showSymbol?: boolean;
}

/**
 * Formats minor units into Indian (`1,00,000.00`) or International (`100,000.00`) currency string
 * using pure string manipulation (zero floating-point conversion).
 */
export function formatCurrency(
  amountMinor: MinorUnits,
  currencyCode: string = 'INR',
  options: FormatCurrencyOptions = {},
): string {
  const scale = options.scale ?? DEFAULT_CURRENCY_SCALE;
  const locale = options.locale ?? 'indian';
  const showSymbol = options.showSymbol ?? true;

  const isNegative = amountMinor < 0n;
  const abs = isNegative ? -amountMinor : amountMinor;
  const factor = pow10(scale);
  const wholeRaw = (abs / factor).toString(10);
  const groupedWhole =
    locale === 'indian' ? groupDigitsIndian(wholeRaw) : groupDigitsInternational(wholeRaw);

  const formattedNumber =
    scale > 0
      ? `${groupedWhole}.${(abs % factor).toString(10).padStart(scale, '0')}`
      : groupedWhole;

  const normalizedCode = currencyCode.toUpperCase();
  const symbol = showSymbol ? (CURRENCY_SYMBOLS[normalizedCode] ?? `${normalizedCode} `) : '';
  return `${isNegative ? '-' : ''}${symbol}${formattedNumber}`;
}

/**
 * Formats an ISO date (`YYYY-MM-DD` or ISO-8601 timestamp) into `DD/MM/YYYY` or `MM/DD/YYYY`
 * without local timezone shifting.
 */
export function formatDate(isoDate: string, format: DateFormat = 'DD/MM/YYYY'): string {
  const trimmed = isoDate.trim();
  const match = ISO_DATE_RE.exec(trimmed);
  if (!match) return trimmed;
  const year = match[1];
  const month = match[2];
  const day = match[3];
  return format === 'DD/MM/YYYY' ? `${day}/${month}/${year}` : `${month}/${day}/${year}`;
}

/**
 * Sums an array of minor-unit values exactly.
 */
export function sumMinor(values: readonly MinorUnits[]): MinorUnits {
  let total = 0n;
  for (const v of values) {
    total += v;
  }
  return total;
}

/**
 * Computes net payable per docs/SCOPE.md Pass 6:
 * `Net Payable = Gross Earnings + Bonuses/Allowances - Advances/Deductions + Opening Balance Rollover`
 */
export function computeNetPayable(params: {
  grossEarningsMinor: MinorUnits;
  bonusesAndAllowancesMinor: MinorUnits;
  advancesAndDeductionsMinor: MinorUnits;
  openingBalanceRolloverMinor: MinorUnits;
}): MinorUnits {
  return (
    params.grossEarningsMinor +
    params.bonusesAndAllowancesMinor -
    params.advancesAndDeductionsMinor +
    params.openingBalanceRolloverMinor
  );
}
