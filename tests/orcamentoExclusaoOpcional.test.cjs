const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function ambiente({ executado = 0, projetoMeta = 7 } = {}) {
  const tabelas = {
    orcamento_itens: [{ id: 'item', projeto_id: 7, item: 'Material', grupo: 'Grupo', categoria: 'Material', situacao: 'Ativo', valor_proposto: 10, valor_executado: executado }],
    etapas: [{ id: 'etapa', meta_id: 'meta', nome: 'Etapa' }],
    metas: [{ id: 'meta', projeto_id: projetoMeta }], plano_riscos: [], orcamento_item_historico: [],
  };
  const db = { from(nome) {
    let filtros = [], op = '', payload;
    const executar = () => {
      const linhas = tabelas[nome];
      const encontrados = linhas.filter(row => filtros.every(([k, v]) => row[k] === v));
      if (op === 'insert') { const row = { id: `novo-${linhas.length + 1}`, ...payload }; linhas.push(row); return { data: row, error: null }; }
      if (op === 'update') encontrados.forEach(row => Object.assign(row, payload));
      if (op === 'delete') encontrados.forEach(row => linhas.splice(linhas.indexOf(row), 1));
      return { data: encontrados[0] ?? null, error: null };
    };
    const q = { select() { return this; }, eq(k, v) { filtros.push([k, v]); return this; },
      insert(v) { op = 'insert'; payload = v; return this; }, update(v) { op = 'update'; payload = v; return this; },
      delete() { op = 'delete'; return this; }, single() { return Promise.resolve(executar()); }, maybeSingle() { return Promise.resolve(executar()); },
      then(ok, fail) { return Promise.resolve(executar()).then(ok, fail); } };
    return q;
  } };
  const mod = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync('src/app/orcamento.server.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', code)(nome => {
    if (nome === '@tanstack/react-start') return { createServerFn: () => { const fn = { validator() { return fn; }, handler(h) { return args => h(args); } }; return fn; } };
    if (nome === './sessao.server') return { exigirEscrita: async () => ({ displayName: 'Teste' }) };
    if (nome === './acessoComunidade.server' || nome === './lib/orcamento') return {};
    if (nome.endsWith('/client.server')) return { supabaseAdmin: db };
    return require(nome);
  }, mod, mod.exports);
  return { api: mod.exports, tabelas };
}

test('exclusão sem risco conserva o motivo e não cria riscos', async () => {
  const a = ambiente();
  assert.equal(await a.api.excluirItemDoPlano({ data: { itemId: 'item', motivo: 'Lançamento incorreto', criarRisco: false } }), null);
  assert.equal(a.tabelas.orcamento_itens[0].situacao, 'Excluído');
  assert.equal(a.tabelas.orcamento_itens[0].motivo_exclusao, 'Lançamento incorreto');
  assert.equal(a.tabelas.plano_riscos.length, 0);
  assert.equal(a.tabelas.orcamento_item_historico[0].detalhe, 'Lançamento incorreto');
});

test('criação opcional exige etapa do projeto e mantém proteção contra execução', async () => {
  const dados = { itemId: 'item', motivo: 'Ajuste', criarRisco: true, etapaId: 'etapa', responsavel: 'Pessoa', probabilidade: 2, impacto: 3 };
  const errado = ambiente({ projetoMeta: 8 });
  await assert.rejects(errado.api.excluirItemDoPlano({ data: dados }), /não pertence/);
  assert.equal(errado.tabelas.plano_riscos.length, 0);
  const pago = ambiente({ executado: 1 });
  await assert.rejects(pago.api.excluirItemDoPlano({ data: { ...dados, criarRisco: false } }), /execução financeira/);
  assert.equal(pago.tabelas.orcamento_itens[0].situacao, 'Ativo');
  const a = ambiente();
  assert.equal(await a.api.excluirItemDoPlano({ data: dados }), 'novo-1');
  assert.equal(a.tabelas.orcamento_itens[0].risco_id, 'novo-1');
  assert.equal(a.tabelas.plano_riscos.length, 1);
});
