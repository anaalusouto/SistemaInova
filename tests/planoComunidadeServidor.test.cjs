const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function ambiente({ permitido = false, leitura = false } = {}) {
  let gravacoes = 0; const chamadas = [];
  const usuario = { id: 'conta', displayName: 'Conta', role: 'estagiario', escopo: { tipo: 'comunidade', comunidadeId: 'a' } };
  const db = { from() { gravacoes++; throw Error('Consulta inesperada'); }, rpc(nome, args) { gravacoes++; chamadas.push({nome,args}); return Promise.resolve({data:'meta-ficticia',error:null}); } };
  const m = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync('src/app/planoTrabalho.server.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', js)(nome => {
    if (nome === '@tanstack/react-start') return { createServerFn: () => { const f = { validator() { return f; }, handler(h) { return args => h({ data: args.data }); } }; return f; } };
    if (nome === './sessao.server') return { exigirEscrita: async () => { if (leitura) throw Error('Sem permissão'); return usuario; } };
    if (nome === './acessoComunidade.server') return { exigirAcessoRecurso: async (_db, _escopo, _tipo, id) => { if (!permitido || id !== 1) throw Error('Sem permissão'); } };
    if (nome.endsWith('/client.server')) return { supabaseAdmin: db };
    if (nome === './lib/conclusaoPlano') return { validarConclusaoInput() {} };
    if (nome === './lib/planoTrabalho') return {};
    return require(nome);
  }, m, m.exports);
  return { api: m.exports, gravacoes: () => gravacoes, chamadas };
}
test('plano recusa alteração de registros de outra comunidade antes de gravar', async () => {
  const a = ambiente();
  for (const [nome, dados] of [
    ['criarMetaDoProjeto', { projetoId: 2, nome: 'Meta de outra comunidade' }],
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

test('comunidade cria meta apenas no projeto autorizado, com autoria da sessão', async () => {
  const a=ambiente({permitido:true});
  assert.equal(await a.api.criarMetaDoProjeto({data:{projetoId:1,nome:'  Meta teste  '}}),'meta-ficticia');
  assert.deepEqual(a.chamadas,[{nome:'criar_meta_plano',args:{p_projeto:1,p_nome:'Meta teste',p_autor:'Conta',p_papel:'estagiario'}}]);
  await assert.rejects(a.api.criarMetaDoProjeto({data:{projetoId:1,nome:' '}}),/título/);
  await assert.rejects(ambiente({permitido:true,leitura:true}).api.criarMetaDoProjeto({data:{projetoId:1,nome:'Meta'}}),/permissão/);
  assert.equal(a.gravacoes(),1);
});
