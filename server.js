'use strict';

/* ============================================================================
   Lolo cashier dashboard: one Node process serves the cashier screen, the
   customer status page and the order API. Start it with `node server.js`.
   ========================================================================== */

const http = require('http');
const os = require('os');

const { PORT } = require('./src/config');
const { handleRequest } = require('./src/router');
const { loadState } = require('./src/orders');
const { loadSecurity, token } = require('./src/security');
const log = require('./src/log');

loadState();
loadSecurity();

const server = http.createServer(handleRequest);

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    log.error('البورت ' + PORT + ' مشغول. شغّل السيرفر على بورت تاني، مثال:  PORT=8081 node server.js');
    process.exit(1);
  }
  log.error(e && e.stack ? e.stack : String(e));
  process.exit(1);
});

server.listen(PORT, () => {
  const addresses = Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
  log.info('لولو داشبورد الكاشير شغال:');
  log.info('  http://localhost:' + PORT + '/');
  addresses.forEach((ip) => log.info('  http://' + ip + ':' + PORT + '/   (من جهاز تاني على نفس الشبكة)'));
  log.info('  كود الحماية (Token): ' + token());
  log.info('  حطه في الداشبورد: الإعدادات ← كود الحماية، عشان الشاشة تقرأ الأوردرات وتقبلها.');
});
