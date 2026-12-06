// ===== Image compression: shrink images in the browser before they are uploaded =====
// Images travel to the server as base64 data URLs inside JSON (limit 10 MB, and base64
// adds ~33%), so a phone photo of 4-8 MB used to fail with a generic error. Resizing to
// what the UI actually shows and re-encoding as JPEG usually brings it to a few hundred KB,
// which also makes uploads much faster.

// Image compression: largest data URL we send; the server's JSON body limit is 10 MB
const MAX_DATA_URL_LENGTH = 9 * 1024 * 1024;
// Image compression: a PNG/WebP (may have transparency) stays PNG up to this size
const MAX_PNG_DATA_URL_LENGTH = 1.5 * 1024 * 1024;

// Image compression: errors meant to be shown to the user as-is (toast)
export class ImageError extends Error {}

const TOO_LARGE = "This image is too large to send, even after compressing it.";

const readAsDataURL = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new ImageError("Couldn't read this file."));
    reader.readAsDataURL(file);
  });

// Image compression: decode the file with the browser. Browsers apply the photo's EXIF
// rotation when drawing, so portrait phone photos stay upright.
const loadImage = (file) =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(
        new ImageError(
          "This browser can't open this image format (e.g. HEIC). Try a JPEG or PNG."
        )
      );
    };
    img.src = url;
  });

/**
 * Image compression: turn a picked image file into a data URL small enough to upload.
 * - resizes so the longest side is at most `maxDimension` px (never enlarges)
 * - photos -> JPEG at `quality`
 * - PNG/WebP (screenshots, logos, transparency) -> PNG if that stays small, otherwise
 *   JPEG on a white background (JPEG has no transparency)
 * - GIF -> unchanged, so animations keep playing (refused if too large)
 * - keeps the original if re-encoding wouldn't make it smaller
 * Throws ImageError with a user-facing message.
 */
export async function compressImage(file, { maxDimension = 1600, quality = 0.8 } = {}) {
  if (!file.type.startsWith("image/")) {
    throw new ImageError("Please select an image file.");
  }

  if (file.type === "image/gif") {
    const original = await readAsDataURL(file);
    if (original.length > MAX_DATA_URL_LENGTH) throw new ImageError(TOO_LARGE);
    return original;
  }

  const img = await loadImage(file);
  const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");

  let result = null;
  const mayHaveTransparency = file.type === "image/png" || file.type === "image/webp";
  if (mayHaveTransparency) {
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL("image/png");
    if (png.length <= MAX_PNG_DATA_URL_LENGTH) result = png;
  }
  if (!result) {
    ctx.fillStyle = "#ffffff"; // Image compression: transparent areas become white in JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    result = canvas.toDataURL("image/jpeg", quality);
  }

  // Image compression: an already small, unresized image may be smaller as it was
  if (scale === 1 && file.size * 1.37 < result.length) {
    const original = await readAsDataURL(file);
    if (original.length <= MAX_DATA_URL_LENGTH) return original;
  }

  if (result.length > MAX_DATA_URL_LENGTH) throw new ImageError(TOO_LARGE);
  return result;
}
