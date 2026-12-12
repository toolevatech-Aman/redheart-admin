import { Get, Patch, Post, Delete } from "./axiosService";
import { ref, uploadBytesResumable, getDownloadURL } from "firebase/storage";
import { storage } from "../firebase";

// Shrinks a photo in the browser before upload: JPEG, longest side capped, EXIF rotation applied, transparency on white.
// Burn "redheart.in" into the pixels: a faint diagonal pattern (hard to crop out) plus a clear corner mark. Survives save-as and screenshots.
function stampWatermark(ctx, w, h) {
  const fs = Math.max(11, Math.round(Math.min(w, h) / 16));
  ctx.save();
  ctx.font = `600 ${fs}px Arial, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,0.45)"; ctx.shadowBlur = Math.max(1, fs / 8);
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.translate(w / 2, h / 2); ctx.rotate(-Math.PI / 6);
  const stepX = fs * 7, stepY = fs * 4, reach = Math.hypot(w, h);
  for (let y = -reach, r = 0; y < reach; y += stepY, r++) for (let x = -reach + (r % 2) * stepX / 2; x < reach; x += stepX) ctx.fillText("redheart.in", x, y);
  ctx.restore();
  ctx.save();
  ctx.font = `700 ${Math.round(fs * 1.1)}px Arial, sans-serif`; ctx.textAlign = "right"; ctx.textBaseline = "bottom";
  ctx.shadowColor = "rgba(0,0,0,0.7)"; ctx.shadowBlur = Math.max(2, fs / 5);
  ctx.fillStyle = "rgba(255,255,255,0.88)";
  ctx.fillText("redheart.in", w - fs * 0.5, h - fs * 0.4);
  ctx.restore();
}
async function shrinkImage(file, maxSide, quality) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  stampWatermark(ctx, w, h);
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", quality));
  if (!blob) throw new Error("Could not process this image");
  return blob;
}
const putBlob = (path, blob, onProgress) => {
  const task = uploadBytesResumable(ref(storage, path), blob, { contentType: "image/jpeg", cacheControl: "public,max-age=31536000" });
  return new Promise((resolve, reject) => {
    task.on("state_changed", (s) => onProgress(Math.round((s.bytesTransferred / s.totalBytes) * 100)), reject, () => getDownloadURL(task.snapshot.ref).then(resolve, reject));
  });
};

/** Compress one customer photo (1000 px, quality 70) plus a 320 px thumbnail, upload both, return { url, thumb } */
export async function uploadReviewImage(orderId, file, onProgress = () => {}) {
  if (!file.type.startsWith("image/")) throw new Error("Please choose an image file");
  if (file.size > 30 * 1024 * 1024) throw new Error("Image is too large (30 MB max)");
  const [full, small] = await Promise.all([shrinkImage(file, 1000, 0.7), shrinkImage(file, 320, 0.7)]);
  const base = `review-images/${orderId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const [url, thumb] = await Promise.all([putBlob(`${base}.jpg`, full, onProgress), putBlob(`${base}-thumb.jpg`, small, () => {})]);
  return { url, thumb };
}

/**
 * Utility to build query string from filters
 */
const buildQueryString = (params) => {
  const query = new URLSearchParams();
  for (const key in params) {
    if (params[key] !== undefined && params[key] !== null && params[key] !== "") {
      query.append(key, params[key]);
    }
  }
  return query.toString();
};

/**
 * --------------------
 * Admin Order APIs
 * --------------------
 */

/**
 * Fetch all orders (admin only)
 * @param {Object} filters - optional filters like status, userId, date range
 */
export const fetchAllOrdersAdmin = async (filters = {}) => {
  try {
    const queryString = buildQueryString(filters);
    const response = await Get(`/orders${queryString ? `?${queryString}` : ""}`);
    return response.data;
  } catch (error) {
    console.error("Error fetching all orders (admin):", error);
    return [];
  }
};

/**
 * Update order status (admin only)
 * @param {string} orderId - ID of the order
 * @param {string} status - new status (e.g., "pending", "shipped", "delivered")
 */
export const updateOrderStatusAdmin = async (orderId, status) => {
  try {
    const response = await Patch(`/orders/admin/${orderId}/status`, { status });
    return response.data;
  } catch (error) {
    console.error("Error updating order status (admin):", error);
    return null;
  }
};

/** Extra money collected from the customer (raises the order total everywhere) */
export const addExtraCharge = async (orderId, body) => (await Post(`/orders/admin/${orderId}/extra-charge`, body)).data;
export const removeExtraCharge = async (orderId, chargeId) => (await Delete(`/orders/admin/${orderId}/extra-charge/${chargeId}`)).data;

/** Customer review + photos entered by staff for one product of an order (shows on that product's page) */
export const saveOrderReview = async (orderId, body) => (await Post(`/orders/admin/${orderId}/review`, body)).data;
export const deleteOrderReview = async (orderId, productId) => (await Delete(`/orders/admin/${orderId}/review/${encodeURIComponent(productId)}`)).data;
