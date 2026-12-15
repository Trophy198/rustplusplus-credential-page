// `node --experimental-strip-types src/lib/credentials/credentials.test.mjs`
import assert from 'node:assert/strict';
import { buildCredentialCookies, parseCompleteInput } from './credentials.ts';

const claims = (c) => `${Buffer.from(JSON.stringify(c)).toString('base64')}.c2ln+/w==`;
const now = Date.UTC(2026, 11, 14);
const exp = now / 1000 + 14 * 86400;
const valid = {
  steamId: '76561198000000000',
  registeredToken: claims({ steamId: '1', iss: now / 1000, exp }),
  fcmCredentials: { gcm: { androidId: '123', securityToken: '456' }, fcm: { token: 'abc:DEF_g-h' } },
};

// Pages opened before this change still send the login token; it is dropped.
assert.deepEqual(parseCompleteInput({ ...valid, token: 'bG9naW4=.c2ln' }), valid);
for (const bad of [
  undefined,
  null,
  'text',
  {},
  { ...valid, registeredToken: 'a b' },
  { ...valid, registeredToken: 'a\nb' },
  { ...valid, steamId: '1' },
  { ...valid, steamId: ['76561198000000000'] },
  { ...valid, registeredToken: null },
  { ...valid, fcmCredentials: { ...valid.fcmCredentials, gcm: { androidId: '1 steam_id:2', securityToken: '4' } } },
  { ...valid, fcmCredentials: { gcm: valid.fcmCredentials.gcm } },
]) {
  assert.equal(parseCompleteInput(bad), null, JSON.stringify(bad));
}

const read = (cookie) => JSON.parse(decodeURIComponent(cookie.split(';')[0].slice('config='.length)));
let r = buildCredentialCookies(valid, now);
assert.deepEqual(read(r.cookies[0]), {
  fcm_credentials: valid.fcmCredentials,
  steamId: valid.steamId,
  expire_date: exp,
  issued_date: now / 1000,
  // The bot gets the token Facepunch returned, not the one from the login.
  rustplus_auth_token: valid.registeredToken,
});
assert.match(r.cookies[0], /; HttpOnly; SameSite=Lax; Secure; Expires=Mon, 28 Dec 2026/);
assert.match(r.cookies[1], /^rpp_logged_in=1;/);
assert.deepEqual([r.expiresInDays, r.expSource], [14, 'token']);

// Missing or past expiry falls back to two weeks.
r = buildCredentialCookies({ ...valid, registeredToken: claims({ iss: 1, exp: 2 }) }, now);
assert.deepEqual([read(r.cookies[0]).expire_date, r.expSource], [exp, 'fallback']);
assert.throws(() => buildCredentialCookies({ ...valid, registeredToken: 'garbage' }, now));

console.log('credentials: ok');
