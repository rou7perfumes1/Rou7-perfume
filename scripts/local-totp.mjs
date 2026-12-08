// Prints the current TOTP code of the LOCAL test admin (secret in supabase/seed-admin.sql). Local dev only.
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

export function totp(base32, nowMs = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of base32.replace(/=+$/, '')) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(nowMs / 30000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

if (import.meta.filename === process.argv[1]) {
  const seed = readFileSync(new URL('../supabase/seed-admin.sql', import.meta.url), 'utf8');
  console.log(totp(seed.match(/local-totp-secret: ([A-Z2-7]+)/)[1]));
}
