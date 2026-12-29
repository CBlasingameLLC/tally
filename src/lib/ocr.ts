// Receipt OCR.
//
// The image and all extracted text stay on the device. On native (Capacitor,
// Phase 5) a real on-device OCR engine — Google ML Kit / Apple Vision — is
// registered via `setOcrProvider`. On the web there is no bundled engine, so
// `recognizeReceipt` simply returns no extraction and the user types the values
// in (the photo is still attached). The field-parsing logic below is pure and
// unit-tested, so it works identically whichever engine produced the text.

export interface ReceiptLineItem {
  description: string;
  amountCents: number;
}

export interface ExtractedReceipt {
  merchant?: string;
  amountCents?: number;
  date?: number;
  rawText?: string;
  /** Best-guess line items, for the itemized trip-expense split. Always
   *  user-editable — OCR text varies too much to trust blindly. */
  items?: ReceiptLineItem[];
  taxCents?: number;
  tipCents?: number;
  /** Coupons, comps, and other negative lines, as one positive total. */
  discountCents?: number;
}

/** One piece of recognized text and where it sits on the image. Coordinates
 *  are in any consistent unit with the origin at the TOP left (Apple Vision
 *  reports a bottom-left origin — flip y in the native bridge). */
export interface OcrTextBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Turns a receipt image into text (native OCR engine). Return positioned
 *  boxes when the engine has them: receipts are two columns, and engines often
 *  read all the names, then all the prices — only position reunites them. */
export type OcrProvider = (image: Blob) => Promise<string | OcrTextBox[]>;

let provider: OcrProvider | null = null;

/** Register the platform OCR engine (called from the native bootstrap). */
export function setOcrProvider(p: OcrProvider | null): void {
  provider = p;
}

export function hasOcrProvider(): boolean {
  return provider !== null;
}

// An amount with two decimals, optionally negative: -3.00, -$3.00, $-3.00,
// 3.00-, (3.00). The minus has to touch the amount — "Queso - 7.25" is a dash.
const MONEY_RE =
  /(\(|[-\u2212])?(?:\$\s?)?([-\u2212])?(\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})(?!\d)(\)|[-\u2212](?!\d))?/g;

function moneyMatches(text: string): number[] {
  return [...text.matchAll(MONEY_RE)].map((m) => {
    const cents = Math.round(Number.parseFloat(m[3].replace(/,/g, "")) * 100);
    const parenthesized = m[1] === "(" && m[4] === ")";
    const signed = (m[1] && m[1] !== "(") || m[2] || (m[4] && m[4] !== ")");
    return parenthesized || signed ? -cents : cents;
  });
}

/**
 * Rebuild receipt lines from positioned text: boxes whose vertical centers sit
 * within half a line of each other are one printed line, read left to right.
 */
export function linesFromBoxes(boxes: OcrTextBox[]): string[] {
  const center = (b: OcrTextBox) => b.y + b.height / 2;
  const rows: { center: number; height: number; boxes: OcrTextBox[] }[] = [];
  for (const box of [...boxes].sort((a, b) => center(a) - center(b))) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(center(box) - row.center) < Math.min(box.height, row.height) / 2) {
      row.boxes.push(box);
      row.center = row.boxes.reduce((s, b) => s + center(b), 0) / row.boxes.length;
    } else {
      rows.push({ center: center(box), height: box.height, boxes: [box] });
    }
  }
  return rows.map((row) =>
    row.boxes
      .sort((a, b) => a.x - b.x)
      .map((b) => b.text.trim())
      .join(" "),
  );
}

const SUBTOTAL_RE = /sub\s*-?\s*total/i;
const TOTAL_RE = /(\btotals?\b|balance\s*due|amount\s*due|\bamount\b)/i;
// What was handed over, or saved, is not what the bill came to.
const NOT_THE_TOTAL_RE = /(tender|\bcash\b|\bchange\b|saved|savings|discount|coupon)/i;

/** Best-guess total: prefer amounts on "total"-like lines, else the subtotal,
 *  else the largest amount anywhere. */
function findAmountCents(lines: string[], fullText: string): number | undefined {
  const amountsOn = (match: (line: string) => boolean) =>
    lines
      .filter((l) => match(l) && !NOT_THE_TOTAL_RE.test(l))
      .flatMap(moneyMatches)
      .filter((c) => c > 0);
  for (const candidates of [
    amountsOn((l) => TOTAL_RE.test(l) && !SUBTOTAL_RE.test(l)),
    amountsOn((l) => SUBTOTAL_RE.test(l)),
    moneyMatches(fullText).filter((c) => c > 0),
  ]) {
    if (candidates.length) return Math.max(...candidates);
  }
  return undefined;
}

// Lines matching this are summary/payment lines, never individual items —
// they're either already handled by findAmountCents (total) or become
// tax/tip below.
const SUMMARY_KEYWORDS_RE =
  /(sub\s*-?\s*total|grand\s*total|balance\s*due|amount\s*due|\btotals?\b|\btax\b|\btip\b|gratuity|tender|\bcash\b|\bchange\b|\bvisa\b|\bmastercard\b|\bamex\b|\bdiscover\b|\bcard\b|approval|\bauth\b|\*{2,})/i;

const DISCOUNT_RE = /(coupon|discount|promo\b)/i;

/** Best-guess line items: a described line ending in a price. When a line also
 *  shows a unit price ("2 Tacos @ 4.75  9.50") the last amount is the line's
 *  total. Negative and coupon lines aren't items; they add up into
 *  `discountCents`. */
function findItems(lines: string[]): {
  items: ReceiptLineItem[];
  discountCents: number;
} {
  const items: ReceiptLineItem[] = [];
  let discountCents = 0;
  for (const line of lines) {
    if (SUMMARY_KEYWORDS_RE.test(line)) continue;
    const found = moneyMatches(line);
    if (found.length === 0) continue;
    const amountCents = found[found.length - 1];
    if (amountCents < 0 || DISCOUNT_RE.test(line)) {
      discountCents += Math.abs(amountCents);
      continue;
    }
    const description = line
      .replace(MONEY_RE, " ")
      .replace(/\s+(@|x|ea\.?|each)\s*$/i, "")
      .replace(/\s{2,}/g, " ")
      .replace(/[\s.\u2013-]+$/, "")
      .trim();
    if (amountCents === 0 || !/[A-Za-z]/.test(description)) continue;
    items.push({ description, amountCents });
  }
  return { items, discountCents };
}

/** Sum of the amounts on tax lines (state + city tax are often separate). */
function findTaxCents(lines: string[]): number | undefined {
  const found = lines
    .filter((l) => /\btax\b/i.test(l) && !TOTAL_RE.test(l))
    .map((l) => moneyMatches(l))
    .filter((m) => m.length > 0)
    .map((m) => m[m.length - 1]);
  return found.length ? found.reduce((s, c) => s + c, 0) : undefined;
}

/** The tip actually charged. Printed suggestions ("Suggested tip 18% 5.35", or
 *  a menu of percentages) are not a tip anyone paid. */
function findTipCents(lines: string[]): number | undefined {
  const tipLines = lines.filter(
    (l) =>
      /\btip\b|\bgratuity\b/i.test(l) &&
      !/suggest|recommend|guide|optional/i.test(l) &&
      moneyMatches(l).length > 0,
  );
  const percentages = tipLines.filter((l) => l.includes("%"));
  const charged = percentages.length > 1 ? tipLines.filter((l) => !l.includes("%")) : tipLines;
  if (charged.length === 0) return undefined;
  const amounts = moneyMatches(charged[0]);
  return amounts[amounts.length - 1];
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

function normalizeYear(y: number): number {
  return y < 100 ? 2000 + y : y;
}

function findDate(text: string): number | undefined {
  let m: RegExpMatchArray | null;

  // ISO: 2026-07-14
  if ((m = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/))) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  }
  // US numeric: 7/14/2026 or 07-14-26
  if ((m = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/))) {
    return new Date(
      normalizeYear(Number(m[3])),
      Number(m[1]) - 1,
      Number(m[2]),
    ).getTime();
  }
  // Named month: Jul 14, 2026
  if ((m = text.match(/\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/))) {
    const mon = MONTHS[m[1].slice(0, 3).toLowerCase()];
    if (mon !== undefined) {
      return new Date(Number(m[3]), mon, Number(m[2])).getTime();
    }
  }
  return undefined;
}

/** Extract merchant / amount / date from raw receipt text. Pure + tested. */
export function parseReceiptText(text: string): ExtractedReceipt {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const merchant = lines.find((l) => /[A-Za-z]/.test(l) && l.length > 1);
  const { items, discountCents } = findItems(lines);

  return {
    merchant,
    amountCents: findAmountCents(lines, text),
    date: findDate(text),
    rawText: text,
    items: items.length ? items : undefined,
    taxCents: findTaxCents(lines),
    tipCents: findTipCents(lines),
    discountCents: discountCents || undefined,
  };
}

/**
 * Recognize a receipt image. Uses the registered native OCR engine when
 * present; otherwise returns an empty extraction (manual entry on the web).
 */
export async function recognizeReceipt(image: Blob): Promise<ExtractedReceipt> {
  if (!provider) return {};
  try {
    const result = await provider(image);
    const text = typeof result === "string" ? result : linesFromBoxes(result).join("\n");
    return text ? parseReceiptText(text) : {};
  } catch {
    return {};
  }
}
