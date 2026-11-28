/**
 * Converts a Surtio `data-unit` / `data-unit-detal` centavos string/number
 * (e.g. `"8000000"` -> `80000` COP) into a positive finite COP integer.
 * Never throws; returns `null` for empty, zero, negative, or malformed inputs
 * so unpriced items never render as `$ 0` (D4 + D5).
 */
export function centsToCop(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const str = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  if (!str || !/^\d+(?:\.\d+)?$/.test(str)) return null;

  const num = Number(str);
  if (!Number.isFinite(num) || num <= 0) return null;

  const cop = Math.round(num / 100);
  if (!Number.isSafeInteger(cop) || cop <= 0) return null;
  return cop;
}

/**
 * Parses formatted COP display strings from Surtio search cards (e.g. `"$50.000"` -> `50000`).
 * Never throws; returns `null` if invalid or non-positive.
 */
export function parseFormattedCopText(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return null;
  const num = Number(digits);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}
