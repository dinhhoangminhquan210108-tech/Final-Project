const crypto = require('crypto');

// No 0/O, 1/I/L, so codes are easy to read off a printed receipt.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function randomCode() {
  const bytes = crypto.randomBytes(8);
  const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]);
  return `CB-${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

// Accepts what people actually type: lower case, spaces, missing dashes.
function normaliseCode(input) {
  const raw = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = raw.startsWith('CB') ? raw.slice(2) : raw;
  if (body.length !== 8) return null;
  return `CB-${body.slice(0, 4)}-${body.slice(4)}`;
}

module.exports = { randomCode, normaliseCode };
