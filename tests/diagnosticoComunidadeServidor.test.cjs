const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function modulo(arquivo, mocks = {}) {
  const mod = { exports: {} };
  const codigo = ts.transpileModule(fs.readFileSync(arquivo, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', codigo)(nome => mocks[nome] ?? (nome.startsWith('.') ? {} : require(nome)), mod, mod.exports);
  return mod.exports;
}
const acesso = modulo('src/app/lib/acessoComunidade.ts');
const recursos = modulo('src/app/acessoComunidade.server.ts', { './lib/acessoComunidade': acesso });
function ambiente() {
  let consultas = 0;
  const usuario = { id: 'usuario', escopo: { tipo: 'comunidade', comunidadeId: 'a' } };
  const db = { from(tabela) {
    consultas++;
    let alvo;
    const q = { select() { return q; }, eq(k, v) { if (k === 'id') alvo = v; return q; }, async maybeSingle() { return { data: tabela === 'diagnosticos' && alvo === 'diag-b' ? { comunidade_id: 'b' } : null, error: null }; } };
    return q;
  } };
  const api = modulo('src/app/diagnosticos.server.ts', {
    '@tanstack/react-start': { createServerFn: () => { const f = { validator() { return f; }, handler(h) { return args => h({ data: args.data }); } }; return f; } },
    './lib/acessoComunidade': acesso, './acessoComunidade.server': recursos,
    './sessao.server': { exigirSessao: async () => usuario, exigirEscrita: async () => usuario },
    '../integrations/supabase/client.server': { supabaseAdmin: db },
  });
  return { api, consultas: () => consultas };
}
test('listar e criar mapeamento recusam outra comunidade antes de consultar ou gravar', async () => {
  const a = ambiente();
  await assert.rejects(a.api.listarDiagnosticosPorComunidade({ data: { comunidadeId: 'b' } }), /Sem permissão/);
  await assert.rejects(a.api.criarDiagnostico({ data: { comunidadeId: 'b', dataAplicacao: '2026-12-03' } }), /Sem permissão/);
  assert.equal(a.consultas(), 0);
});
test('diagnóstico de outra comunidade é recusado mesmo quando informado diretamente por ID', async () => {
  const a = ambiente();
  await assert.rejects(a.api.getDiagnostico({ data: { id: 'diag-b' } }), /Sem permissão/);
  assert.equal(a.consultas(), 1);
});
test('respostas, produtos, parecer, checklist e relatório recusam mapeamento de outra comunidade', async () => {
  for (const nome of ['listarRespostasMatriz', 'listarRespostasIeo', 'listarProdutos', 'listarCategoriasProduto', 'getParecer', 'listarChecklist', 'getDadosCompletosDiagnostico']) {
    const a = ambiente();
    await assert.rejects(a.api[nome]({ data: { diagnosticoId: 'diag-b' } }), /Sem permissão/, nome);
    assert.equal(a.consultas(), 1, nome);
  }
});
