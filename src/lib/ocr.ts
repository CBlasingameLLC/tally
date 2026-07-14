// Receipt OCR.
//
// The image and all extracted text stay on the device. On native (Capacitor,
// Phase 5) a real on-device OCR engine — Google ML Kit / Apple Vision — is
// registered via `setOcrProvider`. On the web there is no bundled engine, so
// `recognizeReceipt` simply returns no extraction and the user types the values
// in (the photo is still attached). The field-parsing logic below is pure and
// unit-tested, so it works identically whichever engine produced the text.

export interface ExtractedReceipt {
  merchant?: string;
  amountCents?: number;
  date?: number;
  rawText?: string;
}

/** A function that turns a receipt image into raw text (native OCR engine). */
export type OcrProvider = (image: Blob) => Promise<string>;

let provider: OcrProvider | null = null;

/** Register the platform OCR engine (called from the native bootstrap). */
export function setOcrProvider(p: OcrProvider | null): void {
  provider = p;
}

export function hasOcrProvider(): boolean {
  return provider !== null;
}

const MONEY_RE = /\$?\s*(\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})/g;

function toCents(numStr: string): number {
  return Math.round(Number.parseFloat(numStr.replace(/[,$\s]/g, "")) * 100);
}

function moneyMatches(text: string): number[] {
  return [...text.matchAll(MONEY_RE)].map((m) => toCents(m[1]));
}

/** Best-guess total: prefer amounts on "total"-like lines, else the largest. */
function findAmountCents(lines: string[], fullText: string): number | undefined {
  const keyword = /(grand\s*total|balance\s*due|amount\s*due|total|amount)/i;
  const candidates: number[] = [];
  for (const line of lines) {
    if (keyword.test(line)) {
      const found = moneyMatches(line);
      if (found.length) candidates.push(Math.max(...found));
    }
  }
  if (candidates.length) return Math.max(...candidates);
  const all = moneyMatches(fullText);
  return all.length ? Math.max(...all) : undefined;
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

  return {
    merchant,
    amountCents: findAmountCents(lines, text),
    date: findDate(text),
    rawText: text,
  };
}

/**
 * Recognize a receipt image. Uses the registered native OCR engine when
 * present; otherwise returns an empty extraction (manual entry on the web).
 */
export async function recognizeReceipt(image: Blob): Promise<ExtractedReceipt> {
  if (!provider) return {};
  try {
    const text = await provider(image);
    return text ? parseReceiptText(text) : {};
  } catch {
    return {};
  }
}
