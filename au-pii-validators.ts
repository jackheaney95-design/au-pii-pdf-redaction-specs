/**
 * Australian PII validators: TFN, Medicare card number, ABN, BSB and bank account numbers.
 *
 * Reference implementation from RedactDrop AU (https://redact.crispsuite.com), released under CC0 1.0 (public domain).
 * Dependency-free TypeScript; works in browsers, Node, Deno and Bun.
 *
 * A passing checksum means a number is WELL-FORMED. It does not mean the number was issued, is active, or belongs to
 * anyone. Use these to reduce false positives when finding identifiers in text, not to verify identity.
 */

/** Digits only ("123 456-782" -> [1,2,3,4,5,6,7,8,2]). */
export function digitsOf(value: string): number[] {
  return [...value.replace(/\D/g, '')].map(Number);
}

// ---------------------------------------------------------------------------
// Tax File Number (ATO), 9 digits
// Weighted sum with weights 1,4,3,7,5,8,6,9,10 must be divisible by 11.
// Example (synthetic, valid): 123 456 782 -> 1+8+9+28+25+48+42+72+20 = 253 = 11 × 23
// ---------------------------------------------------------------------------
export const TFN_WEIGHTS = [1, 4, 3, 7, 5, 8, 6, 9, 10] as const;

export function isValidTFN(value: string): boolean {
  if (!/^[\d\s-]+$/.test(value)) return false;
  const d = digitsOf(value);
  if (d.length !== 9 || d.every((x) => x === 0)) return false;
  const sum = d.reduce((acc, x, i) => acc + x * TFN_WEIGHTS[i], 0);
  return sum % 11 === 0;
}

// ---------------------------------------------------------------------------
// Medicare card number, 10 digits (+ optional 11th individual reference number)
//   d1      first digit 2-6
//   d1..d8  identifier
//   d9      check digit = (d1·1 + d2·3 + d3·7 + d4·9 + d5·1 + d6·3 + d7·7 + d8·9) mod 10
//   d10     issue number (1-9)
//   d11     IRN, position on the card (1-9), optional
// Example (synthetic, valid): 2123 45670 1 -> 2+3+14+27+4+15+42+63 = 170 -> check digit 0
// ---------------------------------------------------------------------------
export const MEDICARE_WEIGHTS = [1, 3, 7, 9, 1, 3, 7, 9] as const;

export function isValidMedicare(value: string): boolean {
  if (!/^[\d\s/-]+$/.test(value)) return false;
  const d = digitsOf(value);
  if (d.length !== 10 && d.length !== 11) return false;
  if (d[0] < 2 || d[0] > 6) return false;
  const sum = MEDICARE_WEIGHTS.reduce<number>((acc, w, i) => acc + d[i] * w, 0);
  if (sum % 10 !== d[8]) return false;
  if (d[9] === 0) return false;
  if (d.length === 11 && d[10] === 0) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Australian Business Number (ATO), 11 digits
// Subtract 1 from the first digit, multiply by weights 10,1,3,5,7,9,11,13,15,17,19, sum must be divisible by 89.
// Example (the ATO's published example, valid): 51 824 753 556
// ---------------------------------------------------------------------------
export const ABN_WEIGHTS = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19] as const;

export function isValidABN(value: string): boolean {
  if (!/^[\d\s]+$/.test(value)) return false;
  const d = digitsOf(value);
  if (d.length !== 11 || d[0] === 0) return false;
  d[0] -= 1;
  const sum = d.reduce((acc, x, i) => acc + x * ABN_WEIGHTS[i], 0);
  return sum % 89 === 0;
}

// ---------------------------------------------------------------------------
// BSB (Bank-State-Branch), 6 digits, usually written 123-456. No public checksum: shape check only.
// ---------------------------------------------------------------------------
export function isValidBSB(value: string): boolean {
  if (!/^\d{3}[\s-]?\d{3}$/.test(value.trim())) return false;
  return digitsOf(value).some((x) => x !== 0);
}

// ---------------------------------------------------------------------------
// Bank account number: 5-10 digits (no public checksum). Only meaningful next to a BSB or an "Account" label.
// ---------------------------------------------------------------------------
export function isPlausibleAccountNumber(value: string): boolean {
  if (!/^[\d\s-]+$/.test(value)) return false;
  const d = digitsOf(value);
  return d.length >= 5 && d.length <= 10 && d.some((x) => x !== 0);
}

// ---------------------------------------------------------------------------
// Finding candidates in free text
// A number must not be a slice of a longer digit run, so "51 824 753 556" (an ABN) never also yields the TFN-shaped
// "824 753 556". The lookarounds treat a digit followed by one space or hyphen as part of the same run.
// ---------------------------------------------------------------------------
const NB = String.raw`(?<!\d)(?<!\d[ \-])`;
const NA = String.raw`(?!\d)(?![ \-]\d)`;

export type AuIdType = 'tfn' | 'medicare' | 'abn' | 'bsb';

export interface AuIdMatch {
  type: AuIdType;
  value: string;
  start: number;
  end: number;
}

const PATTERNS: Array<{ type: AuIdType; re: RegExp; valid: (v: string) => boolean; priority: number }> = [
  { type: 'abn', re: new RegExp(`${NB}\\d{2} ?\\d{3} ?\\d{3} ?\\d{3}${NA}`, 'g'), valid: isValidABN, priority: 4 },
  { type: 'medicare', re: new RegExp(`${NB}[2-6]\\d{3}[ \\-]?\\d{5}[ \\-]?\\d(?:[ /\\-]?[1-9])?${NA}`, 'g'), valid: isValidMedicare, priority: 3 },
  { type: 'tfn', re: new RegExp(`${NB}\\d{3}[ \\-]?\\d{3}[ \\-]?\\d{3}${NA}`, 'g'), valid: isValidTFN, priority: 2 },
  { type: 'bsb', re: new RegExp(`${NB}\\d{3}-\\d{3}${NA}`, 'g'), valid: isValidBSB, priority: 1 },
];

/** Find checksum-valid TFNs, Medicare numbers, ABNs and hyphenated BSBs in text. Overlaps go to the longer / stronger match. */
export function findAuIdentifiers(text: string): AuIdMatch[] {
  const found: Array<AuIdMatch & { priority: number }> = [];
  for (const p of PATTERNS) {
    p.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = p.re.exec(text))) {
      if (p.valid(m[0])) found.push({ type: p.type, value: m[0], start: m.index, end: m.index + m[0].length, priority: p.priority });
    }
  }
  found.sort((a, b) => b.end - b.start - (a.end - a.start) || b.priority - a.priority);
  const out: AuIdMatch[] = [];
  for (const f of found) {
    if (out.some((o) => f.start < o.end && o.start < f.end)) continue;
    out.push({ type: f.type, value: f.value, start: f.start, end: f.end });
  }
  return out.sort((a, b) => a.start - b.start);
}

// ---------------------------------------------------------------------------
// Self-test: `bun au-pii-validators.ts` or `npx tsx au-pii-validators.ts`
// ---------------------------------------------------------------------------
if (typeof process !== 'undefined' && process.argv?.[1]?.endsWith('au-pii-validators.ts')) {
  const cases: Array<[string, boolean]> = [
    ['TFN 123 456 782', isValidTFN('123 456 782')],
    ['TFN 123 456 789 (invalid)', !isValidTFN('123 456 789')],
    ['Medicare 2123 45670 1', isValidMedicare('2123 45670 1')],
    ['Medicare 2123 45671 1 (invalid)', !isValidMedicare('2123 45671 1')],
    ['ABN 51 824 753 556', isValidABN('51 824 753 556')],
    ['ABN 51 824 753 557 (invalid)', !isValidABN('51 824 753 557')],
    ['BSB 123-456', isValidBSB('123-456')],
    ['find in text', JSON.stringify(findAuIdentifiers('ABN 51 824 753 556, TFN 123 456 782').map((m) => m.type)) === '["abn","tfn"]'],
  ];
  for (const [name, ok] of cases) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (cases.some(([, ok]) => !ok)) process.exit(1);
}
