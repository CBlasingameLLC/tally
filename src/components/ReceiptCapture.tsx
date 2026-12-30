import { Icon } from "./Icon";
import { useEffect, useRef, useState } from "react";
import { shrinkImage } from "../lib/image";
import { recognizeReceipt, type ExtractedReceipt } from "../lib/ocr";

export interface CapturedReceipt {
  blob: Blob;
  extracted: ExtractedReceipt;
}

interface Props {
  onCapture: (receipt: CapturedReceipt) => void;
}

/**
 * Camera / photo capture for a receipt. On phones the `capture` attribute opens
 * the camera directly. The image is OCR'd on-device (when an engine is present)
 * and never uploaded.
 */
export function ReceiptCapture({ onCapture }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [thumbUrl, setThumbUrl] = useState<string>();

  useEffect(() => {
    return () => {
      if (thumbUrl) URL.revokeObjectURL(thumbUrl);
    };
  }, [thumbUrl]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      // Read text from the full-resolution photo, but only store a small copy.
      const extracted = await recognizeReceipt(file);
      const blob = await shrinkImage(file);
      const url = URL.createObjectURL(blob);
      setThumbUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
      onCapture({ blob, extracted });
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  }

  return (
    <div className="field">
      <label>Receipt</label>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button
          type="button"
          className="btn with-icon"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
        >
          {!busy && !thumbUrl && <Icon name="camera" />}
          {busy ? "Reading…" : thumbUrl ? "Retake" : "Scan receipt"}
        </button>
        {thumbUrl && (
          <img
            src={thumbUrl}
            alt="Receipt preview"
            style={{
              width: 44,
              height: 44,
              objectFit: "cover",
              borderRadius: 8,
              border: "1px solid var(--border)",
            }}
            data-testid="receipt-thumb"
          />
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={onFile}
      />
    </div>
  );
}
