import React, { useState } from "react";
import { Star, ImagePlus, X, Check } from "lucide-react";
import { saveOrderReview, deleteOrderReview, uploadReviewImage } from "../../service/order";

const OCCASIONS = ["", "Birthday", "Anniversary", "Love and Romance", "Thank U", "Just Like That", "Congratulations", "Get Well Soon", "Sorry"];
const apiMessage = (err, fallback) => err?.response?.data?.message || err?.message || fallback;

// One card per product in the order. Staff add the customer's photo(s) and feedback here; saving puts a verified,
// already-approved review (customer's name + city + photos) on that product's page.
const ItemReview = ({ order, item, existing, onSaved, onRemoved }) => {
  const defaultName = [order.shippingAddress?.firstName, order.shippingAddress?.lastName].filter(Boolean).join(" ").trim();
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(existing?.rating || 5);
  const [title, setTitle] = useState(existing?.title || "");
  const [comment, setComment] = useState(existing?.comment || "");
  const [name, setName] = useState(existing?.name || defaultName);
  const [occasion, setOccasion] = useState(existing?.occasion || "");
  // [{ url, thumb }] — thumb is a small copy shown on phones (older reviews have none)
  const [images, setImages] = useState((existing?.images || []).map((url, i) => ({ url, thumb: existing?.thumbs?.[i] || "" })));
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const addFiles = async (files) => {
    setError("");
    for (const f of Array.from(files || [])) {
      if (images.length >= 8) { setError("Up to 8 images"); break; }
      setUploading((n) => n + 1);
      try {
        const img = await uploadReviewImage(order.orderId, f);
        setImages((prev) => [...prev, img]);
      } catch (e) { setError(apiMessage(e, "Image upload failed")); }
      setUploading((n) => n - 1);
    }
  };

  const save = async () => {
    setBusy(true); setError("");
    try {
      const r = await saveOrderReview(order.orderId, { productId: item.productId, rating, title, comment, name, occasion, images: images.map((i) => i.url), thumbs: images.map((i) => i.thumb) });
      onSaved(r.review); setOpen(false);
    } catch (e) { setError(apiMessage(e, "Could not save the review")); }
    setBusy(false);
  };
  const remove = async () => {
    if (!window.confirm("Remove this review from the product page?")) return;
    setBusy(true); setError("");
    try { await deleteOrderReview(order.orderId, item.productId); onRemoved(item.productId); setImages([]); setComment(""); setTitle(""); setOpen(false); }
    catch (e) { setError(apiMessage(e, "Could not remove")); }
    setBusy(false);
  };

  return (
    <div className="border border-gray-200 rounded-lg bg-white p-3">
      <div className="flex items-center gap-3">
        <img src={item.image_url} alt="" className="w-10 h-10 rounded object-cover border border-gray-200" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-gray-900 truncate">{item.name}</p>
          {existing ? (
            <p className="text-xs text-green-700 flex items-center gap-1"><Check className="w-3 h-3" /> Review live on the product page · {existing.rating}★ · {(existing.images || []).length} photo{(existing.images || []).length !== 1 && "s"}</p>
          ) : (
            <p className="text-xs text-gray-400">No review added yet</p>
          )}
        </div>
        <button onClick={() => setOpen((v) => !v)} className="px-3 py-1.5 text-xs font-semibold border border-gray-300 rounded-lg hover:bg-gray-50">
          {open ? "Close" : existing ? "Edit" : "Add review / photos"}
        </button>
      </div>

      {open && (
        <div className="mt-3 pt-3 border-t border-gray-100 space-y-3">
          <div>
            <p className="text-xs font-semibold text-gray-600 mb-1">Customer photos <span className="font-normal text-gray-400">(shrunk automatically before upload)</span></p>
            <div className="flex flex-wrap gap-2">
              {images.map(({ url: u, thumb }) => (
                <div key={u} className="relative">
                  <img src={thumb || u} alt="" className="w-16 h-16 rounded-lg object-cover border border-gray-200" />
                  <button onClick={() => setImages((p) => p.filter((x) => x.url !== u))} className="absolute -top-1.5 -right-1.5 bg-white border border-gray-300 rounded-full p-0.5 shadow"><X className="w-3 h-3" /></button>
                </div>
              ))}
              {uploading > 0 && <div className="w-16 h-16 rounded-lg border border-dashed border-gray-300 flex items-center justify-center text-[10px] text-gray-400">Uploading…</div>}
              {images.length < 8 && (
                <label className="w-16 h-16 rounded-lg border border-dashed border-gray-300 flex items-center justify-center cursor-pointer text-gray-400 hover:border-rose-300 hover:text-rose-500">
                  <ImagePlus className="w-5 h-5" />
                  <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
                </label>
              )}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-gray-600 mb-1">Rating</p>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" onClick={() => setRating(n)}><Star className={`w-5 h-5 ${n <= rating ? "fill-amber-400 text-amber-400" : "text-gray-300"}`} /></button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs text-gray-600">Customer name
              <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
            </label>
            <label className="text-xs text-gray-600">Occasion (optional)
              <select value={occasion} onChange={(e) => setOccasion(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white">
                {OCCASIONS.map((o) => <option key={o} value={o}>{o || "—"}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-xs text-gray-600">Headline (optional)
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Amazing Flowers" className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          </label>
          <label className="block text-xs text-gray-600">Review (what the customer said)
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          </label>
          <p className="text-[11px] text-gray-400">Shows on the product page under "{name || "customer"}"{order.shippingAddress?.city ? `, ${order.shippingAddress.city}` : ""}, as a verified review, right away.</p>
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex items-center gap-2">
            <button onClick={save} disabled={busy || uploading > 0} className="px-4 py-2 text-sm font-semibold text-white bg-rose-600 rounded-lg hover:bg-rose-700 disabled:opacity-50">
              {busy ? "Saving…" : existing ? "Update review" : "Publish review"}
            </button>
            {existing && <button onClick={remove} disabled={busy} className="px-3 py-2 text-sm text-red-600 hover:underline">Remove review</button>}
          </div>
        </div>
      )}
    </div>
  );
};

const OrderReviews = ({ order, onChange }) => {
  const items = (order.cartItems || []).filter((i) => i.productId);
  if (!items.length) return null;
  const reviews = order.adminReviews || [];
  return (
    <div className="md:col-span-2">
      <h4 className="font-semibold text-gray-800 mb-1.5">Customer photo and review</h4>
      <div className="space-y-2">
        {items.map((item) => {
          const existing = reviews.find((r) => String(r.productId) === String(item.productId));
          return (
            <ItemReview
              key={`${item.productId}-${existing?.updatedAt || "new"}`}
              order={order} item={item} existing={existing}
              onSaved={(r) => onChange({ orderId: order.orderId, adminReviews: [...reviews.filter((x) => String(x.productId) !== String(r.productId)), r] })}
              onRemoved={(pid) => onChange({ orderId: order.orderId, adminReviews: reviews.filter((x) => String(x.productId) !== String(pid)) })}
            />
          );
        })}
      </div>
    </div>
  );
};

export default OrderReviews;
