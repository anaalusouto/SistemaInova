const { test } = require('node:test');
const assert = require('node:assert/strict');

test('proteção de origem permite a plataforma e recusa sites externos', async () => {
  const { isCsrfRequestAllowed } = await import('@tanstack/start-client-core');
  const contexto = headers => ({ request: new Request('https://sistema.test/_server/teste', { method: 'POST', headers }) });
  assert.equal(await isCsrfRequestAllowed({}, contexto({ 'sec-fetch-site': 'same-origin' })), true);
  assert.equal(await isCsrfRequestAllowed({}, contexto({ origin: 'https://sistema.test' })), true);
  assert.equal(await isCsrfRequestAllowed({}, contexto({ 'sec-fetch-site': 'cross-site', origin: 'https://externo.test' })), false);
  assert.equal(await isCsrfRequestAllowed({}, contexto({ origin: 'https://externo.test' })), false);
  assert.equal(await isCsrfRequestAllowed({}, contexto({})), false);
});
