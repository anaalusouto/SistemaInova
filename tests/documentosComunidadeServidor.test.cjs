const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function ambiente(comunidadeId) {
  const eventos = [];
  const dados = {
    projetos: { 1: { comunidade_id: 'a' }, 2: { comunidade_id: 'b' } },
    documentos_registro: {
      pa: { area: 'projeto', projeto_id: 1, comunidade_id: null, storage_path: 'a', nome_arquivo: 'a.pdf', tipo_mime: 'application/pdf' },
      pb: { area: 'projeto', projeto_id: 2, comunidade_id: null, storage_path: 'b', nome_arquivo: 'b.pdf', tipo_mime: 'application/pdf' },
      oa: { area: 'parecer', projeto_id: null, comunidade_id: 'a', storage_path: 'oa', nome_arquivo: 'oa.pdf', tipo_mime: 'application/pdf' },
      ob: { area: 'parecer', projeto_id: null, comunidade_id: 'b', storage_path: 'ob', nome_arquivo: 'ob.pdf', tipo_mime: 'application/pdf' },
    },
  };
  const db = { from(tabela) {
    let id, apagar = false;
    const resultado = () => ({ data: dados[tabela]?.[id] ?? null, error: null });
    const q = { select() { return q; }, eq(_campo, valor) { id = valor; return q; },
      delete() { apagar = true; return q; }, async single() { return resultado(); }, async maybeSingle() { return resultado(); },
      then(resolve, reject) { if (apagar) eventos.push(['excluir', id]); return Promise.resolve({ error: null }).then(resolve, reject); } };
    return q;
  }, storage: { from() { return { async createSignedUrl(caminho) { eventos.push(['assinar', caminho]); return { data: { signedUrl: 'url-ficticia' }, error: null }; }, async remove(caminhos) { eventos.push(['remover', ...caminhos]); return { error: null }; } }; } } };
  const cache = new Map();
  function carregar(arquivo) {
    arquivo = path.resolve(arquivo); if (!/\.(ts|tsx|js|cjs)$/.test(arquivo)) arquivo += '.ts';
    if (cache.has(arquivo)) return cache.get(arquivo).exports;
    const mod = { exports: {} }; cache.set(arquivo, mod);
    const js = ts.transpileModule(fs.readFileSync(arquivo, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    new Function('require', 'module', 'exports', js)(nome => {
      if (nome === '@tanstack/react-start') return { createServerFn: () => { const f = { validator() { return f; }, handler(h) { return args => h({ data: args?.data }); } }; return f; } };
      if (nome === './sessao.server') { const usuario = async () => ({ displayName: 'Teste', escopo: { tipo: 'comunidade', comunidadeId } }); return { exigirSessao: usuario, exigirEscrita: usuario }; }
      if (nome.endsWith('/client.server')) return { supabaseAdmin: db };
      return nome.startsWith('.') ? carregar(path.resolve(path.dirname(arquivo), nome)) : require(nome);
    }, mod, mod.exports);
    return mod.exports;
  }
  return { api: carregar('src/app/documentosRegistro.server.ts'), eventos };
}

test('cada comunidade abre e remove somente seus próprios documentos de projeto e parecer', async () => {
  for (const [id, permitidos, negados] of [['a', ['pa', 'oa'], ['pb', 'ob']], ['b', ['pb', 'ob'], ['pa', 'oa']]]) {
    const { api, eventos } = ambiente(id);
    for (const outro of negados) {
      await assert.rejects(api.abrirDocumentoRegistro({ data: { id: outro } }), /Sem permissão/);
      await assert.rejects(api.excluirDocumentoRegistro({ data: { id: outro } }), /Sem permissão/);
    }
    assert.deepEqual(eventos, [], 'Nenhuma URL ou exclusão para documentos de outra comunidade');
    for (const proprio of permitidos) {
      assert.equal((await api.abrirDocumentoRegistro({ data: { id: proprio } })).url, 'url-ficticia');
      await api.excluirDocumentoRegistro({ data: { id: proprio } });
    }
    assert.equal(eventos.filter(e => e[0] === 'assinar').length, 2);
    assert.equal(eventos.filter(e => e[0] === 'excluir').length, 2);
  }
});
