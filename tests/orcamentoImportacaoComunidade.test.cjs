const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function api(arquivo) {
  const usuario = { displayName: 'Conta', escopo: { tipo: 'comunidade', comunidadeId: 'a' } };
  const modulo = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(arquivo, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', js)(nome => {
    if (nome === '@tanstack/react-start') return { createServerFn: () => { const f = { validator() { return f; }, handler(h) { return args => h({ data: args.data }); } }; return f; } };
    if (nome === './sessao.server') return { exigirEscrita: async () => usuario };
    if (nome === './acessoComunidade.server') return { exigirAcessoRecurso: async () => { throw Error('Sem permissão'); } };
    if (nome.endsWith('/client.server')) return { supabaseAdmin: {} };
    if (nome === './lib/orcamentoRevisao') return { validarPlanejado: () => [] };
    return nome.startsWith('.') ? {} : require(nome);
  }, modulo, modulo.exports);
  return modulo.exports;
}
test('edição e importação de orçamento recusam projeto de outra comunidade', async () => {
  const revisao = api('src/app/orcamentoRevisao.server.ts');
  const importacao = api('src/app/orcamentoImportacao.server.ts');
  await assert.rejects(revisao.salvarPlanejado({ data: { projetoId: 2, item: {} } }), /Sem permissão/);
  await assert.rejects(importacao.lerPlanilha({ data: { projetoId: 2, dataUrl: '' } }), /Sem permissão/);
  await assert.rejects(importacao.aplicarImportacao({ data: { projetoId: 2 } }), /Sem permissão/);
});
