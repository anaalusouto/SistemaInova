const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function apiPara(escopo) {
  const comunidades = [
    { id: 'a', code: 'A', nome: 'Comunidade A', status: 'Ativa' },
    { id: 'b', code: 'B', nome: 'Comunidade B', status: 'Ativa' },
  ];
  const filtros = [];
  const db = { from(tabela) {
    assert.equal(tabela, 'comunidades');
    const q = { select() { return q; }, order() { return q; }, eq(campo, valor) { filtros.push([campo, valor]); return q; },
      then(resolve, reject) { return Promise.resolve({ data: comunidades.filter(c => filtros.every(([k, v]) => c[k] === v)), error: null }).then(resolve, reject); } };
    return q;
  } };
  const mod = { exports: {} };
  const codigo = ts.transpileModule(fs.readFileSync('src/app/comunidades.server.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', codigo)(nome => {
    if (nome === '@tanstack/react-start') return { createServerFn: () => ({ handler: fn => fn }) };
    if (nome === './sessao.server') return { exigirSessao: async () => ({ escopo }) };
    if (nome.endsWith('/client.server')) return { supabaseAdmin: db };
    if (nome === './lib/navegacaoOrg') return { nomeCurtoOrg: nome => nome };
    return require(nome);
  }, mod, mod.exports);
  return { api: mod.exports, filtros };
}

test('a listagem usa a comunidade da sessão para cada uma das duas contas', async () => {
  for (const id of ['a', 'b']) {
    const { api, filtros } = apiPara({ tipo: 'comunidade', comunidadeId: id });
    const resultado = await api.listarComunidades();
    assert.deepEqual(resultado.map(c => c.id), [id]);
    assert.deepEqual(filtros, [['id', id]]);
  }
  const invalida = apiPara({ tipo: 'comunidade', comunidadeId: null });
  await assert.rejects(invalida.api.listarComunidades(), /sem comunidade vinculada/);
  const interna = apiPara({ tipo: 'interno' });
  assert.deepEqual((await interna.api.listarComunidades()).map(c => c.id), ['a', 'b']);
});
