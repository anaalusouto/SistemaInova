const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function ambiente(comunidade) {
  let consultas = 0;
  const usuario = { id: 'usuario-a', escopo: { tipo: 'comunidade', comunidadeId: comunidade } };
  const db = { from(tabela) {
    consultas++;
    const filtros = {};
    const q = { select() { return q; }, eq(k, v) { filtros[k] = v; return q; }, maybeSingle: async () => ({ data: filtros.id === 'diag-a' && filtros.comunidade_id === 'a' ? { id: 'diag-a', status: 'em_edicao' } : null, error: null }), order: async () => ({ data: [], error: null }) };
    return q;
  } };
  const cache = new Map();
  function carregar(arquivo) {
    arquivo = path.resolve(arquivo.endsWith('.ts') ? arquivo : `${arquivo}.ts`);
    if (cache.has(arquivo)) return cache.get(arquivo).exports;
    const mod = { exports: {} }; cache.set(arquivo, mod);
    const js = ts.transpileModule(fs.readFileSync(arquivo, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    new Function('require', 'module', 'exports', js)(nome => {
      if (nome === '@tanstack/react-start') return { createServerFn: () => { const x = { validator() { return x; }, handler(fn) { return args => fn(args); } }; return x; } };
      if (nome === './sessao.server') return { exigirSessao: async () => usuario, exigirEscrita: async () => usuario };
      if (nome.endsWith('/client.server')) return { supabaseAdmin: db };
      if (nome === './diagnostic/cadernoCria') return { validarRespostaCaderno() {} };
      return nome.startsWith('.') ? carregar(path.resolve(path.dirname(arquivo), nome)) : require(nome);
    }, mod, mod.exports);
    return mod.exports;
  }
  return { api: carregar('src/app/caderno.server.ts'), consultas: () => consultas };
}

test('API do caderno impede leitura ou escrita com comunidade de outra conta', async () => {
  const a = ambiente('a');
  await assert.rejects(a.api.listarRespostasCaderno({ data: { diagnosticoId: 'diag-b', organizacaoId: 'b' } }), /Sem permissão/);
  await assert.rejects(a.api.salvarRespostaCaderno({ data: { diagnosticoId: 'diag-b', organizacaoId: 'b' } }), /Sem permissão/);
  assert.equal(a.consultas(), 0);
});
test('API do caderno confere que o mapeamento pertence à comunidade informada', async () => {
  const a = ambiente('a');
  await assert.rejects(a.api.listarRespostasCaderno({ data: { diagnosticoId: 'diag-b', organizacaoId: 'a' } }), /não pertence/);
  assert.deepEqual(await a.api.listarRespostasCaderno({ data: { diagnosticoId: 'diag-a', organizacaoId: 'a' } }), []);
});
