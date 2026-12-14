const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function ambiente() {
  let consultas = 0;
  const usuario = { displayName: 'Conta', escopo: { tipo: 'comunidade', comunidadeId: 'a' } };
  const db = { from() { consultas++; throw Error('Consulta indevida'); } };
  const m = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync('src/app/orcamento.server.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', js)(nome => {
    if (nome === '@tanstack/react-start') return { createServerFn: () => { const f = { validator() { return f; }, handler(h) { return args => h({ data: args.data }); } }; return f; } };
    if (nome === './sessao.server') return { exigirSessao: async () => usuario, exigirEscrita: async () => usuario };
    if (nome === './acessoComunidade.server') return { exigirAcessoRecurso: async () => { throw Error('Sem permissão'); } };
    if (nome.endsWith('/client.server')) return { supabaseAdmin: db };
    if (nome === './lib/orcamento') return { validarNota: () => [] };
    return require(nome);
  }, m, m.exports);
  return { api: m.exports, consultas: () => consultas };
}
test('conta comunitária não consulta ou altera itens e notas de outro projeto', async () => {
  const a = ambiente();
  for (const [nome, dados] of [
    ['registrarExecucao', { itemId: 'outro' }], ['criarNota', { projetoId: 2 }],
    ['atualizarNota', { notaId: 'outro', dados: {} }], ['excluirNota', { notaId: 'outro' }],
    ['excluirItemDoPlano', { itemId: 'outro' }], ['reverterExclusao', { itemId: 'outro', motivo: 'motivo' }],
    ['historicoDoItem', { itemId: 'outro' }],
  ]) await assert.rejects(a.api[nome]({ data: dados }), /Sem permissão/, nome);
  assert.equal(a.consultas(), 0);
});
