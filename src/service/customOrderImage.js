import { ref, uploadBytesResumable, getDownloadURL } from "firebase/storage";
import imageCompression from "browser-image-compression";
import { storage } from "../firebase";

// Photo for a custom order line (a cake that is not on the website). Shrunk in the browser (WebP, 1200 px, about 200 KB)
// and saved under custom-order-images/. Returns the public download URL.
export async function uploadCustomOrderImage(file) {
  const small = await imageCompression(file, { maxSizeMB: 0.2, maxWidthOrHeight: 1200, useWebWorker: true, fileType: "image/webp", initialQuality: 0.82 });
  const path = `custom-order-images/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.webp`;
  const task = uploadBytesResumable(ref(storage, path), small, { contentType: "image/webp", cacheControl: "public, max-age=31536000" });
  await new Promise((resolve, reject) => task.on("state_changed", null, reject, resolve));
  return getDownloadURL(task.snapshot.ref);
}
