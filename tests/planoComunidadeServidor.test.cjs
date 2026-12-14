const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function ambiente() {
  let gravacoes = 0;
  const usuario = { id: 'conta', displayName: 'Conta', role: 'estagiario', escopo: { tipo: 'comunidade', comunidadeId: 'a' } };
  const db = { from() { gravacoes++; throw Error('Consulta inesperada'); }, rpc() { gravacoes++; throw Error('RPC indevida'); } };
  const m = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync('src/app/planoTrabalho.server.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', js)(nome => {
    if (nome === '@tanstack/react-start') return { createServerFn: () => { const f = { validator() { return f; }, handler(h) { return args => h({ data: args.data }); } }; return f; } };
    if (nome === './sessao.server') return { exigirEscrita: async () => usuario };
    if (nome === './acessoComunidade.server') return { exigirAcessoRecurso: async () => { throw Error('Sem permissão'); } };
    if (nome.endsWith('/client.server')) return { supabaseAdmin: db };
    if (nome === './lib/conclusaoPlano') return { validarConclusaoInput() {} };
    if (nome === './lib/planoTrabalho') return {};
    return require(nome);
  }, m, m.exports);
  return { api: m.exports, gravacoes: () => gravacoes };
}
test('plano recusa alteração de registros de outra comunidade antes de gravar', async () => {
  const a = ambiente();
  for (const [nome, dados] of [
    ['alterarConclusaoPlano', { tipo: 'meta', id: 'outro', concluido: false }],
    ['salvarPeriodoDaEtapa', { etapaId: 'outro' }], ['excluirMeta', { metaId: 'outro' }],
    ['criarEtapaDaMeta', { metaId: 'outro', nome: 'Etapa' }], ['renomearEtapa', { etapaId: 'outro', nome: 'Etapa' }],
    ['excluirEtapa', { etapaId: 'outro' }], ['excluirAtividade', { atividadeId: 'outro' }],
    ['criarTarefa', { atividadeId: 'outro', titulo: 'Tarefa' }], ['renomearTarefa', { tarefaId: 'outro', titulo: 'Tarefa' }],
    ['excluirTarefa', { tarefaId: 'outro' }], ['excluirRisco', { riscoId: 'outro' }],
    ['excluirParecer', { parecerId: 'outro' }], ['definirResponsavel', { atividadeId: 'outro', responsavel: '' }],
  ]) await assert.rejects(a.api[nome]({ data: dados }), /Sem permissão/, nome);
  assert.equal(a.gravacoes(), 0);
});
