// `node --experimental-strip-types src/lib/facepunch/register.test.mjs`
import assert from 'node:assert/strict';
import { FacepunchRegisterError, edgeRegisterUrl, registerWithRustPlus } from './register.ts';
import edgeHandler from '../../../netlify/edge-functions/rustplus-register.ts';

const HOST = 'rustplusplus-credentials.netlify.app';
const EDGE = `https://${HOST}/api/edge/rustplus-register`;
const DIRECT = 'https://companion-rust.facepunch.com/api/push/register';
const reg = { authToken: 'SECRET.AUTH', deviceId: 'device', pushToken: 'ExponentPushToken[SECRET]' };
const reply = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const envelope = (upstreamStatus, upstreamBody) => reply({ upstreamStatus, upstreamBody, cfRay: 'ray' });

const run = async (answers, host = HOST) => {
  const calls = [];
  const logged = [];
  const fake = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    const answer = answers[url];
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const result = await registerWithRustPlus(reg, host, (a) => logged.push(a), fake).catch((e) => e);
  return { result, calls, logged };
};

// The auth token may only go to our own deploys.
assert.equal(edgeRegisterUrl(HOST), EDGE);
assert.equal(
  edgeRegisterUrl(`deploy-preview-90--${HOST}`),
  `https://deploy-preview-90--${HOST}/api/edge/rustplus-register`,
);
for (const bad of [undefined, 'localhost:3000', 'evil.com', `${HOST}.evil.com`, `evil.com/--${HOST}`, `x.${HOST}`]) {
  assert.equal(edgeRegisterUrl(bad), null, String(bad));
}

// Edge success: no direct request.
let r = await run({ [EDGE]: envelope(200, '{"token":"new"}') });
assert.equal(r.result, 'new');
assert.deepEqual(r.calls, [
  { url: EDGE, body: { AuthToken: reg.authToken, DeviceId: 'device', PushKind: 3, PushToken: reg.pushToken } },
]);

// Edge rejected by Facepunch: falls back and logs why.
r = await run({ [EDGE]: envelope(410, 'gone'), [DIRECT]: reply({ token: 'new' }) });
assert.equal(r.result, 'new');
assert.deepEqual(r.logged, [{ via: 'edge', status: 410, detail: 'gone', cfRay: 'ray' }]);

// Edge broken in other ways still falls back.
for (const broken of [new Error('down'), reply('<html>', 200), reply('no', 404)]) {
  r = await run({ [EDGE]: broken, [DIRECT]: reply({ token: 'new' }) });
  assert.equal(r.result, 'new');
  assert.equal(r.logged[0].status, null);
}

// Both fail: typed error, and no secrets in what gets logged.
const leaky = `bad ${reg.authToken} ${reg.pushToken} 76561198000000000`;
r = await run({ [EDGE]: envelope(404, leaky), [DIRECT]: reply(leaky, 404) });
assert.ok(r.result instanceof FacepunchRegisterError);
assert.equal(r.result.attempts.length, 2);
assert.equal(r.logged[0].detail, 'bad [auth-token] [push-token] [steam-id]');
assert.ok(!/SECRET|7656/.test(JSON.stringify(r.logged) + r.result.message));

// A success without `token` is a failure, and its body is not logged.
r = await run({ [DIRECT]: reply({ other: 'SECRET' }) }, 'localhost:3000');
assert.ok(r.result instanceof FacepunchRegisterError);
assert.ok(!JSON.stringify(r.logged).includes('SECRET'));

// Edge function: validates input, uses the fixed URL, passes the answer through.
const realFetch = globalThis.fetch;
const post = (body) => new Request(EDGE, { method: 'POST', body });
try {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url, body: JSON.parse(init.body) });
    return new Response('gone', { status: 410, headers: { 'cf-ray': 'abc' } });
  };
  assert.equal((await edgeHandler(new Request(EDGE))).status, 405);
  for (const bad of ['nope', 'null', '{}', '{"AuthToken":1,"DeviceId":"d","PushToken":"p"}']) {
    assert.equal((await edgeHandler(post(bad))).status, 400, bad);
  }
  assert.equal(seen.length, 0);

  const res = await edgeHandler(post('{"AuthToken":"a","DeviceId":"d","PushToken":"p","PushKind":9,"url":"x"}'));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { upstreamStatus: 410, upstreamBody: 'gone', cfRay: 'abc' });
  assert.deepEqual(seen, [{ url: DIRECT, body: { AuthToken: 'a', DeviceId: 'd', PushKind: 3, PushToken: 'p' } }]);

  globalThis.fetch = async () => {
    throw new Error('down');
  };
  assert.equal((await edgeHandler(post('{"AuthToken":"a","DeviceId":"d","PushToken":"p"}'))).status, 502);
} finally {
  globalThis.fetch = realFetch;
}

console.log('facepunch register: ok');
