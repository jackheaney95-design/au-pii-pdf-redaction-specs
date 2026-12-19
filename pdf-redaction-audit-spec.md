# PDF redaction audit spec

How to tell whether a PDF is really redacted, and how to produce one that is. This is the method used by the free
**"Is my PDF really redacted?"** checker at <https://redact.crispsuite.com/check-pdf-redaction/> and by RedactDrop AU's
post-export verification. Released under CC0 1.0.

## 1. Why redactions fail

A PDF page is a list of drawing instructions (the content stream) plus resources (fonts, images) and optional
annotations. What you see is the result of painting those instructions in order. Redaction fails whenever the
sensitive content is *covered* rather than *removed*.

| Failure | What happened | Why it leaks |
| --- | --- | --- |
| Black box over text | A filled rectangle (`re` + `f`) was painted after the text (`Tj` / `TJ`) | The text operators are still in the content stream. Select-all, copy, search, screen readers and text extractors read them. |
| Highlight / shape annotation | A Square, Ink, Polygon or FreeText annotation with a dark fill sits on top | Annotations are a separate layer. The page content underneath is untouched, and annotations can be deleted or hidden by any viewer. |
| Unapplied Redact annotation | A `/Subtype /Redact` annotation marks the area but redaction was never applied | Until applied, the mark is only a proposal. The content is untouched. |
| Image-only cover | A black image placed over text | Same as a black box: the text layer remains. |
| White text / tiny text | Text recoloured white or shrunk instead of deleted | Still extractable. |
| Metadata | `/Info` Author, Title, Subject, Keywords, Creator, Producer, dates; the catalog `/Metadata` XMP stream | Travels with the file and often names the author, client, matter or original file name. |
| Incremental updates | Edits appended to the file; earlier revisions stay in the bytes | The pre-redaction revision can be recovered from the raw file. |

## 2. The audit (read-only)

Input: a PDF. Everything runs locally (pdf.js in the browser). Output: PASS or FAIL with a list of leaks.

### 2.1 Text layer

For each page, extract text items with positions (pdf.js `getTextContent()`: `str`, `transform = [a b c d e f]`,
`width`, `height`). Join items into page text, keeping a map from each character back to its item and offset.

- **Selectable characters**: count of non-whitespace characters. Non-zero is reported as a warning (it is normal for
  unredacted pages) and is 0 for a correctly flattened redaction.
- **AU PII still selectable** (FAIL): run the detectors over the page text:
  - TFN: 9 digits, weights `1,4,3,7,5,8,6,9,10`, sum mod 11 = 0
  - Medicare: first digit 2-6, `Σ d1..d8 × [1,3,7,9,1,3,7,9] mod 10 = d9`, issue number 1-9, optional IRN
  - ABN: first digit − 1, weights `10,1,3,5,7,9,11,13,15,17,19`, sum mod 89 = 0
  - BSB `123-456` (or 6 digits after "BSB"), account numbers (5-10 digits after an account label)
  - email addresses, AU phone numbers (`04xx xxx xxx`, `+61 4…`, `(0x) xxxx xxxx`, `1300/1800 xxx xxx`)
  - any custom terms (literal or `/regex/`) supplied by the user, e.g. names
- Candidate numbers must not be a slice of a longer digit run (a digit followed by a single space or hyphen counts as
  the same run), so an ABN is never also counted as a TFN.

### 2.2 Text hidden under dark shapes

Walk the page operator list (pdf.js `getOperatorList()`), tracking:

- the current transformation matrix through `q`/`Q` (`save`/`restore`), `cm` (`transform`) and form XObjects
  (`paintFormXObjectBegin`/`End` with their matrix);
- the fill colour (`rg`, `g`, `k`, `sc`/`scn`, which pdf.js normalises to an RGB hex);
- the text matrix through `BT`, `Tm`, `Td`, `TD`, `TL`, `T*`, recording for every text-showing operator its origin in
  page space, its paint order (operator index) and whether its fill colour is light.

Every filled path (`f`, `f*`, `B`, `B*`, `b`, `b*`) whose fill luminance is below ~19% (`0.2126R + 0.7152G + 0.0722B < 48`
on 0-255) and whose bounding box is at least 3 × 3 pt is a **dark box**. Add dark-filled Square / Polygon / Ink /
FreeText annotations and all Redact annotations from `getAnnotations()`; annotations paint above page content.

A text item is **hidden under a box** (FAIL) when at least 50% of its area overlaps a dark box and either:

- the box is an annotation, or
- the box was painted after the text (higher operator index), or
- the text itself is not light-coloured (dark text on a dark box is invisible regardless of order).

White text on a dark header band painted *before* it is visible and is not flagged. When a text item cannot be matched
to a text-showing operator, assume hidden (conservative).

### 2.3 Unapplied redactions

Any `/Subtype /Redact` annotation is a FAIL: the area was marked but the content was never removed.

### 2.4 Metadata

- `/Info` **Title, Author, Subject, Keywords** present: FAIL (they identify people and content).
- **XMP** `/Metadata` stream on the catalog present: FAIL (it duplicates and often extends the Info fields).
- **Creator, Producer, CreationDate, ModDate** present: warning (they name software and times).

### 2.5 Verdict

`FAIL` if any leak was found (PII or custom term in the text layer, text under a box, unapplied Redact annotation,
identifying Info field, XMP). Otherwise `PASS` with "0 leaks remaining". Values are shown masked (`123 ••• •••`).

Limits: the audit cannot read text that exists only as pixels in an image (no OCR), and pattern detection can miss
identifiers written in unusual ways. A PASS means none of the above leaks were found, not that the document contains
nothing sensitive.

## 3. True redaction (the fix)

1. **Plan** boxes in PDF user space: detected matches (mapped from character ranges back to item rectangles, padded by
   ~0.3 character widths and 1.5 pt, from 0.3 × font size below the baseline to 1.0 × above) plus user-drawn boxes.
2. **Flatten** every exported page: render it (pdf.js, annotations included) at 2.5× (180 dpi), paint each enabled box
   solid black into the canvas pixels, encode as JPEG/PNG.
3. **Rebuild** a brand-new PDF from those images (pdf-lib): one image XObject per page, no fonts, no text operators, no
   annotations, no outlines, no forms, no JavaScript, no attachments. Do not copy anything from the source file.
4. **Strip metadata**: create the document without the default Producer/Creator stamp, remove the trailer `/Info`
   entry and `/ID`, and write no catalog `/Metadata` (XMP).
5. **Verify**: re-open the output and run the audit above, adding every redacted value as a custom term. Expect
   `PASS`, 0 selectable characters, 0 metadata fields.

Trade-off: flattened pages are images, so their text is no longer selectable or searchable. That is the point.

## 4. Test vectors (synthetic)

| Identifier | Valid | Invalid |
| --- | --- | --- |
| TFN | `123 456 782`, `876 543 210` | `123 456 789` |
| Medicare | `2123 45670 1`, `2950 12357 1` | `2123 45671 1`, `7123 45670 1` |
| ABN | `51 824 753 556` (ATO example) | `51 824 753 557` |

Reference validators: [`au-pii-validators.ts`](./au-pii-validators.ts). Live tool: <https://redact.crispsuite.com>.
