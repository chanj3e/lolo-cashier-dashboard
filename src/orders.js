'use strict';

/* The order itself: what an order is, how it is priced, and the day totals. */

const fs = require('fs');
const { ORDERS_FILE, DATA_DIR, KEEP_ORDERS } = require('./config');
const { cleanText } = require('./text');
const log = require('./log');

let state = { orders: [], seq: 0 };
let saveTimer = null;

function loadState() {
  try {
    const raw = fs.readFileSync(ORDERS_FILE, 'utf8');
    const o = JSON.parse(raw);
    if (o && Array.isArray(o.orders)) state = { orders: o.orders, seq: o.seq || 0 };
  } catch (e) {
    if (e.code !== 'ENOENT') log.error('مش قادر أقرا orders.json: ' + e.message);
  }
}

function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = ORDERS_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ seq: state.seq, orders: state.orders.slice(-KEEP_ORDERS) }, null, 1));
      fs.renameSync(tmp, ORDERS_FILE);
    } catch (e) {
      log.error('مش قادر أحفظ orders.json: ' + e.message);
    }
  }, 150);
}

function listOrders() {
  return state.orders;
}

function findOrder(id) {
  return state.orders.find((o) => o.id === id) || null;
}

function addOrder(order) {
  state.orders.push(order);
}

function dayKey(d) {
  const x = d || new Date();
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}

function nextNumber() {
  const today = dayKey();
  const todays = state.orders.filter((o) => o.dayKey === today);
  const max = todays.reduce((m, o) => Math.max(m, o.number || 0), 0);
  return max + 1;
}

function stats() {
  const today = dayKey();
  const todays = state.orders.filter((o) => o.dayKey === today);
  const accepted = todays.filter((o) => o.status === 'accepted');
  const ready = todays.filter((o) => o.status === 'ready');
  return {
    dayKey: today,
    received: todays.length,
    pending: todays.filter((o) => o.status === 'pending').length,
    accepted: accepted.length,
    preparing: accepted.length,
    ready: ready.length,
    rejected: todays.filter((o) => o.status === 'rejected').length,
    sales: accepted.concat(ready).reduce((s, o) => s + (Number(o.total) || 0), 0)
  };
}

function normalizeLine(l) {
  const qty = Math.max(1, Math.min(99, Number(l.qty) || 1));
  const combo = Array.isArray(l.combo)
    ? l.combo.map((c) => ({ name: cleanText(c.name || c.nameAr, 80), qty: Math.max(1, Number(c.qty) || 1), price: c.price == null ? null : Number(c.price) })).filter((c) => c.name)
    : [];
  const extras = Array.isArray(l.extras)
    ? l.extras.map((e) => (typeof e === 'string' ? { name: cleanText(e, 80), price: null } : { name: cleanText(e.name || e.nameAr, 80), price: e.price == null ? null : Number(e.price) })).filter((e) => e.name)
    : [];
  const unit = l.price != null ? Number(l.price) : (l.unitPrice != null ? Number(l.unitPrice) : null);
  return {
    itemId: cleanText(l.itemId || l.id, 80),
    name: cleanText(l.name || l.nameAr || l.title, 120) || 'صنف',
    variant: cleanText(l.variant || l.size || l.meatLabel, 60),
    opt: cleanText(l.opt || l.choice, 60),
    extras,
    combo,
    meal: !!l.meal,
    notes: cleanText(l.notes || l.note, 300),
    qty,
    price: unit != null && isFinite(unit) ? unit : null,
    lineTotal: l.lineTotal != null ? Number(l.lineTotal) : (unit != null ? unit * qty : null)
  };
}

function buildOrder(raw, meta) {
  const lines = (Array.isArray(raw.lines) ? raw.lines : Array.isArray(raw.items) ? raw.items : []).map(normalizeLine);
  if (!lines.length) throw new Error('الأوردر مفيهوش أصناف');

  const subtotal = raw.subtotal != null ? Number(raw.subtotal) : lines.reduce((s, l) => s + (l.lineTotal || 0), 0);
  const total = subtotal; // مفيش توصيل ولا رسوم — الأوردر أصناف + بيانات العميل بس
  const cust = raw.customer || {};

  const now = new Date();
  state.seq += 1;
  return {
    id: 'ord-' + now.getTime().toString(36) + '-' + state.seq,
    number: nextNumber(),
    dayKey: dayKey(now),
    createdAt: now.toISOString(),
    receivedAt: now.toISOString(),
    source: meta.source || 'site',
    orderType: cleanText(raw.orderType || raw.type || 'app', 30) || 'app',
    customer: {
      name: cleanText(cust.name || raw.name, 120),
      phone: cleanText(cust.phone || raw.phone, 40),
      address: cleanText(cust.address || cust.addr || raw.address, 300),
      notes: cleanText(cust.notes || raw.notes, 300)
    },
    lines,
    subtotal: isFinite(subtotal) ? subtotal : 0,
    total: isFinite(total) ? total : 0,
    payment: cleanText(raw.payment || raw.paymentMethod || 'كاش عند التسليم', 60) || 'كاش عند التسليم',
    trial: !!raw.trialMode,
    status: 'pending',
    decidedAt: null,
    readyAt: null,
    decidedBy: '',
    rejectReason: ''
  };
}

/* أوردر تجريبي كامل — بيتبعت من زرار «أوردر تجريبي» في الداشبورد */
function demoOrder() {
  return {
    source: 'demo',
    orderType: 'delivery',
    trialMode: true,
    customer: { name: 'محمد أحمد', phone: '01012345678', address: '', notes: 'الجرس بايظ، كلمني' },
    lines: [
      {
        name: 'أورينتال تشيكن', variant: 'Rgular', qty: 1, price: 195,
        combo: [{ name: 'بيج كولا', qty: 2, price: 10 }, { name: 'بطاطس جبنة', qty: 1, price: 55 }],
        extras: [{ name: 'جبنة زيادة' }],
        notes: 'من غير مخلل'
      },
      { name: 'راب مسحب', variant: 'راب', qty: 2, price: 125, combo: [{ name: 'بطاطس عادي', qty: 1, price: 30 }] },
      { name: 'بيج كولا', qty: 1, price: 25 }
    ],
    payment: 'كاش عند التسليم'
  };
}

module.exports = {
  loadState,
  save,
  listOrders,
  findOrder,
  addOrder,
  dayKey,
  stats,
  buildOrder,
  demoOrder
};
