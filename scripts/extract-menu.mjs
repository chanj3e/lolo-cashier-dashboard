#!/usr/bin/env node
/**
 * extract-menu.mjs — pull the menu data out of a built site file.
 *
 * The restaurant's site is a single self-contained HTML file that defines
 *   window.LOLO_CONFIG = { ... }
 *   window.LOLO_MENU   = { ... }
 * This script copies both blocks verbatim into menu-data.js, which is what the
 * dashboard loads. Nothing is edited: same items, same prices, same photos.
 *
 * Usage:
 *   node scripts/extract-menu.mjs path/to/site-build.html [out.js]
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [, , input, output = resolve(here, '..', 'site', 'menu-data.js')] = process.argv;

if (!input) {
  console.error('usage: node scripts/extract-menu.mjs path/to/site-build.html [out.js]');
  process.exit(1);
}

const html = readFileSync(input, 'utf8');

function block(name) {
  const start = html.indexOf(`window.${name}`);
  if (start < 0) throw new Error(`window.${name} not found in ${input}`);
  const end = html.indexOf('</script>', start);
  if (end < 0) throw new Error(`unterminated <script> for window.${name}`);
  return html.slice(start, end).trim();
}

const config = block('LOLO_CONFIG');
const menu = block('LOLO_MENU');

// sanity check: both blocks must evaluate and look like menu data
const sandbox = {};
new Function('window', `${config}\n${menu}`)(sandbox);
if (!sandbox.LOLO_MENU || !Array.isArray(sandbox.LOLO_MENU.sections)) {
  throw new Error('LOLO_MENU did not evaluate to an object with a sections array');
}
const items = sandbox.LOLO_MENU.sections.reduce((n, s) => n + (s.items || []).length, 0);

const out = `/* menu-data.js — generated from ${input.replace(/\\/g, '/').split('/').pop()}
   window.LOLO_CONFIG + window.LOLO_MENU, copied verbatim (no edits to names, prices or photos). */

${config}

${menu}
`;

writeFileSync(output, out, 'utf8');
console.log(`wrote ${output} — ${sandbox.LOLO_MENU.sections.length} sections, ${items} items, ${(out.length / 1024 / 1024).toFixed(1)} MB`);
