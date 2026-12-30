'use strict';

/* The one place the server prints. Every line carries the same timestamp prefix. */

function stamp() {
  return '[' + new Date().toLocaleTimeString('ar-EG') + ']';
}

function info(message) {
  console.log(stamp() + ' ' + message);
}

function error(message) {
  console.error(stamp() + ' ' + message);
}

module.exports = { info, error };
