'use strict';

/* Paths and environment values. The browser files live in site/, the saved
   orders and the dashboard token in data/. */

const path = require('path');

const PORT = Number(process.env.PORT || 8080);
const ROOT = path.join(__dirname, '..', 'site');
const DATA_DIR = path.join(__dirname, '..', 'data');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const SEC_FILE = path.join(DATA_DIR, 'security.json');
/* الأوردرات بتتحفظ كلها؛ العدد ده حد أقصى للاحتياط بس */
const KEEP_ORDERS = 300;

module.exports = { PORT, ROOT, DATA_DIR, ORDERS_FILE, SEC_FILE, KEEP_ORDERS };
