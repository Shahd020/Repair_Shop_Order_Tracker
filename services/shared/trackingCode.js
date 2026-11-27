// Tracking codes (shared by orders-service and portal-service): "RS-" + 6 characters customers can read without mistakes.
// 0/O and 1/I are left out because they look alike on a receipt.
const crypto = require('node:crypto');

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 characters → 32^6 ≈ 1 billion codes
const CODE_LENGTH = 6;
const PATTERN = /^RS-[2-9A-HJ-NP-Z]{6}$/;             // same rule as the CHECK in schema.sql

/**
 * New random code, e.g. "RS-7K4Q9P".
 * crypto.randomInt is cryptographically secure (Math.random is predictable), so nobody can
 * guess the next customer's code and look up their repair.
 */
function generateTrackingCode() {
  let code = 'RS-';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    code += ALPHABET[crypto.randomInt(ALPHABET.length)];
  }
  return code;
}

const isValidTrackingCode = (code) => typeof code === 'string' && PATTERN.test(code);

module.exports = { generateTrackingCode, isValidTrackingCode, ALPHABET };
