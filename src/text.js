'use strict';

/* Text from the browser is trimmed to one line and cut to the length the field
   is meant to hold. */

function cleanText(v, max) {
  if (v == null) return '';
  return String(v).replace(/\s+/g, ' ').trim().slice(0, max || 200);
}

module.exports = { cleanText };
