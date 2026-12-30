/* ============================================================================
   lolo-dashboard/server.js
   سيرفر محلي لداشبورد كاشير لولو.

   - يقدّم ملفات الداشبورد (cashier.html + menu-data.js)
   - يستقبل أوردرات الموقع على POST /api/orders
   - يبعت الأوردرات لايف للداشبورد على GET /api/stream (SSE)
   - يقبل/يرفض على POST /api/orders/:id/accept و /reject
   - يحفظ كل حاجة في data/orders.json عشان لو الجهاز قفل الأوردر يفضل موجود

   تشغيل:  node server.js        (بورت 8080 افتراضي، غيّره بـ PORT=9000)
   ========================================================================== */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 8080);
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const SEC_FILE = path.join(DATA_DIR, 'security.json');
/* كود الحماية. لو مش متحدد في البيئة بيتولّد أول تشغيل وبيتحفظ في data/security.json.
   مفيش حالة «مفيش توكن»: الداشبورد مقفول دايمًا على أي حد مش معاه الكود. */
let TOKEN = process.env.DASHBOARD_TOKEN || '';
const KEEP_ORDERS = 300;

/* ------------------------------- store ---------------------------------- */

let state = { orders: [], seq: 0 };
let saveTimer = null;

/* كود الحماية: من البيئة لو موجود، وإلا من data/security.json، وإلا بيتولّد ويتحفظ. */
function loadSecurity() {
  if (TOKEN) return;
  try {
    const o = JSON.parse(fs.readFileSync(SEC_FILE, 'utf8'));
    if (o && typeof o.token === 'string' && o.token) { TOKEN = o.token; return; }
  } catch (e) { if (e.code !== 'ENOENT') console.error('مش قادر أقرا security.json:', e.message); }
  TOKEN = crypto.randomBytes(24).toString('hex');
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SEC_FILE, JSON.stringify({ token: TOKEN }, null, 1), { mode: 0o600 });
  } catch (e) { console.error('مش قادر أحفظ security.json:', e.message); }
}

/* كل طلبات الداشبورد (الأوردرات وبيانات العملاء والتعديل) بتحتاج الكود ده. */
function tokenOk(req, u) {
  const given = req.headers['x-lolo-token'] || (u && u.searchParams.get('token')) || '';
  return !!TOKEN && given === TOKEN;
}

function loadState() {
  try {
    const raw = fs.readFileSync(ORDERS_FILE, 'utf8');
    const o = JSON.parse(raw);
    if (o && Array.isArray(o.orders)) state = { orders: o.orders, seq: o.seq || 0 };
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('مش قادر أقرا orders.json:', e.message);
  }
}

function saveState() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = ORDERS_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ seq: state.seq, orders: state.orders.slice(-KEEP_ORDERS) }, null, 1));
      fs.renameSync(tmp, ORDERS_FILE);
    } catch (e) {
      console.error('مش قادر أحفظ orders.json:', e.message);
    }
  }, 150);
}

/* ------------------------------- SSE ------------------------------------ */

const clients = new Set();

function broadcast(event, data) {
  const payload = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  for (const res of clients) {
    try { res.write(payload); } catch (e) { clients.delete(res); }
  }
}

/* ---------------------------- helpers ----------------------------------- */

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Lolo-Token',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  });
  res.end(body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > (limit || 256 * 1024)) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('JSON غير صالح')); }
    });
    req.on('error', reject);
  });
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

function publicOrder(o) {
  return o;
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

function cleanText(v, max) {
  if (v == null) return '';
  return String(v).replace(/\s+/g, ' ').trim().slice(0, max || 200);
}

/* --------------------------- order creation ------------------------------ */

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

/* ---------------------------- demo order --------------------------------- */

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

/* ---------------------------- static files ------------------------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.manifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/cashier.html';
  /* الفحص على المسار بعد التطبيع: كده /x/../data/orders.json أو /./data/orders.json
     مش بيعدّوا على إنهم ملفات عادية. وبيتشاف بحروف صغيرة عشان ويندوز مش بيفرّق
     بين DATA و data. مجلد data فيه أوردرات العملاء وبياناتهم. */
  const norm = path.normalize(rel).replace(/\\/g, '/');
  const lower = norm.toLowerCase();
  if (lower === '/data' || lower.startsWith('/data/') || lower.indexOf('data/') === 0) {
    return json(res, 403, { error: 'forbidden' });
  }
  let full = path.join(ROOT, norm.replace(/^([/\\])+/, ''));
  if (!full.startsWith(ROOT)) return json(res, 403, { error: 'forbidden' });

  fs.stat(full, (err, st) => {
    // مجلد من غير سلاش في الآخر؟ نحوّله لسلاش
    if (!err && st.isDirectory() && !rel.endsWith('/')) {
      res.writeHead(301, { Location: rel + '/' });
      return res.end();
    }
    // مجلد: نقدّم index.html جواه (ده اللي بيخلي /lolo-app/ تشتغل)
    if (!err && st.isDirectory()) {
      full = path.join(full, 'index.html');
      try {
        const s2 = fs.statSync(full);
        if (!s2.isFile()) throw new Error('no index');
      } catch (e) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end('<!doctype html><meta charset="utf-8"><body style="font-family:Tahoma;background:#0c0e13;color:#eee;padding:40px">'
          + '<h3>المسار ' + rel + ' موجود بس مفيش index.html جواه</h3>'
          + '<p>حط ملفات التطبيق (وأهمها index.html) جوه المجلد ده.</p></body>');
      }
    }
    if (err || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('مش موجود');
    }
    st = fs.statSync(full);
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': ext === '.html' ? 'no-store' : (ext === '.js' || ext === '.png' ? 'public, max-age=604800' : 'no-cache')
    });
    fs.createReadStream(full).pipe(res);
  });
}

/* ------------------------------- router --------------------------------- */

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const p = u.pathname;
  const method = req.method || 'GET';

  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, X-Lolo-Token',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Max-Age': '86400'
    });
    return res.end();
  }

  try {
    /* ---------- read side ---------- */
    if (p === '/api/health') return json(res, 200, { ok: true, time: new Date().toISOString() });

    if (p === '/api/state') {
      if (!tokenOk(req, u)) return json(res, 401, { error: 'token' });
      return json(res, 200, {
        serverTime: new Date().toISOString(),
        stats: stats(),
        orders: state.orders.slice(-120)
      });
    }

    if (p === '/api/stream') {
      if (!tokenOk(req, u)) return json(res, 401, { error: 'token' });
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        'Access-Control-Allow-Origin': '*'
      });
      res.write('retry: 2000\n\n');
      res.write('event: hello\ndata: ' + JSON.stringify({ serverTime: new Date().toISOString(), stats: stats(), orders: state.orders.slice(-120) }) + '\n\n');
      clients.add(res);
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 20000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return;
    }

    /* ---------- site posts an order ---------- */
    if (p === '/api/orders' && method === 'POST') {
      const raw = await readBody(req);
      let order;
      try { order = buildOrder(raw, { source: 'site' }); } catch (e) { return json(res, 400, { error: e.message }); }
      state.orders.push(order);
      saveState();
      broadcast('order', order);
      broadcast('stats', stats());
      console.log('[' + new Date().toLocaleTimeString('ar-EG') + '] أوردر جديد #' + order.number + ' — ' + order.total + ' ج.م');
      return json(res, 201, { ok: true, id: order.id, number: order.number, statusUrl: '/api/orders/' + order.id, statusPage: '/order-status.html?id=' + order.id });
    }

    /* ---------- demo order (زرار في الداشبورد للتجربة) ---------- */
    if (p === '/api/demo-order' && method === 'POST') {
      if (!tokenOk(req, u)) return json(res, 401, { error: 'token' });
      const order = buildOrder(demoOrder(), { source: 'demo' });
      state.orders.push(order);
      saveState();
      broadcast('order', order);
      broadcast('stats', stats());
      return json(res, 201, { ok: true, id: order.id, number: order.number });
    }

    /* ---------- customer status (بيقرأه العميل من التطبيق/الصفحة) ---------- */
    const ms = p.match(/^\/api\/orders\/([^/]+)$/);
    if (ms && method === 'GET') {
      const order = state.orders.find((o) => o.id === ms[1]);
      if (!order) return json(res, 404, { error: 'الأوردر مش موجود' });
      return json(res, 200, {
        id: order.id,
        number: order.number,
        status: order.status,
        createdAt: order.createdAt,
        decidedAt: order.decidedAt,
        readyAt: order.readyAt
      });
    }

    /* ---------- accept / reject / ready ---------- */
    const m = p.match(/^\/api\/orders\/([^/]+)\/(accept|reject|ready)$/);
    if (m && method === 'POST') {
      if (!tokenOk(req, u)) return json(res, 401, { error: 'token' });
      const order = state.orders.find((o) => o.id === m[1]);
      if (!order) return json(res, 404, { error: 'الأوردر مش موجود' });
      const body = await readBody(req).catch(() => ({}));
      const action = m[2];

      if (action === 'ready') {
        if (order.status !== 'accepted') return json(res, 409, { error: 'الأوردر مش في التحضير', status: order.status });
        order.status = 'ready';
        order.readyAt = new Date().toISOString();
        order.readyBy = cleanText(body.cashier, 60);
        saveState();
        broadcast('update', order);
        broadcast('stats', stats());
        console.log('[' + new Date().toLocaleTimeString('ar-EG') + '] أوردر #' + order.number + ' جاهز');
        return json(res, 200, { ok: true, order });
      }

      if (order.status !== 'pending') return json(res, 409, { error: 'الأوردر اتقرر خلاص', status: order.status });
      order.status = action === 'accept' ? 'accepted' : 'rejected';
      order.decidedAt = new Date().toISOString();
      order.decidedBy = cleanText(body.cashier, 60);
      order.rejectReason = action === 'reject' ? cleanText(body.reason, 120) : '';
      saveState();
      broadcast('update', order);
      broadcast('stats', stats());
      return json(res, 200, { ok: true, order });
    }

    if (p.startsWith('/api/')) return json(res, 404, { error: 'مفيش endpoint بالاسم ده' });

    /* ---------- static ---------- */
    if (method !== 'GET' && method !== 'HEAD') return json(res, 405, { error: 'method' });
    return serveStatic(req, res, p);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: String(e.message || e) });
    else res.end();
  }
});

loadState();
loadSecurity();
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error('البورت ' + PORT + ' مشغول. شغّل السيرفر على بورت تاني، مثال:  PORT=8081 node server.js');
    process.exit(1);
  }
  console.error(e);
  process.exit(1);
});
server.listen(PORT, () => {
  const lan = Object.values(require('os').networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log('لولو داشبورد الكاشير شغال:');
  console.log('  http://localhost:' + PORT + '/');
  lan.forEach((ip) => console.log('  http://' + ip + ':' + PORT + '/   (من جهاز تاني على نفس الشبكة)'));
  if (TOKEN) console.log('  كود الحماية (Token): ' + TOKEN);
  console.log('  حطه في الداشبورد: الإعدادات ← كود الحماية، عشان الشاشة تقرأ الأوردرات وتقبلها.');
});
