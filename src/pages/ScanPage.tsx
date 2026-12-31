import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { getSettings } from "../db/db";
import { addReceipt } from "../features/receipts/api";
import { createSplit, fromReceipt, updateSplit } from "../features/splits/api";
import { shrinkImage } from "../lib/image";
import { recognizeReceipt } from "../lib/ocr";
import { nativeExtras } from "../lib/platform";

/** Straight to the camera, for the widget. Backing out leaves nothing behind:
 *  the receipt only exists once there's a photo of it. */
export function ScanPage() {
  const navigate = useNavigate();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    scan().then(
      (id) => navigate(id === undefined ? "/" : `/split/${id}`, { replace: true }),
      () => navigate("/", { replace: true }),
    );
  }, [navigate]);

  return <div className="opening" />;
}

async function scan(): Promise<number | undefined> {
  const photo = await nativeExtras()?.scanReceipt();
  if (!photo) return undefined;
  const extracted = await recognizeReceipt(photo);
  const splitId = await createSplit((await getSettings()).defaultCurrency);
  await addReceipt({ splitId, imageBlob: await shrinkImage(photo), extracted });
  await updateSplit(splitId, (split) => fromReceipt(split, extracted));
  return splitId;
}
