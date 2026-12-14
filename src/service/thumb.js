import { ref, uploadBytes } from "firebase/storage";
import imageCompression from "browser-image-compression";
import { storage } from "../firebase";

// The storefront's product cards load "<image path without extension>_400x400.webp" (a small copy) and fall back to the
// full image when it does not exist. Call this after every product image upload so cards stay light on phones.
// Best effort: a failure here never blocks the real upload.
export async function uploadCardThumb(fullPath, file) {
  try {
    const small = await imageCompression(file, {
      maxWidthOrHeight: 480,
      maxSizeMB: 0.06,
      useWebWorker: true,
      fileType: "image/webp",
      initialQuality: 0.78,
    });
    const thumbPath = fullPath.replace(/\.[A-Za-z0-9]+$/, "") + "_400x400.webp";
    await uploadBytes(ref(storage, thumbPath), small, {
      contentType: "image/webp",
      cacheControl: "public, max-age=31536000",
    });
    return true;
  } catch (e) {
    console.warn("Card thumbnail upload failed (the full image is still saved):", e);
    return false;
  }
}
