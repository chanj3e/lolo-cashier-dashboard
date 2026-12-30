/* ============================================================================
   lolo-dashboard/app.js
   داشبورد كاشير لولو — استقبال أوردرات الموقع، رنة مستمرة، وطباعة ريسيت حراري.
   ========================================================================== */
(function () {
  'use strict';

  var CFG = window.LOLO_CONFIG || {};
  var MENU = window.LOLO_MENU || { sections: [] };
  var LS = 'lolo.dash.v1';

  /* ----------------------------- settings -------------------------------- */
  var DEFAULTS = {
    paper: 58,          // 58 مم افتراضي (عرض الطباعة الفعلي 48 مم) | 80 مم
    autoPrint: true,
    sound: true,
    volume: 0.8,
    cashier: '',
    server: '',
    passHash: '',
    token: ''
  };
  var S = loadSettings();

  function loadSettings() {
    var o = {};
    for (var k in DEFAULTS) o[k] = DEFAULTS[k];
    try {
      var raw = JSON.parse(localStorage.getItem(LS) || 'null');
      if (raw) for (var j in raw) if (raw[j] !== undefined) o[j] = raw[j];
    } catch (e) {}
    return o;
  }
  function saveSettings() {
    try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {}
  }

  /* ------------------------------ state ---------------------------------- */
  var ST = {
    orders: {},        // id -> order
    orderIds: [],      // ترتيب
    stats: { received: 0, accepted: 0, rejected: 0, pending: 0, sales: 0 },
    receiving: false,
    connected: false,
    ringingId: null,
    lastAccepted: null
  };

  /* ------------------------------ utils ---------------------------------- */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function money(n) {
    if (n == null || !isFinite(n)) return '—';
    return String(Math.round(n * 100) / 100);
  }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  var MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

  function clockTime(d) {
    var h = d.getHours(), m = pad2(d.getMinutes());
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ':' + m + (h < 12 ? ' ص' : ' م');
  }
  function stamp(d) {
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ' · ' + clockTime(d);
  }
  function dateOnly(d) { return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); }
  function shortTime(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return clockTime(d);
  }
  function minutesAgo(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var mins = Math.round((Date.now() - d.getTime()) / 60000);
    if (mins < 1) return 'دلوقتي';
    if (mins === 1) return 'من دقيقة';
    if (mins < 60) return 'من ' + mins + ' دقيقة';
    return 'من ' + Math.floor(mins / 60) + ' ساعة';
  }
  function clearToasts() {
    var ts = document.querySelectorAll('.toast');
    for (var i = 0; i < ts.length; i++) ts[i].remove();
  }
  function toast(msg, isErr) {
    var t = el('div', 'toast' + (isErr ? ' err' : ''), msg);
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('show'); });
    setTimeout(function () {
      t.classList.remove('show');
      setTimeout(function () { t.remove(); }, 250);
    }, isErr ? 5200 : 2600);
  }

  /* --------------------------- menu lookup -------------------------------- */
  /* المنيو مستخدم هنا كمرجع: لو الأوردر وصل ناقص اسم أو سعر، بنجيبه من نفس
     بيانات الموقع (window.LOLO_MENU). ولو السعر اللي في الأوردر مختلف عن المنيو
     بنعلّم على السطر ونقول للكاشير. */
  var MENU_BY_ID = {};
  var MENU_BY_NAME = {};
  (function indexMenu() {
    (MENU.sections || []).forEach(function (sec) {
      (sec.items || []).forEach(function (it) {
        MENU_BY_ID[it.id] = it;
        var k = normKey(it.nameAr);
        if (k && !MENU_BY_NAME[k]) MENU_BY_NAME[k] = it;
      });
    });
  })();
  function normKey(s) {
    return String(s || '').replace(/[\u0640\s\u00a0]+/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
  }
  function menuPrice(it, variantLabel) {
    if (!it || !it.variants) return null;
    var v = null;
    if (variantLabel) {
      var want = normKey(variantLabel);
      for (var i = 0; i < it.variants.length; i++) if (normKey(it.variants[i].label) === want) { v = it.variants[i]; break; }
    }
    if (!v) v = it.variants[0];
    return v && v.price != null ? v.price : null;
  }

  /* ------------------------- order normalization -------------------------- */
  /* بيقبل شكل الأوردر اللي الموقع بيبعته (lines / items) وأي أسماء قريبة. */
  function normOrder(o) {
    var lines = (o.lines || o.items || []).map(normLine);
    var subtotal = (o.subtotal != null) ? Number(o.subtotal)
      : lines.reduce(function (s, l) { return s + (l.lineTotal || 0); }, 0);
    var total = subtotal;   // مفيش توصيل ولا رسوم
    var cust = o.customer || {};
    return {
      id: o.id || ('tmp-' + Math.random().toString(36).slice(2)),
      number: o.number != null ? o.number : null,
      createdAt: o.createdAt || new Date().toISOString(),
      source: o.source || 'site',
      trial: !!o.trial || o.source === 'demo',
      orderType: o.orderType || o.type || 'app',
      customer: {
        name: cust.name || o.name || '',
        phone: cust.phone || o.phone || '',
        address: cust.address || cust.addr || o.address || '',
        notes: cust.notes || o.notes || ''
      },
      lines: lines,
      subtotal: isFinite(subtotal) ? subtotal : 0,
      total: isFinite(total) ? total : 0,
      payment: o.payment || o.paymentMethod || 'كاش عند التسليم',
      status: o.status || 'pending',
      decidedAt: o.decidedAt || null,
      readyAt: o.readyAt || null,
      rejectReason: o.rejectReason || ''
    };
  }

  function normLine(l) {
    var qty = Math.max(1, Number(l.qty) || 1);
    var item = l.itemId ? MENU_BY_ID[l.itemId] : MENU_BY_NAME[normKey(l.name || l.nameAr)];
    var name = l.name || l.nameAr || (item ? item.nameAr : 'صنف');
    var variant = l.variant || l.size || l.meatLabel || '';
    var combo = (l.combo || []).map(function (c) {
      return { name: c.nameAr || c.name || '', qty: Math.max(1, Number(c.qty) || 1), price: c.price == null ? null : Number(c.price) };
    }).filter(function (c) { return c.name; });
    var extras = (l.extras || []).map(function (e) {
      return typeof e === 'string' ? { name: e, price: null } : { name: e.nameAr || e.name || '', price: e.price == null ? null : Number(e.price) };
    }).filter(function (e) { return e.name; });
    var unit = l.price != null ? Number(l.price) : (l.unitPrice != null ? Number(l.unitPrice) : null);
    var ref = menuPrice(item, variant);
    var warn = '';
    if (unit == null && ref != null) { unit = ref; warn = 'السعر من المنيو'; }
    if (unit != null && ref != null && !combo.length && !extras.length && !l.meal && Math.abs(unit - ref) > 0.5) {
      warn = 'السعر في الأوردر ' + unit + ' والمنيو ' + ref;
    }
    return {
      name: name,
      variant: variant,
      opt: l.opt || l.choice || '',
      extras: extras,
      combo: combo,
      meal: !!l.meal,
      notes: l.notes || l.note || '',
      qty: qty,
      price: unit,
      lineTotal: l.lineTotal != null ? Number(l.lineTotal) : (unit != null ? unit * qty : null),
      warn: warn
    };
  }

  /* ------------------------------ API ------------------------------------ */
  function apiBase() {
    var s = String(S.server || '').trim();
    if (!s) return '';
    return s.replace(/\/+$/, '');
  }
  function api(path, opts) {
    var url = apiBase() + path;
    var o = opts || {};
    o.headers = o.headers || {};
    if (o.body) o.headers['Content-Type'] = 'application/json';
    if (S.token) o.headers['X-Lolo-Token'] = S.token;
    return fetch(url, o).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
        return j;
      });
    });
  }

  var es = null;
  function connect() {
    if (es) { try { es.close(); } catch (e) {} es = null; }
    var url = (apiBase() || location.origin) + '/api/stream' + (S.token ? '?token=' + encodeURIComponent(S.token) : '');
    setConn(false, 'بوصّل بالسيرفر…');
    try {
      es = new EventSource(url);
    } catch (e) {
      setConn(false, 'السيرفر مش متاح');
      return;
    }
    es.addEventListener('hello', function (ev) {
      var d = JSON.parse(ev.data);
      setConn(true, 'متصل بالسيرفر');
      mergeOrders(d.orders || []);
      if (d.stats) ST.stats = d.stats;
      render();
      maybeRing();
    });
    es.addEventListener('order', function (ev) {
      var raw = JSON.parse(ev.data);
      var o = normOrder(raw);
      ST.orders[o.id] = o;
      if (ST.orderIds.indexOf(o.id) < 0) ST.orderIds.push(o.id);
      if (ST.receiving) flashTitle(o);
      render();
      maybeRing();
    });
    es.addEventListener('update', function (ev) {
      var raw = JSON.parse(ev.data);
      var o = normOrder(raw);
      ST.orders[o.id] = o;
      render();
      maybeRing();
    });
    es.addEventListener('stats', function (ev) {
      ST.stats = JSON.parse(ev.data);
      renderStats();
    });
    es.onerror = function () {
      setConn(false, 'الاتصال بالسيرفر وقع — بحاول تاني');
    };
  }

  function mergeOrders(list) {
    list.forEach(function (raw) {
      var o = normOrder(raw);
      ST.orders[o.id] = o;
      if (ST.orderIds.indexOf(o.id) < 0) ST.orderIds.push(o.id);
    });
    ST.orderIds.sort(function (a, b) {
      var A = ST.orders[a], B = ST.orders[b];
      return new Date(A.createdAt) - new Date(B.createdAt);
    });
  }

  function setConn(ok, text) {
    ST.connected = ok;
    var p = $('pillConn');
    p.className = 'pill ' + (ok ? 'on' : 'warn');
    $('pillConnTx').textContent = text;
  }

  /* ------------------------------- ring ---------------------------------- */
  var actx = null, ringTimer = null, ringTick = 0;

  function initAudio() {
    if (actx) return actx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
    return actx;
  }
  function unlockAudio() {
    var a = initAudio();
    if (!a) return;
    if (a.state === 'suspended') a.resume();
    // نغمة قصيرة صامتة عشان كروم يفتح الصوت بعد لمسة المستخدم
    try {
      var b = a.createBuffer(1, 1, 22050);
      var src = a.createBufferSource();
      src.buffer = b; src.connect(a.destination); src.start(0);
    } catch (e) {}
  }
  function tone(freq, start, dur, gain, type) {
    var a = actx;
    if (!a) return;
    var o = a.createOscillator();
    var g = a.createGain();
    o.type = type || 'triangle';
    o.frequency.setValueAtTime(freq, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g); g.connect(a.destination);
    o.start(start); o.stop(start + dur + 0.02);
  }
  /* رنة جرس: ٣ نقرات + نغمة أعلى، بتتكرر لحد ما الكاشير يقرر */
  function ringCycle() {
    if (!actx || !S.sound) return;
    if (actx.state === 'suspended') actx.resume();
    var v = Math.max(0, Math.min(1, Number(S.volume))) * 0.55;
    var t = actx.currentTime + 0.02;
    ringTick++;
    var base = (ringTick % 4 === 0) ? 1174.66 : 1046.5; // تنويع خفيف عشان ما يبقاش مزعج
    tone(base, t, 0.13, v, 'triangle');
    tone(base * 1.5, t, 0.13, v * 0.55, 'sine');
    tone(base, t + 0.19, 0.13, v, 'triangle');
    tone(base * 1.5, t + 0.19, 0.13, v * 0.55, 'sine');
    tone(base, t + 0.38, 0.17, v, 'triangle');
    tone(base * 1.5, t + 0.38, 0.17, v * 0.55, 'sine');
  }
  function startRing() {
    if (ringTimer) return;
    if (!S.sound) return;
    unlockAudio();
    ringCycle();
    ringTimer = setInterval(ringCycle, 1500);
  }
  function stopRing() {
    if (ringTimer) { clearInterval(ringTimer); ringTimer = null; }
  }

  var titleTimer = null, titleOrig = document.title;
  function flashTitle(order) {
    if (titleTimer) return;
    var on = false;
    titleTimer = setInterval(function () {
      on = !on;
      document.title = on ? '● أوردر جديد #' + (order.number || '') : titleOrig;
    }, 700);
  }
  function stopFlashTitle() {
    if (titleTimer) { clearInterval(titleTimer); titleTimer = null; }
    document.title = titleOrig;
  }

  /* --------------------------- ring scheduling ---------------------------- */
  function pendingOrders() {
    return ST.orderIds.map(function (id) { return ST.orders[id]; })
      .filter(function (o) { return o && o.status === 'pending'; })
      .sort(function (a, b) { return new Date(a.createdAt) - new Date(b.createdAt); });
  }

  function maybeRing() {
    var p = pendingOrders();
    if (!ST.receiving || !p.length) {
      ST.ringingId = null;
      stopRing();
      stopFlashTitle();
      renderRing();
      return;
    }
    if (!ST.ringingId || !ST.orders[ST.ringingId] || ST.orders[ST.ringingId].status !== 'pending') {
      ST.ringingId = p[0].id;
    }
    startRing();
    flashTitle(ST.orders[ST.ringingId]);
    // الإعدادات ما تسترش على أوردر بيرن
    var dr = $('drawer');
    if (dr && dr.classList.contains('open')) dr.classList.remove('open');
    renderRing();
  }


  /* ============================== rendering =============================== */
  var TYPE_AR = { app: 'من التطبيق', site: 'من الموقع', pickup: 'استلام من الفرع', takeaway: 'تيك أواي', hall: 'صالة' };

  function render() { renderStats(); renderLists(); renderRing(); }

  function renderStats() {
    var p = pendingOrders();
    var prep = 0, ready = 0, rej = 0, sales = 0, recv = 0;
    ST.orderIds.forEach(function (id) {
      var o = ST.orders[id];
      if (!o || o.trial) return;
      recv++;
      if (o.status === 'accepted') { prep++; sales += o.total || 0; }
      if (o.status === 'ready') { ready++; sales += o.total || 0; }
      if (o.status === 'rejected') rej++;
    });
    $('stOrders').textContent = recv;
    $('stSales').textContent = money(sales);
    $('stPending').textContent = p.length;
    $('sdRecv').textContent = recv;
    if ($('sdPrep')) $('sdPrep').textContent = prep;
    if ($('sdReady')) $('sdReady').textContent = ready;
    $('sdRej').textContent = rej;
    $('sdSales').innerHTML = moneyHtml(sales);
    $('cntPending').textContent = p.length;
  }

  function orderTypeAr(o) { return TYPE_AR[o.orderType] || 'أوردر'; }

  function renderLists() {
    var all = ST.orderIds.map(function (id) { return ST.orders[id]; }).filter(Boolean);
    var byTime = function (a, b) { return new Date(a.createdAt) - new Date(b.createdAt); };

    var pend = all.filter(function (o) { return o.status === 'pending'; }).sort(byTime);
    var prep = all.filter(function (o) { return o.status === 'accepted'; })
      .sort(function (a, b) { return new Date(a.decidedAt || a.createdAt) - new Date(b.decidedAt || b.createdAt); });
    var done = all.filter(function (o) { return o.status === 'ready' || o.status === 'rejected'; })
      .sort(function (a, b) { return new Date(b.readyAt || b.decidedAt || b.createdAt) - new Date(a.readyAt || a.decidedAt || a.createdAt); });

    fillList('listPending', pend, 'pending',
      ST.receiving ? 'مفيش أوردر مستني قرار دلوقتي. أول أوردر يجي هيرنّ هنا.' : 'الاستقبال مقفول — اضغط "ابدأ استقبال الأوردرات".');
    fillList('listPrep', prep, 'prep', 'مفيش أوردر في التحضير.');
    fillList('listDone', done, 'done', 'لسه مفيش أوردر خلص ولا اتقبل النهاردة.');

    if ($('cntPending')) $('cntPending').textContent = pend.length;
    if ($('cntPrep')) $('cntPrep').textContent = prep.length;
    if ($('cntDone')) $('cntDone').textContent = done.length;
  }

  function fillList(id, orders, mode, emptyText) {
    var box = $(id);
    if (!box) return;
    box.innerHTML = '';
    if (!orders.length) { box.appendChild(el('div', 'empty', emptyText)); return; }
    orders.slice(0, 40).forEach(function (o) { box.appendChild(orderCard(o, mode)); });
  }

  function orderCard(o, mode) {
    var c = el('div', 'card' + (mode === 'pending' ? ' new' : '') + (mode === 'prep' ? ' is-prep' : ''));
    var no = el('div', 'no');
    no.appendChild(el('b', 'num', '#' + (o.number || '—')));
    no.appendChild(el('span', null, shortTime(o.createdAt)));
    c.appendChild(no);

    var who = el('div', 'who');
    who.appendChild(el('b', null, (o.customer.name || 'بدون اسم') + (o.customer.phone ? ' · ' + o.customer.phone : '')));
    var bits = [orderTypeAr(o), o.lines.length + ' صنف', shortTime(o.createdAt)];
    if (!o.customer.address) bits.push('⚠ مفيش عنوان');
    who.appendChild(el('span', null, bits.filter(Boolean).join(' · ')));
    c.appendChild(who);

    if (o.trial) c.appendChild(el('span', 'chip demo', 'تجريبي'));
    if (o.status === 'pending') c.appendChild(el('span', 'chip pending', 'مستني قرار'));
    if (o.status === 'accepted') c.appendChild(el('span', 'chip accepted', 'قيد التحضير'));
    if (o.status === 'ready') c.appendChild(el('span', 'chip ready', 'جاهز'));
    if (o.status === 'rejected') c.appendChild(el('span', 'chip rejected', 'اترفض'));

    var amt = el('div', 'amt');
    amt.innerHTML = '<span class="num">' + money(o.total) + '</span> <small>ج.م</small>';
    c.appendChild(amt);

    if (mode === 'pending') {
      c.addEventListener('click', function () {
        ST.ringingId = o.id;
        startRing();
        renderRing();
      });
    } else if (mode === 'prep') {
      var ready = el('button', 'btn ready-btn', 'جاهز ✓');
      ready.addEventListener('click', function (e) { e.stopPropagation(); markReady(o); });
      c.appendChild(ready);
      c.addEventListener('click', function () { printReceipt(o); });
    } else {
      var b = el('button', 'btn', 'طباعة');
      b.style.width = 'auto';
      b.style.padding = '8px 14px';
      b.addEventListener('click', function (e) { e.stopPropagation(); printReceipt(o); });
      c.appendChild(b);
      c.addEventListener('click', function () { printReceipt(o); });
    }
    return c;
  }

  /* ---------------------------- ring overlay ------------------------------ */
  function renderRing() {
    var root = $('ringRoot');
    var o = ST.ringingId ? ST.orders[ST.ringingId] : null;
    if (!o || o.status !== 'pending' || !ST.receiving) { root.innerHTML = ''; return; }
    root.innerHTML = '';
    root.appendChild(ringOverlay(o));
  }

  function ringOverlay(o) {
    var wrap = el('div', 'ring');
    var card = el('div', 'ring-card');

    var top = el('div', 'ring-top');
    var bell = el('div', 'bell');
    bell.innerHTML = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d="M12 1.8a2.2 2.2 0 0 0-2.2 2.2v.7A6.2 6.2 0 0 0 5.8 10.6v3.6L3.9 17.3v1.2h16.2v-1.2l-1.9-3.1v-3.6a6.2 6.2 0 0 0-4-5.9V4A2.2 2.2 0 0 0 12 1.8Zm0 20.4a3.2 3.2 0 0 0 3.2-3.2H8.8A3.2 3.2 0 0 0 12 22.2Z"/></svg>';
    top.appendChild(bell);
    var tw = el('div');
    tw.appendChild(el('h2', null, 'أوردر جديد #' + (o.number || '—') + (o.trial ? ' · تجريبي' : '')));
    tw.appendChild(el('div', 'meta', orderTypeAr(o) + ' · ' + shortTime(o.createdAt) + ' · ' + minutesAgo(o.createdAt)));
    top.appendChild(tw);
    card.appendChild(top);

    var body = el('div', 'ring-body');

    var cust = el('div', 'cust');
    cust.appendChild(kvDiv('الاسم', o.customer.name || '—'));
    cust.appendChild(kvDiv('الموبايل', o.customer.phone || '—', true));
    cust.appendChild(kvDiv('الدفع', o.payment || 'كاش عند التسليم'));
    if (o.customer.address) cust.appendChild(kvDiv('العنوان', o.customer.address, false, true));
    else cust.appendChild(kvDiv('العنوان', '⚠ مفيش عنوان في الأوردر', false, true));
    if (o.customer.notes) cust.appendChild(kvDiv('ملاحظات العميل', o.customer.notes, false, true));
    body.appendChild(cust);

    var lines = el('div', 'lines');
    o.lines.forEach(function (l) {
      var row = el('div', 'line');
      row.appendChild(el('div', 'q', l.qty + '×'));
      var nm = el('div', 'nm');
      var vShow = variantShown(l.name, l.variant);
      nm.appendChild(el('b', null, l.name + (vShow ? ' — ' + vShow : '') + (l.opt ? ' · ' + l.opt : '')));
      var subs = [];
      if (l.combo.length) subs.push('كومبو: ' + l.combo.map(function (c) { return c.name + (c.qty > 1 ? ' ×' + c.qty : ''); }).join(' + '));
      if (l.extras.length) subs.push('إضافات: ' + l.extras.map(function (x) { return x.name; }).join(' · '));
      if (l.meal) subs.push('وجبة');
      if (subs.length) nm.appendChild(el('div', 'sub', subs.join('  ·  ')));
      if (l.notes) nm.appendChild(el('div', 'note', 'ملاحظة: ' + l.notes));
      if (l.warn) nm.appendChild(el('div', 'note', '⚠ ' + l.warn));
      row.appendChild(nm);
      row.appendChild(el('div', 'pr num', money(l.lineTotal != null ? l.lineTotal : (l.price || 0) * l.qty)));
      lines.appendChild(row);
    });
    body.appendChild(lines);

    var sums = el('div', 'sums');
    sums.appendChild(sumRow('عدد الأصناف', String(o.lines.reduce(function (s, l) { return s + l.qty; }, 0))));
    var tot = el('div', 'row total');
    tot.appendChild(el('span', null, 'الإجمالي'));
    var totB = el('b');
    totB.innerHTML = moneyHtml(o.total);
    tot.appendChild(totB);
    sums.appendChild(tot);
    body.appendChild(sums);

    card.appendChild(body);

    var acts = el('div', 'ring-actions');
    var acc = el('button', 'big accept', '✓ قبول' + (S.autoPrint ? ' وطبع' : ''));
    acc.addEventListener('click', function () { decide(o, 'accept'); });
    var rej = el('button', 'big reject', '✕ رفض');
    rej.addEventListener('click', function () { askReject(o); });
    acts.appendChild(acc);
    acts.appendChild(rej);
    card.appendChild(acts);

    var hint = el('div', 'hint', 'الرنة مستمرة لحد ما تقرر · Enter = قبول · Esc = رفض');
    var hw = el('div');
    hw.style.padding = '0 20px 14px';
    hw.appendChild(hint);
    card.appendChild(hw);

    wrap.appendChild(card);
    return wrap;
  }

  function kvDiv(label, value, ltr, full) {
    var d = el('div', full ? 'full' : '');
    d.appendChild(el('span', null, label));
    var b = el('b', ltr ? 'num' : null, value);
    d.appendChild(b);
    return d;
  }
  function moneyHtml(n) { return '<span class="num">' + money(n) + '</span> ج.م'; }
  function sumRow(label, html) {
    var r = el('div', 'row');
    r.appendChild(el('span', null, label));
    var b = el('b');
    b.innerHTML = html;
    r.appendChild(b);
    return r;
  }

  /* ------------------------------ decisions ------------------------------- */
  var REJECT_REASONS = ['خلص من المطعم', 'العميل مش بيرد', 'الأوردر مكرر', 'العميل طلب إلغاء', 'مشكلة في الطلب'];

  function askReject(o) {
    var root = $('modalRoot');
    root.innerHTML = '';
    var wrap = el('div', 'modal');
    var card = el('div', 'modal-card');
    card.appendChild(el('h3', null, 'رفض أوردر #' + (o.number || '')));
    card.appendChild(el('p', null, 'اختار السبب — بيتسجل مع الأوردر للمراجعة.'));
    var box = el('div', 'reasons');
    REJECT_REASONS.forEach(function (r) {
      var b = el('button', 'reason', r);
      b.addEventListener('click', function () { root.innerHTML = ''; decide(o, 'reject', r); });
      box.appendChild(b);
    });
    card.appendChild(box);
    var cancel = el('button', 'btn', 'رجوع');
    cancel.addEventListener('click', function () { root.innerHTML = ''; });
    card.appendChild(cancel);
    wrap.appendChild(card);
    root.appendChild(wrap);
  }

  function decide(o, action, reason) {
    var btns = document.querySelectorAll('.ring-actions .big');
    for (var i = 0; i < btns.length; i++) btns[i].disabled = true;
    api('/api/orders/' + encodeURIComponent(o.id) + '/' + action, {
      method: 'POST',
      body: JSON.stringify({ cashier: S.cashier || '', reason: reason || '' })
    }).then(function () {
      o.status = action === 'accept' ? 'accepted' : 'rejected';
      o.decidedAt = new Date().toISOString();
      o.rejectReason = reason || '';
      ST.ringingId = null;
      stopRing();
      stopFlashTitle();
      render();
      maybeRing();
      if (action === 'accept') {
        ST.lastAccepted = o;
        toast('اتقبل أوردر #' + (o.number || '') + ' — قيد التحضير');
        if (S.autoPrint) setTimeout(function () { printReceipt(o); }, 120);
      } else {
        toast('اترفض أوردر #' + (o.number || '') + (reason ? ' — ' + reason : ''));
      }
    }).catch(function (e) {
      for (var j = 0; j < btns.length; j++) btns[j].disabled = false;
      toast('مش قادر أسجل القرار: ' + e.message, true);
    });
  }

  function markReady(o) {
    if (!o) return;
    api('/api/orders/' + encodeURIComponent(o.id) + '/ready', {
      method: 'POST',
      body: JSON.stringify({ cashier: S.cashier || '' })
    }).then(function () {
      o.status = 'ready';
      o.readyAt = new Date().toISOString();
      render();
      toast('أوردر #' + (o.number || '') + ' جاهز — العميل هيعرف من صفحة الأوردر');
    }).catch(function (e) {
      toast('مش قادر أعلّم الأوردر جاهز: ' + e.message, true);
    });
  }

  /* ============================== receipt ================================= */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* الحجم/النوع بيتطبع مرة واحدة بس: لو فاضي، أو لو الكلام ده أصلاً جوه اسم الصنف
     (زي "مسحـب (راب)" وفاريانت "راب")، مش بنكرره. */
  function variantShown(name, variant) {
    if (!variant) return '';
    var n = normKey(name), v = normKey(variant);
    if (!v) return '';
    if (n.indexOf(v) >= 0) return '';
    return variant;
  }

  function restaurantPhone() {
    var p = String(CFG.phone || '').trim();
    if (p) return p;
    var w = String(CFG.whatsappNumber || '').trim();
    return w ? '0' + w.replace(/^20/, '') : '';
  }

  function receiptCss(w) {
    /* ورق ٥٨ مم = ٣٨٤ نقطة = ٤٨ مم طباعة فعلية، وورق ٨٠ مم = ٥٧٦ نقطة = ٧٢ مم.
       فالمحتوى بيتحط في العرض المطبوع بس، والباقي هوامش، عشان الطابعة ما تقصّش حرف. */
    var printable = w === 58 ? 48 : 72;
    var side = w === 58 ? 5 : 4;
    var fs = w === 58 ? 2.45 : 2.95;
    var brandFs = w === 58 ? 7 : 8.4;
    return ''
      + '*{box-sizing:border-box}'
      + 'html,body{margin:0;padding:0;background:#fff;color:#000}'
      + 'body{width:' + printable + 'mm;margin:0 ' + side + 'mm;padding:1mm 0 ' + (side + 1) + 'mm;'
      + 'font-family:Tahoma,"Segoe UI",Arial,sans-serif;font-size:' + fs + 'mm;line-height:1.4;'
      + '-webkit-font-smoothing:antialiased;overflow-wrap:anywhere}'
      + '.brand{text-align:center;font-size:' + brandFs + 'mm;font-weight:800;letter-spacing:.5px;line-height:1.1}'
      + '.addr{text-align:center;font-size:' + (fs * 0.82) + 'mm;margin-top:1mm}'
      + '.trial{border:0.4mm solid #000;text-align:center;font-weight:800;padding:1mm;margin:2mm 0;font-size:' + (fs * 0.92) + 'mm}'
      + '.hr{border-top:0.3mm dashed #000;margin:1.8mm 0}'
      + '.row{display:flex;justify-content:space-between;align-items:flex-start;gap:2mm}'
      + '.row .m{white-space:nowrap;font-variant-numeric:tabular-nums;font-weight:700;flex:0 0 auto}'
      + '.row .g{flex:1;min-width:0;word-wrap:break-word;overflow-wrap:anywhere}'
      + '.big{font-size:' + (fs * 1.08) + 'mm;font-weight:800}'
      + '.small{font-size:' + (fs * 0.86) + 'mm}'
      + '.kv{margin:0.7mm 0;font-size:' + (fs * 0.95) + 'mm}'
      + '.kv .k{font-weight:700}'
      + '.it{margin:1.6mm 0;page-break-inside:avoid;break-inside:avoid}'
      + '.it .nm{font-weight:700}'
      + '.sub{font-size:' + (fs * 0.88) + 'mm;margin-top:0.5mm;padding-inline-start:2mm;word-wrap:break-word}'
      + '.note{font-size:' + (fs * 0.88) + 'mm;margin-top:0.5mm;padding-inline-start:2mm;font-weight:700;word-wrap:break-word}'
      + '.tot{font-size:' + (fs * 1.3) + 'mm;font-weight:800;margin-top:1.2mm;padding-top:1.2mm;border-top:0.3mm solid #000}'
      + '.foot{text-align:center;margin-top:2.5mm;font-size:' + (fs * 0.88) + 'mm;line-height:1.6}'
      + '.barcode{text-align:center;letter-spacing:0.6mm;font-size:' + (fs * 1.4) + 'mm;font-weight:700;margin-top:1.5mm}'
      + '.nowrap{white-space:nowrap}';
  }

  function receiptHtml(o, size) {
    var w = Number(size) === 58 ? 58 : 80;
    var d = new Date(o.createdAt);
    var lines = o.lines.map(function (l) {
      var sub = [];
      var vShow = variantShown(l.name, l.variant);
      if (vShow) sub.push(vShow);
      if (l.opt) sub.push(l.opt);
      if (l.meal) sub.push('وجبة');
      if (l.combo.length) sub.push('كومبو: ' + l.combo.map(function (c) { return c.name + (c.qty > 1 ? ' ×' + c.qty : ''); }).join(' + '));
      if (l.extras.length) sub.push('إضافات: ' + l.extras.map(function (x) { return x.name + (x.qty > 1 ? ' ×' + x.qty : ''); }).join(' · '));
      var h = '<div class="it">'
        + '<div class="row"><div class="g nm">' + esc(l.qty + ' × ' + l.name) + '</div>'
        + '<div class="m">' + money(l.lineTotal != null ? l.lineTotal : (l.price || 0) * l.qty) + '</div></div>';
      if (sub.length) h += '<div class="sub">' + esc(sub.join(' · ')) + '</div>';
      if (l.notes) h += '<div class="note">ملاحظة: ' + esc(l.notes) + '</div>';
      return h + '</div>';
    }).join('');

    var kv = function (k, v) {
      if (!v) return '';
      return '<div class="kv"><span class="k">' + esc(k) + ':</span> ' + esc(v) + '</div>';
    };

    var h = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">'
      + '<title>ريسيت #' + esc(o.number) + '</title>'
      + '<style id="pg">@page{size:' + w + 'mm 150mm;margin:0}</style>'
      + '<style>' + receiptCss(w) + '</style></head><body>'
      + '<div class="brand">' + esc(CFG.restaurantName || 'لولو') + '</div>'
      + '<div class="addr">' + esc(CFG.address || '') + '</div>'
      + (o.trial ? '<div class="trial">أوردر تجريبي — TEST</div>' : '')
      + '<div class="hr"></div>'
      + '<div class="row big"><div class="g">أوردر #' + esc(o.number || '—') + '</div><div class="m">' + esc(orderTypeAr(o)) + '</div></div>'
      + '<div class="row small"><div class="g">' + esc(stamp(d)) + '</div><div class="m">' + (S.cashier ? 'كاشير: ' + esc(S.cashier) : '') + '</div></div>'
      + '<div class="hr"></div>'
      + kv('الاسم', o.customer.name)
      + kv('الموبايل', o.customer.phone)
      + kv('العنوان', o.customer.address)
      + kv('ملاحظات', o.customer.notes)
      + '<div class="hr"></div>'
      + lines
      + '<div class="hr"></div>'
      + '<div class="row tot"><div class="g">الإجمالي</div><div class="m">' + money(o.total) + ' ج.م</div></div>'
      + '<div class="hr"></div>'
      + kv('الدفع', o.payment || 'كاش عند التسليم')
      + '<div class="foot">شكرًا لطلبك من ' + esc(CFG.restaurantName || 'لولو') + '<br>'
      + esc(restaurantPhone()) + '</div>'
      + '</body></html>';
    return h;
  }

  function buildReceiptDoc(o, size) {
    var f = $('printFrame');
    var doc = f.contentWindow.document;
    doc.open();
    doc.write(receiptHtml(o, size));
    doc.close();
    // قياس الطول الحقيقي بعد التخطيط، وتظبيط ارتفاع الصفحة عليه عشان مفيش سطر يتقطع
    void doc.body.offsetHeight;
    // نقيس ارتفاع المحتوى نفسه (مش ارتفاع الـ iframe) عشان الصفحة تطلع على قد الريسيت بالظبط
    var hpx = doc.body.getBoundingClientRect().height;
    var mm = Math.ceil(hpx * 25.4 / 96) + 2;
    var pg = doc.getElementById('pg');
    if (pg) pg.textContent = '@page{size:' + (Number(size) === 58 ? 58 : 80) + 'mm ' + mm + 'mm;margin:0}';
    void doc.body.offsetHeight;
    return { doc: doc, heightMm: mm };
  }

  function printReceipt(o, sizeOverride) {
    if (!o) return;
    var size = sizeOverride || S.paper;
    try {
      buildReceiptDoc(o, size);
      var f = $('printFrame');
      setTimeout(function () {
        try {
          f.contentWindow.focus();
          f.contentWindow.print();
        } catch (e) {
          toast('الطباعة اتوقفت: ' + e.message, true);
        }
      }, 80);
    } catch (e) {
      toast('مش قادر أجهّز الريسيت: ' + e.message, true);
    }
  }

  function testReceipt() {
    var demo = normOrder({
      number: 0, trial: true, orderType: 'delivery', createdAt: new Date().toISOString(),
      customer: { name: 'أوردر تجريبي', phone: '01000000000', address: 'تجربة طباعة — مش أوردر حقيقي', notes: 'لو الريسيت طلع مظبوط يبقى الطباعة تمام' },
      lines: [
        { name: 'أورينتال تشيكن', variant: 'Rgular', qty: 1, price: 195, combo: [{ name: 'بيج كولا', qty: 2 }, { name: 'بطاطس جبنة', qty: 1 }], extras: [{ name: 'جبنة زيادة' }], notes: 'من غير مخلل' },
        { name: 'راب مسحب', variant: 'راب', qty: 2, price: 125 },
        { name: 'بطاطس ميكس تشيز', qty: 1, price: 70 }
      ],
      total: 585
    });
    demo.number = 'TEST';
    printReceipt(demo);
  }

  /* ============================== settings UI ============================= */
  function syncSettingsUI() {
    var seg = $('segPaper').querySelectorAll('button');
    for (var i = 0; i < seg.length; i++) {
      seg[i].classList.toggle('on', Number(seg[i].getAttribute('data-v')) === Number(S.paper));
    }
    $('tgAutoPrint').classList.toggle('on', !!S.autoPrint);
    $('tgSound').classList.toggle('on', !!S.sound);
    $('rngVol').value = Math.round(Number(S.volume) * 100);
    $('inpCashier').value = S.cashier || '';
    $('inpServer').value = S.server || '';
    if ($('inpToken')) $('inpToken').value = S.token || '';
  }

  function bindSettings() {
    $('btnSettings').addEventListener('click', function () { $('drawer').classList.add('open'); });
    $('btnCloseDrawer').addEventListener('click', function () { $('drawer').classList.remove('open'); });

    var seg = $('segPaper').querySelectorAll('button');
    for (var i = 0; i < seg.length; i++) {
      seg[i].addEventListener('click', function () {
        S.paper = Number(this.getAttribute('data-v'));
        saveSettings(); syncSettingsUI();
      });
    }
    $('tgAutoPrint').addEventListener('click', function () {
      S.autoPrint = !S.autoPrint; saveSettings(); syncSettingsUI(); renderRing();
    });
    $('tgSound').addEventListener('click', function () {
      S.sound = !S.sound; saveSettings(); syncSettingsUI();
      if (!S.sound) stopRing(); else maybeRing();
    });
    $('rngVol').addEventListener('input', function () {
      S.volume = Number(this.value) / 100; saveSettings();
    });
    $('rngVol').addEventListener('change', function () { if (S.sound) { startRing(); } });

    if ($('btnSetPass')) $('btnSetPass').addEventListener('click', function () {
      var pw = ($('inpPass') || {}).value || '';
      if (pw.length < 3) { toast('الباسورد قصير — ٣ حروف على الأقل', true); return; }
      S.passHash = hashPass(pw);
      saveSettings();
      setUnlocked(true);
      if ($('inpPass')) $('inpPass').value = '';
      toast('الباسورد اتسجل على الجهاز');
    });
    if ($('btnClearPass')) $('btnClearPass').addEventListener('click', function () {
      S.passHash = '';
      saveSettings();
      setUnlocked(true);
      if ($('inpPass')) $('inpPass').value = '';
      applyLockState();
      toast('اتشال الباسورد — الداشبورد بتفتح على طول');
    });

    $('btnSaveSettings').addEventListener('click', function () {
      var prevServer = S.server;
      S.cashier = $('inpCashier').value.trim();
      S.server = $('inpServer').value.trim();
      if ($('inpToken')) S.token = $('inpToken').value.trim();
      saveSettings();
      $('drawer').classList.remove('open');
      if (prevServer !== S.server) { connect(); }
      toast('اتحفظ');
    });
    $('btnResetSettings').addEventListener('click', function () {
      var wasServer = S.server;
      S = loadSettingsDefault();
      saveSettings(); syncSettingsUI();
      if (wasServer !== S.server) connect();
      toast('رجع للافتراضي');
    });
  }
  function loadSettingsDefault() {
    var o = {};
    for (var k in DEFAULTS) o[k] = DEFAULTS[k];
    return o;
  }

  /* ============================== start gate ============================== */
  function startReceiving() {
    unlockAudio();
    ST.receiving = true;
    $('gate').hidden = true;
    $('board').hidden = false;
    setRecvUI();
    connect();
    maybeRing();
  }

  function setRecvUI() {
    var p = $('pillRecv');
    p.className = 'pill ' + (ST.receiving ? 'on' : 'off');
    $('pillRecvTx').textContent = ST.receiving ? 'الاستقبال شغال' : 'الاستقبال مقفول';
    var b = $('btnToggleRecv');
    b.textContent = ST.receiving ? 'إيقاف الاستقبال' : 'تشغيل الاستقبال';
    b.className = 'btn ' + (ST.receiving ? 'warn' : 'primary');
  }

  /* ================================ clock ================================= */
  function tickClock() {
    var d = new Date();
    $('clk').textContent = clockTime(d).replace(' ص', '').replace(' م', '');
    $('clkDate').textContent = dateOnly(d);
  }

  /* ============================== lock screen ============================= */
  /* قفل شاشة بباسورد محفوظ على الجهاز. ده قفل شاشة مش تشفير: بيمنع حد يفتح
     الداشبورد ويشوف الأوردرات أو يقبل/يرفض، مش بيحمي الجهاز نفسه. */
  function hashPass(pw) {
    var s = 'lolo-dash-v1|' + String(pw);
    var h1 = 0x811c9dc5 >>> 0, h2 = 0x1b873593 >>> 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = (Math.imul(h2 ^ c, 0x85ebca6b) + i + 7) >>> 0;
    }
    return ('0000000' + h1.toString(16)).slice(-8) + ('0000000' + h2.toString(16)).slice(-8);
  }
  function isLocked() {
    if (!S.passHash) return false;
    try { return sessionStorage.getItem(LS + '.unlocked') !== '1'; } catch (e) { return true; }
  }
  function setUnlocked(on) {
    try {
      if (on) sessionStorage.setItem(LS + '.unlocked', '1');
      else sessionStorage.removeItem(LS + '.unlocked');
    } catch (e) {}
  }
  function applyLockState() {
    var locked = isLocked();
    var lock = $('lock');
    if (lock) lock.hidden = !locked;
    if (locked) {
      $('gate').hidden = true;
      $('board').hidden = true;
      var inp = $('lockPass');
      if (inp) { inp.value = ''; setTimeout(function () { try { inp.focus(); } catch (e) {} }, 60); }
      var err = $('lockErr'); if (err) err.textContent = '';
    } else if (!$('board') || $('board').hidden) {
      // مفتوحة: لو الاستقبال مش شغال نورّي شاشة البداية
      $('gate').hidden = !!ST.receiving;
      $('board').hidden = !ST.receiving;
    }
  }
  function tryUnlock(pw) {
    if (hashPass(pw) === S.passHash) {
      setUnlocked(true);
      applyLockState();
      return true;
    }
    return false;
  }
  function lockNow() {
    if (!S.passHash) { toast('مفيش باسورد متسجل — حدده من الإعدادات الأول', true); return; }
    clearToasts();
    setUnlocked(false);
    ST.receiving = false;
    stopRing(); stopFlashTitle(); ST.ringingId = null;
    setRecvUI();
    $('board').hidden = true;
    $('gate').hidden = true;
    render();
    applyLockState();
  }
  function bindLock() {
    var form = $('lockForm');
    if (form) form.addEventListener('submit', function (e) {
      e.preventDefault();
      var pw = ($('lockPass') || {}).value || '';
      if (tryUnlock(pw)) { if ($('lockPass')) $('lockPass').value = ''; return; }
      var err = $('lockErr');
      if (err) err.textContent = 'الباسورد غلط. جرب تاني.';
      if ($('lockPass')) { $('lockPass').value = ''; $('lockPass').focus(); }
    });
    var bl = $('btnLock');
    if (bl) bl.addEventListener('click', lockNow);
  }

  /* ================================ init ================================== */
  function init() {
    syncSettingsUI();
    bindSettings();
    bindLock();
    setRecvUI();
    tickClock();
    setInterval(tickClock, 1000);
    setInterval(function () { if (ST.receiving) renderLists(); }, 30000);

    $('btnStart').addEventListener('click', startReceiving);

    $('btnToggleRecv').addEventListener('click', function () {
      ST.receiving = !ST.receiving;
      setRecvUI();
      if (!ST.receiving) {
        stopRing(); stopFlashTitle(); ST.ringingId = null;
      }
      render(); maybeRing();
      if (ST.receiving) toast('الاستقبال شغال');
      else toast('الاستقبال اتوقف — الأوردرات الجديدة بتتحفظ وبترن لما تشغّله');
    });

    $('btnDemo').addEventListener('click', function () {
      api('/api/demo-order', { method: 'POST', body: '{}' })
        .then(function (r) { toast('أوردر تجريبي #' + r.number + ' جاي'); })
        .catch(function (e) { toast('السيرفر مش متاح: ' + e.message, true); });
    });

    $('btnTestPrint').addEventListener('click', testReceipt);

    document.addEventListener('keydown', function (e) {
      var o = ST.ringingId ? ST.orders[ST.ringingId] : null;
      if (!o || o.status !== 'pending' || !ST.receiving) return;
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Enter') { e.preventDefault(); decide(o, 'accept'); }
      else if (e.key === 'Escape') { e.preventDefault(); askReject(o); }
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && actx && actx.state === 'suspended') actx.resume();
    });

    applyLockState();

    // لو الصفحة اتفتحت والسيرفر شغال، نعرض الحالة حتى قبل ما يبدأ الاستقبال
    fetch((apiBase() || '') + '/api/state').then(function (r) { return r.json(); }).then(function (d) {
      mergeOrders(d.orders || []);
      if (d.stats) ST.stats = d.stats;
      render();
    }).catch(function () { setConn(false, 'السيرفر مش شغال — شغّل server.js'); });
  }

  /* hooks للاختبار الآلي (مش بيأثر على الاستخدام العادي) */
  window.__loloDash = window.__loloDash || {};
  window.__loloDash.receiptHtml = receiptHtml;
  window.__loloDash.buildReceiptDoc = buildReceiptDoc;
  window.__loloDash.printReceipt = printReceipt;
  window.__loloDash.decide = decide;
  window.__loloDash.markReady = markReady;
  window.__loloDash.hashPass = hashPass;
  window.__loloDash.tryUnlock = tryUnlock;
  window.__loloDash.lockNow = lockNow;
  window.__loloDash.startReceiving = startReceiving;
  window.__loloDash.normOrder = normOrder;
  window.__loloDash.S = function () { return S; };
  window.__loloDash.ST = ST;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
