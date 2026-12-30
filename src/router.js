'use strict';

/* Every endpoint, in the order it is tried. A request that matches nothing falls
   through to the static files in site/. */

const { json, readBody } = require('./http');
const { serveStatic } = require('./static-files');
const { tokenOk } = require('./security');
const { listOrders, findOrder, addOrder, save, stats, buildOrder, demoOrder } = require('./orders');
const { clients, broadcast } = require('./events');
const { cleanText } = require('./text');
const log = require('./log');

const LAST_ORDERS_IN_SNAPSHOT = 120;

function snapshot() {
  return { serverTime: new Date().toISOString(), stats: stats(), orders: listOrders().slice(-LAST_ORDERS_IN_SNAPSHOT) };
}

async function handleRequest(req, res) {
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
    if (p === '/api/health') return json(res, 200, { ok: true, time: new Date().toISOString() });

    if (p === '/api/state') {
      if (!tokenOk(req, u)) return json(res, 401, { error: 'token' });
      return json(res, 200, snapshot());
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
      res.write('event: hello\ndata: ' + JSON.stringify(snapshot()) + '\n\n');
      clients.add(res);
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 20000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return;
    }

    /* ---------- the site or the customer app posts an order ---------- */
    if (p === '/api/orders' && method === 'POST') {
      const raw = await readBody(req);
      let order;
      try { order = buildOrder(raw, { source: 'site' }); } catch (e) { return json(res, 400, { error: e.message }); }
      addOrder(order);
      save();
      broadcast('order', order);
      broadcast('stats', stats());
      log.info('أوردر جديد #' + order.number + ' — ' + order.total + ' ج.م');
      return json(res, 201, { ok: true, id: order.id, number: order.number, statusUrl: '/api/orders/' + order.id, statusPage: '/order-status.html?id=' + order.id });
    }

    /* ---------- demo order (زرار في الداشبورد للتجربة) ---------- */
    if (p === '/api/demo-order' && method === 'POST') {
      if (!tokenOk(req, u)) return json(res, 401, { error: 'token' });
      const order = buildOrder(demoOrder(), { source: 'demo' });
      addOrder(order);
      save();
      broadcast('order', order);
      broadcast('stats', stats());
      return json(res, 201, { ok: true, id: order.id, number: order.number });
    }

    /* ---------- customer status (بيقرأه العميل من التطبيق/الصفحة) ---------- */
    const ms = p.match(/^\/api\/orders\/([^/]+)$/);
    if (ms && method === 'GET') {
      const order = findOrder(ms[1]);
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
      const order = findOrder(m[1]);
      if (!order) return json(res, 404, { error: 'الأوردر مش موجود' });
      const body = await readBody(req).catch(() => ({}));
      const action = m[2];

      if (action === 'ready') {
        if (order.status !== 'accepted') return json(res, 409, { error: 'الأوردر مش في التحضير', status: order.status });
        order.status = 'ready';
        order.readyAt = new Date().toISOString();
        order.readyBy = cleanText(body.cashier, 60);
        save();
        broadcast('update', order);
        broadcast('stats', stats());
        log.info('أوردر #' + order.number + ' جاهز');
        return json(res, 200, { ok: true, order });
      }

      if (order.status !== 'pending') return json(res, 409, { error: 'الأوردر اتقرر خلاص', status: order.status });
      order.status = action === 'accept' ? 'accepted' : 'rejected';
      order.decidedAt = new Date().toISOString();
      order.decidedBy = cleanText(body.cashier, 60);
      order.rejectReason = action === 'reject' ? cleanText(body.reason, 120) : '';
      save();
      broadcast('update', order);
      broadcast('stats', stats());
      return json(res, 200, { ok: true, order });
    }

    if (p.startsWith('/api/')) return json(res, 404, { error: 'مفيش endpoint بالاسم ده' });

    if (method !== 'GET' && method !== 'HEAD') return json(res, 405, { error: 'method' });
    return serveStatic(req, res, p);
  } catch (e) {
    log.error(e && e.stack ? e.stack : String(e));
    if (!res.headersSent) json(res, 500, { error: String(e.message || e) });
    else res.end();
  }
}

module.exports = { handleRequest };
