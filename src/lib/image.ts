// Receipt photos are kept in the on-device database and in backups, so they're
// scaled down before storing: a phone photo is several megabytes, while a
// receipt stays readable at a fraction of that.

const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.8;

/** Scale an image down to storage size. Returns the original if it can't be
 *  decoded, or if re-encoding wouldn't make it smaller. */
export async function shrinkImage(image: Blob): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(image);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const shrunk = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
    return shrunk && shrunk.size < image.size ? shrunk : image;
  } catch {
    return image;
  }
}
