# Australian PII validators & PDF redaction audit (CC0)

Reference material from **[RedactDrop AU](https://redact.crispsuite.com)**: checksum validators for Australian
identifiers and a written method for checking whether a PDF is really redacted. Public domain (CC0 1.0): copy it,
change it, ship it, no attribution needed.

Try the free checker: **[Is my PDF really redacted?](https://redact.crispsuite.com/check-pdf-redaction/)**

## Files

| File | What it is |
| --- | --- |
| [`au-pii-validators.ts`](./au-pii-validators.ts) | Dependency-free TypeScript: TFN, Medicare, ABN, BSB and account-number validators plus a text finder that never reports an ABN as a TFN. Run it directly for a self-test. |
| [`pdf-redaction-audit-spec.md`](./pdf-redaction-audit-spec.md) | How black-box redactions, unapplied Redact annotations and metadata leak, how to detect each, and how to produce a redaction that passes. |
| [`LICENSE`](./LICENSE) | CC0 1.0 Universal. |

## AU PII checksum validation

Matching "nine digits in a row" finds invoice numbers, phone fragments and dates. Real check digits cut that noise:

| Identifier | Rule | Synthetic valid example |
| --- | --- | --- |
| Tax File Number (ATO) | 9 digits; `Σ dᵢ × [1,4,3,7,5,8,6,9,10]` divisible by 11 | `123 456 782` |
| Medicare card | 10 digits (+ optional IRN); first digit 2-6; `Σ d₁…d₈ × [1,3,7,9,1,3,7,9] mod 10 = d₉`; issue number 1-9 | `2123 45670 1` |
| ABN (ATO) | 11 digits; first digit − 1; `Σ dᵢ × [10,1,3,5,7,9,11,13,15,17,19]` divisible by 89 | `51 824 753 556` |
| BSB | 6 digits, `123-456`; no public checksum | `123-456` |
| Bank account | 5-10 digits next to a BSB or "Account" label; no public checksum | `12345678` |

```ts
import { isValidTFN, isValidMedicare, isValidABN, findAuIdentifiers } from './au-pii-validators';

isValidTFN('123 456 782');        // true
isValidMedicare('2123 45670 1');  // true
isValidABN('51 824 753 556');     // true
findAuIdentifiers('ABN 51 824 753 556, TFN 123 456 782');
// [{ type: 'abn', ... }, { type: 'tfn', ... }]
```

A passing checksum means a number is **well-formed**, not that it was issued or belongs to anyone. Every example
number here is synthetic (the ABN is the ATO's own published example).

## True PDF redaction, in one paragraph

A black rectangle drawn over text is not a redaction: the words stay in the PDF's text layer and anyone can copy them
out. Real redaction removes them. The robust browser-side method: render each page, burn the black boxes into the
pixels, rebuild a brand-new PDF from those images (no text layer, no fonts, no annotations), write no metadata (no
`/Info`, no XMP), then re-open the result and audit it for selectable text, every redacted value, AU PII patterns and
metadata. Expect **PASS, 0 leaks remaining**. Details and the audit rules are in
[`pdf-redaction-audit-spec.md`](./pdf-redaction-audit-spec.md).

## The tool

[RedactDrop AU](https://redact.crispsuite.com) does all of this in your browser (pdf.js + pdf-lib bundled, CSP
`connect-src 'self'`, nothing uploaded): auto-detects TFN, Medicare, ABN, BSB, account, email and phone numbers,
supports custom terms and click-and-drag boxes, flattens and rebuilds, and shows a before/after leak report. The
[leak checker](https://redact.crispsuite.com/check-pdf-redaction/) is free and unlimited.

Not legal advice. Always review a redacted document before sharing it.
