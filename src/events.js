'use strict';

/* The dashboard's live stream: one set of connected screens, one broadcast. */

const clients = new Set();

function broadcast(event, data) {
  const payload = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  for (const res of clients) {
    try { res.write(payload); } catch { clients.delete(res); }
  }
}

module.exports = { clients, broadcast };
