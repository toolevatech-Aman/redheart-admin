import { Get, Patch, Post, Delete } from "./axiosService";
import { ref, uploadBytesResumable, getDownloadURL } from "firebase/storage";
import { storage } from "../firebase";

/** Upload one customer photo to Firebase Storage and return its public URL */
export function uploadReviewImage(orderId, file, onProgress = () => {}) {
  if (!file.type.startsWith("image/")) return Promise.reject(new Error("Please choose an image file"));
  if (file.size > 10 * 1024 * 1024) return Promise.reject(new Error("Images must be under 10 MB"));
  const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-80);
  const task = uploadBytesResumable(ref(storage, `review-images/${orderId}/${Date.now()}-${safe}`), file);
  return new Promise((resolve, reject) => {
    task.on("state_changed", (s) => onProgress(Math.round((s.bytesTransferred / s.totalBytes) * 100)), reject, () => getDownloadURL(task.snapshot.ref).then(resolve, reject));
  });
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
