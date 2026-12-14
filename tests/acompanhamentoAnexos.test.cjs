const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function carregar({ semSessao = false, somenteLeitura = false, banco, escopo, validarVinculo } = {}) {
  const eventos = [];
  const sessao = async () => { if (semSessao) throw Error('Sem sessão'); return { displayName: 'Teste', escopo }; };
  const escrita = async () => { await sessao(); if (somenteLeitura) throw Error('Sem permissão'); return { displayName: 'Teste', escopo }; };
  const db = banco ?? { from() { eventos.push('banco'); throw Error('Consulta inesperada'); }, storage: { from() { eventos.push('storage'); throw Error('Storage inesperado'); } } };
  const mod = { exports: {} };
  const codigo = ts.transpileModule(fs.readFileSync('src/app/anexos.server.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', codigo)(name => {
    if (name === '@tanstack/react-start') return { createServerFn: () => { const f = { validator() { return f; }, handler(h) { return args => h({ data: args?.data }); } }; return f; } };
    if (name === './sessao.server') return { exigirSessao: sessao, exigirEscrita: escrita };
    if (name === './acessoComunidade.server') return { exigirAcessoRecurso: async () => {}, exigirRecursoDoProjeto: validarVinculo ?? (async () => {}) };
    if (name.endsWith('/client.server')) return { supabaseAdmin: db };
    return require(name);
  }, mod, mod.exports);
  return { api: mod.exports, eventos };
}

test('anexos recusam leitura sem sessão e gravação por perfil de consulta antes de acessar dados', async () => {
  const anon = carregar({ semSessao: true });
  await assert.rejects(anon.api.urlDoAnexo({ data: { anexoId: 'outro' } }), /Sem sessão/);
  assert.deepEqual(anon.eventos, []);
  const consulta = carregar({ somenteLeitura: true });
  await assert.rejects(consulta.api.enviarAnexo({ data: {} }), /Sem permissão/);
  await assert.rejects(consulta.api.removerAnexo({ data: { anexoId: 'outro' } }), /Sem permissão/);
  assert.deepEqual(consulta.eventos, []);
});

test('anexo comunitário não é enviado se a atividade pertence a outro projeto', async () => {
  const { api, eventos } = carregar({
    escopo: { tipo: 'comunidade', comunidadeId: 'org-a' },
    validarVinculo: async (_db, tipo, atividade, projeto) => {
      assert.deepEqual([tipo, atividade, projeto], ['atividade', 'atividade-outro-projeto', 1]);
      throw Error('O registro não pertence a este projeto.');
    },
  });
  await assert.rejects(api.enviarAnexo({ data: { projetoId: 1, atividadeId: 'atividade-outro-projeto', nomeArquivo: 'a.txt', tipoMime: 'text/plain', dataUrl: 'YQ==' } }), /não pertence/);
  assert.deepEqual(eventos, []);
});

test('falha ao registrar anexo limpa o arquivo enviado sem criar referência quebrada', async () => {
  const eventos = [];
  const banco = {
    from(tabela) {
      if (tabela === 'logs_comunicacao') return { select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: { comunidade_id: 'org-sintetica' } }; } };
      if (tabela === 'projeto_anexos') return { insert(dados) { eventos.push(['metadados', dados.comunidade_id, dados.log_comunicacao_id]); return this; }, select() { return this; }, async single() { return { error: { message: 'falha simulada' } }; } };
      throw Error('Tabela inesperada');
    },
    storage: { from() { return { async upload(caminho) { eventos.push(['upload', caminho]); return { error: null }; }, async remove(caminhos) { eventos.push(['remover', caminhos]); return { error: null }; } }; } },
  };
  const { api } = carregar({ banco });
  await assert.rejects(api.enviarAnexo({ data: { projetoId: null, logComunicacaoId: 'contato-sintetico', nomeArquivo: 'a.txt', tipoMime: 'text/plain', dataUrl: 'YQ==' } }), /falha simulada/);
  assert.deepEqual(eventos.map(e => e[0]), ['upload', 'metadados', 'remover']);
  assert.equal(eventos[0][1], eventos[2][1][0]);
  assert.deepEqual(eventos[1], ['metadados', 'org-sintetica', 'contato-sintetico']);
});
