'use strict';
/** Phone notifications by the Web Push standard (RFC 8291 and 8292), with nothing but Node's own crypto. */
const crypto = require('crypto');
const b64 = (x) => Buffer.from(x).toString('base64url'), un = (x) => Buffer.from(String(x || ''), 'base64url'), mac = (k, ...x) => crypto.createHmac('sha256', k).update(Buffer.concat(x.map((y) => Buffer.from(y)))).digest();
const ONE = Buffer.from([1]);
/** Only the push services of the browsers themselves, so nobody can make this server call another address. */
const HOSTS = /^(fcm\.googleapis\.com|jmt17\.google\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;
function valid(s) {
  try { const u = new URL(s.endpoint); return u.protocol === 'https:' && !u.port && HOSTS.test(u.hostname) && s.endpoint.length < 1000 && un(s.keys.p256dh).length === 65 && un(s.keys.auth).length === 16; } catch { return false; }
}
function keys() { const e = crypto.createECDH('prime256v1'); e.generateKeys(); return { pub: b64(e.getPublicKey()), key: b64(e.getPrivateKey()) }; }
function token(origin, v, site) {
  const p = un(v.pub), key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(p.subarray(1, 33)), y: b64(p.subarray(33)), d: v.key } });
  const t = `${b64('{"typ":"JWT","alg":"ES256"}')}.${b64(JSON.stringify({ aud: origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: site }))}`;
  return `${t}.${b64(crypto.sign('sha256', Buffer.from(t), { key, dsaEncoding: 'ieee-p1363' }))}`;
}
/** The message, readable only by the browser that owns the subscription. */
function seal(sub, text) {
  const ua = un(sub.keys.p256dh), e = crypto.createECDH('prime256v1'), as = e.generateKeys(), salt = crypto.randomBytes(16);
  const ikm = mac(mac(un(sub.keys.auth), e.computeSecret(ua)), 'WebPush: info\0', ua, as, ONE), prk = mac(salt, ikm);
  const c = crypto.createCipheriv('aes-128-gcm', mac(prk, 'Content-Encoding: aes128gcm\0', ONE).subarray(0, 16), mac(prk, 'Content-Encoding: nonce\0', ONE).subarray(0, 12)), rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}
/** Returns false when that phone no longer takes notifications. */
async function send(sub, v, msg) {
  try {
    const u = new URL(sub.endpoint), r = await fetch(u, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4000), headers: { TTL: '86400', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: `vapid t=${token(u.origin, v, 'https://raajply-ac7ff.web.app')}, k=${v.pub}` }, body: seal(sub, JSON.stringify(msg)) });
    if (!r.ok) console.error('[push]', r.status); return ![404, 410].includes(r.status);
  } catch (e) { console.error('[push]', e.name); return true; }
}
module.exports = { valid, keys, seal, send };
