const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const js = ts.transpileModule(fs.readFileSync('src/app/lib/acessoComunidade.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const mod = { exports: {} };
new Function('module', 'exports', js)(mod, mod.exports);
const { exigirAcessoComunidade, filtrarComunidadesPermitidas } = mod.exports;

test('conta comunitária acessa apenas a própria organização e vínculo ausente nega acesso', () => {
  const a = { tipo: 'comunidade', comunidadeId: 'a' };
  assert.doesNotThrow(() => exigirAcessoComunidade(a, 'a'));
  assert.throws(() => exigirAcessoComunidade(a, 'b'), /Sem permissão/);
  assert.throws(() => exigirAcessoComunidade(a, null), /Sem permissão/);
  assert.throws(() => exigirAcessoComunidade({ tipo: 'comunidade', comunidadeId: null }, 'a'), /Sem permissão/);
});

test('listas comunitárias não incluem dados de outras organizações; equipe interna mantém acesso', () => {
  const dados = [{ id: 'a' }, { id: 'b' }, { id: null }];
  assert.deepEqual(filtrarComunidadesPermitidas({ tipo: 'comunidade', comunidadeId: 'a' }, dados, r => r.id), [{ id: 'a' }]);
  assert.deepEqual(filtrarComunidadesPermitidas({ tipo: 'comunidade', comunidadeId: null }, dados, r => r.id), []);
  assert.deepEqual(filtrarComunidadesPermitidas({ tipo: 'interno' }, dados, r => r.id), dados);
});

test('navegação comunitária permite somente a própria organização e as configurações', () => {
  for (const [propria, outra] of [['a','b'], ['b','a']]) {
    const escopo = { tipo: 'comunidade', comunidadeId: propria };
    assert.equal(mod.exports.rotaPermitidaComunidade(escopo, 'organizations', propria), true);
    assert.equal(mod.exports.rotaPermitidaComunidade(escopo, 'organizations', outra), false);
    assert.equal(mod.exports.rotaPermitidaComunidade(escopo, 'overview', undefined), false);
    assert.equal(mod.exports.rotaPermitidaComunidade(escopo, 'schedule', undefined), false);
    assert.equal(mod.exports.rotaPermitidaComunidade(escopo, 'settings', undefined), true);
  }
  assert.equal(mod.exports.rotaPermitidaComunidade({ tipo: 'comunidade', comunidadeId: null }, 'organizations', 'a'), false);
  assert.equal(mod.exports.rotaPermitidaComunidade({ tipo: 'interno' }, 'overview', undefined), true);
});
