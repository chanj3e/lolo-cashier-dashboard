'use strict';

/* كود الحماية. لو مش متحدد في البيئة بيتولّد أول تشغيل وبيتحفظ في data/security.json.
   مفيش حالة «مفيش توكن»: الداشبورد مقفول دايمًا على أي حد مش معاه الكود. */

const fs = require('fs');
const crypto = require('crypto');
const { SEC_FILE, DATA_DIR } = require('./config');
const log = require('./log');

let TOKEN = process.env.DASHBOARD_TOKEN || '';

/* كود الحماية: من البيئة لو موجود، وإلا من data/security.json، وإلا بيتولّد ويتحفظ. */
function loadSecurity() {
  if (TOKEN) return;
  try {
    const o = JSON.parse(fs.readFileSync(SEC_FILE, 'utf8'));
    if (o && typeof o.token === 'string' && o.token) { TOKEN = o.token; return; }
  } catch (e) { if (e.code !== 'ENOENT') log.error('مش قادر أقرا security.json: ' + e.message); }
  TOKEN = crypto.randomBytes(24).toString('hex');
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SEC_FILE, JSON.stringify({ token: TOKEN }, null, 1), { mode: 0o600 });
  } catch (e) { log.error('مش قادر أحفظ security.json: ' + e.message); }
}

/* كل طلبات الداشبورد (الأوردرات وبيانات العملاء والتعديل) بتحتاج الكود ده. */
function tokenOk(req, u) {
  const given = req.headers['x-lolo-token'] || (u && u.searchParams.get('token')) || '';
  return !!TOKEN && given === TOKEN;
}

function token() {
  return TOKEN;
}

module.exports = { loadSecurity, tokenOk, token };
