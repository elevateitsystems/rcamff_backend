/**
 * Node 25+ removed Buffer.SlowBuffer. buffer-equal-constant-time@1.0.1
 * (pulled in by jsonwebtoken -> jwa) reads SlowBuffer.prototype at load time
 * and crashes the process. Fall back to Buffer when SlowBuffer is missing.
 */
const fs = require('fs');
const path = require('path');

const target = path.join(
  __dirname,
  '..',
  'node_modules',
  'buffer-equal-constant-time',
  'index.js',
);

const needle = "var SlowBuffer = require('buffer').SlowBuffer;";
const replacement =
  "var SlowBuffer = require('buffer').SlowBuffer || require('buffer').Buffer;";

if (!fs.existsSync(target)) {
  process.exit(0);
}

const source = fs.readFileSync(target, 'utf8');
if (source.includes(replacement) || !source.includes(needle)) {
  process.exit(0);
}

fs.writeFileSync(target, source.replace(needle, replacement));
