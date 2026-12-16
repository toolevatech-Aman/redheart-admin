import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Search, Phone, Mail, MapPin, Copy, Check, ChevronDown, ChevronUp,
  Package, IndianRupee, Truck, Clock, RefreshCw, MessageCircle, User, Bell, BellOff, X, Plus,
} from "lucide-react";
import { fetchAllOrdersAdmin, updateOrderStatusAdmin } from "../../service/order";
import AssignVendorModal from "./AssignVendorModal";
import PaymentActions from "./PaymentActions";
import ExtraCharges from "./ExtraCharges";
import OrderReviews from "./OrderReviews";

const POLL_MS = 20000;
const SEARCH_DEBOUNCE_MS = 400;

// Loud phone-style ring synthesized via Web Audio API — no external sound file to host.
// A bright two-tone "brrring" (bursts of 880/1100 Hz with a buzzy square wave) repeated
// for about 5 seconds at full volume, so it is hard to miss in a busy office.
const RING_CYCLES = 4;      // number of ring bursts
const RING_CYCLE_S = 1.25;  // length of one ring + pause
function playChime(ctx) {
  if (!ctx) return;
  try {
    if (ctx.state === "suspended") ctx.resume();
    const now = ctx.currentTime + 0.02;
    // Compressor lets us push the level high without harsh clipping.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.knee.value = 6; comp.ratio.value = 8;
    const master = ctx.createGain();
    master.gain.value = 1.25;
    comp.connect(master).connect(ctx.destination);
    for (let c = 0; c < RING_CYCLES; c++) {
      const base = now + c * RING_CYCLE_S;
      // one ring burst = 8 quick alternations between two tones (~0.8 s), then a short pause
      for (let i = 0; i < 8; i++) {
        const t = base + i * 0.1;
        const freq = i % 2 === 0 ? 880 : 1100;
        ["square", "sawtooth"].forEach((type, k) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = type;
          osc.frequency.value = k === 0 ? freq : freq / 2;
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.exponentialRampToValueAtTime(k === 0 ? 0.9 : 0.6, t + 0.008);
          gain.gain.setValueAtTime(k === 0 ? 0.9 : 0.6, t + 0.085);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.098);
          osc.connect(gain).connect(comp);
          osc.start(t);
          osc.stop(t + 0.1);
        });
      }
    }
  } catch { /* ignore — audio isn't critical */ }
}

const STATUS_OPTIONS = ["Pending", "Accepted", "InTransit", "Out Of Delivery", "Delivered", "Cancelled"];

const STATUS_STYLES = {
  Pending:           "bg-amber-50 text-amber-700 border-amber-200",
  Accepted:          "bg-blue-50 text-blue-700 border-blue-200",
  InTransit:         "bg-indigo-50 text-indigo-700 border-indigo-200",
  "Out Of Delivery": "bg-purple-50 text-purple-700 border-purple-200",
  Delivered:         "bg-green-50 text-green-700 border-green-200",
  Cancelled:         "bg-red-50 text-red-600 border-red-200",
};

const PAGE_SIZE = 20;

// ── Date helpers ─────────────────────────────────────────────────────────────
const fmtDeliveryDate = (d) => {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date)) return "—";
  return date.toLocaleDateString("en-IN", {
    weekday: "short", day: "numeric", month: "short", year: "numeric",
    timeZone: "Asia/Kolkata",
  });
};

const fmtDateTime = (d) => {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date)) return "—";
  return date.toLocaleString("en-IN", {
    day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true,
    timeZone: "Asia/Kolkata",
  });
};

const startOfToday = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };

const deliveryBadge = (order) => {
  if (!order.deliveryDate) return null;
  const d = new Date(order.deliveryDate);
  if (isNaN(d)) return null;
  const today = startOfToday();
  const dd = new Date(d); dd.setHours(0, 0, 0, 0);
  const done = ["Delivered", "Cancelled"].includes(order.orderStatus);
  if (dd.getTime() === today.getTime() && !done)
    return <span className="ml-2 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-green-600 text-white rounded-full">Today</span>;
  if (dd < today && !done)
    return <span className="ml-2 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-red-600 text-white rounded-full">Overdue</span>;
  return null;
};

const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;

const waLink = (phone) => {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, "");
  const full = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${full}`;
};

// ── Component ────────────────────────────────────────────────────────────────
const AdminOrdersFull = () => {
  const navigate = useNavigate();
  const [orders, setOrders]           = useState([]);
  const [pagination, setPagination]   = useState(null);
  const [stats, setStats]             = useState({ total: 0, revenue: 0, pending: 0, deliverToday: 0, deliverTomorrow: 0, overdue: 0 });
  const [page, setPage]               = useState(1);
  const [loading, setLoading]         = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError]             = useState(null);
  const [updatingId, setUpdatingId]   = useState(null);
  const [expanded, setExpanded]       = useState([]);
  const [copiedId, setCopiedId]       = useState(null);
  const [vendorModalOrder, setVendorModalOrder] = useState(null);

  // Filters — rawQuery is what the input shows; query is the debounced value
  // actually sent to the server, so every keystroke doesn't trigger a fetch.
  const [rawQuery, setRawQuery]       = useState("");
  const [query, setQuery]             = useState("");
  const [statusFilter, setStatus]     = useState("All");
  const [payFilter, setPayFilter]     = useState("All");
  const [deliveryFilter, setDeliveryFilter] = useState(""); // "", "today", "tomorrow", "overdue"
  const [dateFilter, setDateFilter]   = useState("");       // YYYY-MM-DD (India date)

  useEffect(() => {
    const t = setTimeout(() => setQuery(rawQuery), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [rawQuery]);

  // New-order alerts (toast + chime)
  const [toasts, setToasts]           = useState([]);
  const [soundOn, setSoundOn]         = useState(true);
  const seenIdsRef  = useRef(null); // null until first load, so existing orders never alert
  const audioCtxRef = useRef(null);
  const soundOnRef  = useRef(true); // mirrors soundOn — the poll interval's closure would otherwise never see toggle updates
  useEffect(() => { soundOnRef.current = soundOn; }, [soundOn]);

  const pushToast = (order, kind = "new") => {
    const id = `${order._id || Math.random()}-${kind}`;
    setToasts((prev) => [...prev, { id, order, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 8000);
  };
  const dismissToast = (id) => setToasts((prev) => prev.filter((t) => t.id !== id));

  // Fetches a page of orders under the current search/status/payment filters.
  // append=true adds onto the existing list ("Load more"); otherwise it
  // replaces it (new search/filter, or page 1 on mount/refresh).
  const fetchOrders = async (pageToLoad, { append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setError(null);
    try {
      const response = await fetchAllOrdersAdmin({
        page: pageToLoad, limit: PAGE_SIZE,
        search: query || undefined,
        status: statusFilter !== "All" ? statusFilter : undefined,
        paymentMode: payFilter !== "All" ? payFilter : undefined,
        delivery: deliveryFilter || undefined,
        deliveryDate: !deliveryFilter && dateFilter ? dateFilter : undefined,
      });
      if (response.success) {
        setOrders((prev) => (append ? [...prev, ...response.data] : response.data));
        setPagination(response.pagination);
        setStats(response.stats);
        setPage(pageToLoad);
      } else setError("Failed to fetch orders");
    } catch (err) {
      console.error(err);
      setError("Something went wrong while fetching orders");
    }
    if (append) setLoadingMore(false); else setLoading(false);
  };

  // Re-fetch from page 1 whenever search/status/payment filters change.
  useEffect(() => {
    fetchOrders(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, statusFilter, payFilter, deliveryFilter, dateFilter]);

  // New-order polling is deliberately independent of the displayed, filtered,
  // paginated `orders` list above — it always checks the latest unfiltered
  // page 1 (newest first) so an alert never depends on what the admin
  // happens to be viewing, and never overwrites their current page/search.
  useEffect(() => {
    const pollForNewOrders = async () => {
      try {
        const response = await fetchAllOrdersAdmin({ page: 1, limit: PAGE_SIZE });
        if (!response.success) return;
        const incoming = response.data;
        if (seenIdsRef.current) {
          // An unpaid order that staff just created isn't "new" to them; they get an alert when it is paid instead.
          const newOnes = incoming.filter((o) => !seenIdsRef.current.has(o._id) && !(o.source === "manual" && o.paymentStatus === "PENDING"));
          const paidNow = incoming.filter((o) => seenIdsRef.current.get(o._id) === "PENDING" && o.paymentStatus === "PAID");
          if (newOnes.length + paidNow.length > 0) {
            newOnes.forEach((o) => pushToast(o, "new"));
            paidNow.forEach((o) => pushToast(o, "paid"));
            if (soundOnRef.current) playChime(audioCtxRef.current);
          }
        }
        seenIdsRef.current = new Map(incoming.map((o) => [o._id, o.paymentStatus]));
      } catch (err) { console.error(err); }
    };

    pollForNewOrders();
    // Unlock the AudioContext on the first user gesture — browsers block audio
    // that isn't triggered by interaction until then.
    const unlock = () => {
      if (!audioCtxRef.current) {
        try { audioCtxRef.current = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* ignore */ }
      }
      document.removeEventListener("click", unlock);
    };
    document.addEventListener("click", unlock);

    const interval = setInterval(pollForNewOrders, POLL_MS);
    return () => { clearInterval(interval); document.removeEventListener("click", unlock); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleStatusChange = async (orderId, newStatus) => {
    setUpdatingId(orderId);
    try {
      const response = await updateOrderStatusAdmin(orderId, newStatus);
      if (response.success) {
        setOrders((prev) =>
          prev.map((o) => (o.orderId === orderId ? { ...o, orderStatus: newStatus } : o))
        );
      } else alert("Failed to update status");
    } catch (err) {
      console.error(err);
      alert("Something went wrong while updating status");
    }
    setUpdatingId(null);
  };

  const toggle = (id) =>
    setExpanded((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const applyExtra = (u) => setOrders((prev) => prev.map((o) => (o.orderId === u.orderId ? { ...o, totalPrice: u.totalPrice, extraAmount: u.extraAmount, extraCharges: u.extraCharges } : o)));

  const applyReviews = (u) => setOrders((prev) => prev.map((o) => (o.orderId === u.orderId ? { ...o, adminReviews: u.adminReviews } : o)));

  const applyPayment = (updated) => {
    if (!updated?.orderId) return;
    const keep = ["paymentStatus", "orderStatus", "paymentMode", "paymentLinkId", "paymentLinkUrl", "paymentLinkStatus", "paymentLinkExpiresAt", "paidAt", "paymentChannel", "paymentReference", "razorpayPaymentId"];
    setOrders((prev) => prev.map((o) => (o.orderId === updated.orderId ? { ...o, ...Object.fromEntries(keep.filter((k) => k in updated).map((k) => [k, updated[k]])) } : o)));
  };

  const copyId = (id) => {
    navigator.clipboard?.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  if (loading)
    return (
      <div className="flex flex-col items-center justify-center py-24 text-gray-500">
        <RefreshCw className="w-8 h-8 animate-spin mb-3 text-rose-500" />
        Loading orders…
      </div>
    );

  if (error)
    return (
      <div className="max-w-lg mx-auto mt-16 p-6 bg-red-50 border border-red-200 rounded-xl text-center">
        <p className="text-red-700 mb-4">{error}</p>
        <button onClick={() => fetchOrders(1)} className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm">Retry</button>
      </div>
    );

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto">
      {/* New-order toast stack */}
      <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 w-80">
        {toasts.map(({ id, order, kind }) => (
          <div key={id} className="bg-white border-2 border-rose-200 rounded-xl shadow-lg p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-rose-600 font-bold text-sm">
                <Bell className="w-4 h-4" /> {kind === "paid" ? "Payment received!" : "New Order!"}
              </div>
              <button onClick={() => dismissToast(id)} className="text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm font-mono text-gray-800 mt-1">{order.orderId}</p>
            <p className="text-sm text-gray-600">
              {order.shippingAddress?.firstName || order.user?.name || "Customer"} · {inr(order.totalPrice)}
            </p>
          </div>
        ))}
      </div>

      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <h2 className="text-2xl font-bold text-gray-900">Orders</h2>
        <div className="flex items-center gap-2">
          <button
            onClick={() => navigate("/orders/new")}
            className="flex items-center gap-2 px-3 py-2 text-sm bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-semibold"
          >
            <Plus className="w-4 h-4" /> Create order
          </button>
          <button
            onClick={() => { if (!soundOn) { if (!audioCtxRef.current) { try { audioCtxRef.current = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* ignore */ } } playChime(audioCtxRef.current); } setSoundOn((v) => !v); }}
            title={soundOn ? "New-order ringing alert: on (click to turn off)" : "New-order ringing alert: off (click to turn on and hear it)"}
            className={`flex items-center gap-2 px-3 py-2 text-sm border rounded-lg ${soundOn ? "border-rose-200 bg-rose-50 text-rose-600" : "border-gray-300 hover:bg-gray-50"}`}
          >
            {soundOn ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
          </button>
          <button
            onClick={() => fetchOrders(1)}
            className="flex items-center gap-2 px-3 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            <RefreshCw className="w-4 h-4" /> Refresh
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3 mb-6">
        {[
          { label: "Total Orders", value: stats.total, icon: Package, color: "text-gray-700" },
          { label: "Revenue", value: inr(stats.revenue), icon: IndianRupee, color: "text-emerald-600" },
          { label: "Pending", value: stats.pending, icon: Clock, color: "text-amber-600" },
          { label: "Deliver Today", value: stats.deliverToday, icon: Truck, color: "text-green-600", filter: "today" },
          { label: "Deliver Tomorrow", value: stats.deliverTomorrow, icon: Truck, color: "text-blue-600", filter: "tomorrow" },
          { label: "Overdue", value: stats.overdue, icon: Clock, color: "text-red-600", filter: "overdue" },
        ].map(({ label, value, icon: Icon, color, filter }) => (
          <div
            key={label}
            onClick={filter ? () => { setDateFilter(""); setDeliveryFilter(deliveryFilter === filter ? "" : filter); } : undefined}
            className={`bg-white border rounded-xl p-3 shadow-sm ${filter ? "cursor-pointer hover:border-rose-300" : ""} ${filter && deliveryFilter === filter ? "border-rose-500 ring-2 ring-rose-200" : "border-gray-200"}`}
          >
            <div className="flex items-center gap-2 text-xs text-gray-500 mb-1">
              <Icon className={`w-3.5 h-3.5 ${color}`} /> {label}
            </div>
            <p className={`text-lg font-bold ${color}`}>{value}</p>
          </div>
        ))}
      </div>

      {/* Search + filters */}
      <div className="flex flex-col md:flex-row gap-3 mb-5">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={rawQuery}
            onChange={(e) => setRawQuery(e.target.value)}
            placeholder="Search order ID, customer, phone, product, city…"
            className="w-full pl-9 pr-3 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-rose-400"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatus(e.target.value)}
          className="px-3 py-2.5 border border-gray-300 rounded-lg text-sm bg-white"
        >
          <option value="All">All Statuses</option>
          {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <div className="flex items-center gap-1">
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => { setDeliveryFilter(""); setDateFilter(e.target.value); }}
            title="Filter by delivery date"
            className="px-3 py-2.5 border border-gray-300 rounded-lg text-sm bg-white"
          />
          {(dateFilter || deliveryFilter) && (
            <button
              onClick={() => { setDateFilter(""); setDeliveryFilter(""); }}
              className="px-2 py-2.5 text-xs text-rose-600 hover:underline whitespace-nowrap"
            >Clear</button>
          )}
        </div>
        <select
          value={payFilter}
          onChange={(e) => setPayFilter(e.target.value)}
          className="px-3 py-2.5 border border-gray-300 rounded-lg text-sm bg-white"
        >
          <option value="All">All Payments</option>
          <option value="cod">COD</option>
          <option value="online">Online</option>
        </select>
      </div>

      <p className="text-xs text-gray-400 mb-3">
        Showing {orders.length} of {pagination?.total ?? 0} order{pagination?.total !== 1 && "s"}
        {deliveryFilter && ` · delivery: ${deliveryFilter}`}{!deliveryFilter && dateFilter && ` · delivery date: ${dateFilter}`}
      </p>

      {/* Orders */}
      {orders.length === 0 ? (
        <p className="text-center py-16 text-gray-400">No orders match.</p>
      ) : (
        orders.map((order) => {
          const isExpanded = expanded.includes(order._id);
          const customer = order.user;
          const custName =
            customer?.name ||
            [order.shippingAddress?.firstName, order.shippingAddress?.lastName].filter(Boolean).join(" ") ||
            "Unknown";
          const custPhone = customer?.phone || order.shippingAddress?.phone;

          return (
            <div key={order._id} className="bg-white border border-gray-200 rounded-xl mb-4 shadow-sm overflow-hidden">
              {/* ── Card header ── */}
              <div className="p-4 md:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-gray-900">{order.orderId}</span>
                      <button onClick={() => copyId(order.orderId)} title="Copy order ID"
                        className="text-gray-400 hover:text-gray-700">
                        {copiedId === order.orderId
                          ? <Check className="w-3.5 h-3.5 text-green-600" />
                          : <Copy className="w-3.5 h-3.5" />}
                      </button>
                      <span className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-full border ${STATUS_STYLES[order.orderStatus] || "bg-gray-50 text-gray-600 border-gray-200"}`}>
                        {order.orderStatus}
                      </span>
                      <span className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-full ${order.paymentMode === "cod" ? "bg-orange-100 text-orange-700" : "bg-emerald-100 text-emerald-700"}`}>
                        {(order.paymentMode || "").toUpperCase()}
                      </span>
                      {order.customerType === "repeat" ? (
                        <span title={`This customer's order number ${order.orderSeq}`} className="px-2 py-0.5 text-[10px] font-bold uppercase rounded-full bg-rose-100 text-rose-700">Repeat · #{order.orderSeq}</span>
                      ) : (
                        <span title="This customer's first order" className="px-2 py-0.5 text-[10px] font-bold uppercase rounded-full bg-purple-100 text-purple-700">New customer</span>
                      )}
                      {order.source === "manual" && order.paymentStatus === "PENDING" && (
                        <span className="px-2 py-0.5 text-[10px] font-bold uppercase rounded-full bg-amber-100 text-amber-700">Unpaid</span>
                      )}
                      {order.source === "manual" && (
                        <span title={`Created by staff${order.orderChannel ? ` · ${order.orderChannel}` : ""}`} className="px-2 py-0.5 text-[10px] font-bold uppercase rounded-full bg-violet-100 text-violet-700">
                          Manual{order.orderChannel ? ` · ${order.orderChannel}` : ""}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-400 mt-1">Placed {fmtDateTime(order.createdAt)}</p>
                  </div>

                  <div className="text-right">
                    <p className="text-lg font-bold text-gray-900">{inr(order.totalPrice)}</p>
                    {Number(order.extraAmount) > 0 && <p className="text-[11px] font-semibold text-blue-600">incl. {inr(order.extraAmount)} extra</p>}
                    <p className="text-xs text-gray-500 flex items-center justify-end gap-1">
                      <Truck className="w-3 h-3" />
                      {fmtDeliveryDate(order.deliveryDate)}
                      {order.deliverySlot ? ` · ${order.deliverySlot}` : ""}
                      {deliveryBadge(order)}
                    </p>
                  </div>
                </div>

                {/* ── Customer strip ── */}
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 bg-gray-50 border border-gray-100 rounded-lg px-3 py-2 text-sm">
                  <span className="flex items-center gap-1.5 font-medium text-gray-800">
                    <User className="w-3.5 h-3.5 text-gray-400" /> {custName}
                  </span>
                  {custPhone && (
                    <>
                      <a href={`tel:${custPhone}`} className="flex items-center gap-1 text-blue-600 hover:underline">
                        <Phone className="w-3.5 h-3.5" /> {custPhone}
                      </a>
                      <a href={waLink(custPhone)} target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-1 text-green-600 hover:underline">
                        <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                      </a>
                    </>
                  )}
                  {customer?.email && (
                    <a href={`mailto:${customer.email}`} className="flex items-center gap-1 text-gray-600 hover:underline">
                      <Mail className="w-3.5 h-3.5" /> {customer.email}
                    </a>
                  )}
                  <span className="flex items-center gap-1 text-gray-500">
                    <MapPin className="w-3.5 h-3.5" /> {order.shippingAddress?.city}{order.shippingAddress?.state ? `, ${order.shippingAddress.state}` : ""}
                  </span>
                </div>

                {/* ── Items ── */}
                <div className="mt-3 space-y-2">
                  {(order.cartItems || []).map((item) => (
                    <div key={item._id} className="flex items-center gap-3">
                      <a
                        href={item.product_url || item.image_url}
                        target="_blank" rel="noopener noreferrer"
                        title={item.product_url ? "Open product page" : "Open image"}
                      >
                        <img src={item.image_url} alt={item.name} width={52} height={52}
                          className="w-13 h-13 rounded-lg object-cover border border-gray-200 hover:opacity-80"
                          style={{ width: 52, height: 52 }} />
                      </a>
                      <div className="min-w-0 flex-1">
                        {item.product_url ? (
                          <a href={item.product_url} target="_blank" rel="noopener noreferrer"
                            className="text-sm font-medium text-gray-900 hover:text-rose-600 hover:underline truncate block">
                            {item.name}
                          </a>
                        ) : (
                          <p className="text-sm font-medium text-gray-900 truncate">{item.name}</p>
                        )}
                        <p className="text-xs text-gray-500">
                          {item.variant_name ? `${item.variant_name} · ` : ""}Qty {item.quantity} · {inr(item.selling_price)}
                          {item.add_ons?.length > 0 && ` · ${item.add_ons.length} add-on${item.add_ons.length > 1 ? "s" : ""}`}
                        </p>
                        {item.is_custom && (
                          <p className="mt-1 text-xs text-gray-600"><span className="inline-block rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 mr-1">Custom</span>{item.description}</p>
                        )}
                        {item.cake_message && (
                          <p className="mt-1 inline-block rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-xs font-semibold text-amber-900">
                            🎂 Message on cake: “{item.cake_message}”
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* ── Actions row ── */}
                <div className="mt-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <select
                      value={order.orderStatus}
                      onChange={(e) => handleStatusChange(order.orderId, e.target.value)}
                      disabled={updatingId === order.orderId}
                      className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm bg-white"
                    >
                      {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                    {updatingId === order.orderId && <span className="text-xs text-gray-400">Updating…</span>}
                    {(() => {
                      const assignedItems = (order.itemVendors || []).filter((iv) => iv.vendorId).length;
                      const totalItems = (order.cartItems || []).length;
                      const hasWholeOrder = !!order.vendor?.vendorId;
                      const hasSplit = assignedItems > 0;
                      const label = hasWholeOrder ? order.vendor.name
                        : hasSplit ? `${assignedItems}/${totalItems} items assigned`
                        : "Assign Vendor";
                      const isDone = hasWholeOrder || (hasSplit && assignedItems === totalItems);
                      return (
                        <button onClick={() => setVendorModalOrder(order)}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border
                            ${isDone ? "border-green-200 bg-green-50 text-green-700" : hasSplit ? "border-amber-200 bg-amber-50 text-amber-700" : "border-gray-300 text-gray-600 hover:bg-gray-50"}`}>
                          <Truck className="w-3.5 h-3.5" />
                          {label}
                        </button>
                      );
                    })()}
                  </div>
                  <button onClick={() => toggle(order._id)}
                    className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800">
                    {isExpanded ? <>Less <ChevronUp className="w-4 h-4" /></> : <>Details <ChevronDown className="w-4 h-4" /></>}
                  </button>
                </div>
                <PaymentActions order={order} phone={custPhone} onUpdated={applyPayment} />
              </div>

              {/* ── Expanded detail ── */}
              {isExpanded && (
                <div className="border-t border-gray-100 bg-gray-50/60 p-4 md:p-5 grid grid-cols-1 md:grid-cols-2 gap-5 text-sm">
                  <div>
                    <h4 className="font-semibold text-gray-800 mb-1.5">Shipping Address</h4>
                    <p className="text-gray-600 leading-relaxed">
                      {order.shippingAddress?.firstName} {order.shippingAddress?.lastName}<br />
                      {order.shippingAddress?.street}<br />
                      {order.shippingAddress?.city}, {order.shippingAddress?.state} {order.shippingAddress?.postalCode}<br />
                      {order.shippingAddress?.country} · {order.shippingAddress?.phone}
                    </p>
                    {order.orderNote && (
                      <>
                        <h4 className="font-semibold text-gray-800 mt-3 mb-1.5">Order Note</h4>
                        <p className="text-gray-600 italic">"{order.orderNote}"</p>
                      </>
                    )}
                  </div>

                  <div>
                    <h4 className="font-semibold text-gray-800 mb-1.5">Payment Breakdown</h4>
                    <div className="space-y-1 text-gray-600">
                      <div className="flex justify-between"><span>Products</span><span>{inr(order.totalProductPrice)}</span></div>
                      <div className="flex justify-between"><span>Shipping</span><span>{inr(order.shippingCharges)}</span></div>
                      {order.coupanApplied && (
                        <div className="flex justify-between text-green-600">
                          <span>Coupon ({order.coupanApplied})</span><span>−{inr(order.coupanDiscount)}</span>
                        </div>
                      )}
                      {Number(order.extraAmount) > 0 && (
                        <div className="flex justify-between text-blue-700">
                          <span>Extra amount received</span><span>+{inr(order.extraAmount)}</span>
                        </div>
                      )}
                      <div className="flex justify-between font-bold text-gray-900 border-t border-gray-200 pt-1 mt-1">
                        <span>Total</span><span>{inr(order.totalPrice)}</span>
                      </div>
                      <div className="flex justify-between pt-1">
                        <span>Payment</span>
                        <span>{(order.paymentMode || "").toUpperCase()} · {order.paymentStatus}</span>
                      </div>
                      {order.razorpayPaymentId && (
                        <div className="flex justify-between">
                          <span>Razorpay ID</span><span className="font-mono text-xs">{order.razorpayPaymentId}</span>
                        </div>
                      )}
                    </div>

                    <ExtraCharges order={order} onUpdated={applyExtra} />

                    {/* Add-ons detail */}
                    {(order.cartItems || []).some((i) => i.add_ons?.length > 0) && (
                      <>
                        <h4 className="font-semibold text-gray-800 mt-3 mb-1.5">Add-ons</h4>
                        {(order.cartItems || []).flatMap((i) => i.add_ons || []).map((add) => (
                          <div key={add._id} className="flex items-center gap-2 mb-1.5">
                            <img src={add.image_url} alt={add.name} className="w-8 h-8 rounded object-cover border border-gray-200" />
                            <span className="text-gray-600">{add.name} × {add.quantity} ({inr(add.selling_price)})</span>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                  <OrderReviews order={order} onChange={applyReviews} />
                </div>
              )}
            </div>
          );
        })
      )}

      {/* Load more */}
      {pagination && page < pagination.totalPages && (
        <div className="text-center mt-2 mb-8">
          <button
            onClick={() => fetchOrders(page + 1, { append: true })}
            disabled={loadingMore}
            className="px-5 py-2.5 border border-gray-300 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-50"
          >
            {loadingMore ? "Loading…" : `Load more (${pagination.total - orders.length} remaining)`}
          </button>
        </div>
      )}

      {vendorModalOrder && (
        <AssignVendorModal
          order={vendorModalOrder}
          onClose={() => setVendorModalOrder(null)}
          onAssigned={(updatedOrder) => {
            setOrders((prev) => prev.map((o) => (o.orderId === updatedOrder.orderId
              ? { ...o, vendor: updatedOrder.vendor, itemVendors: updatedOrder.itemVendors }
              : o)));
            setVendorModalOrder((prev) => (prev ? { ...prev, vendor: updatedOrder.vendor, itemVendors: updatedOrder.itemVendors } : prev));
          }}
        />
      )}
    </div>
  );
};

export default AdminOrdersFull;
