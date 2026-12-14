const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function carregar(arquivo, comunidadeId) {
  const eventos = [];
  const cache = new Map();
  function modulo(nomeArquivo) {
    nomeArquivo = path.resolve(nomeArquivo);
    if (!/\.(ts|tsx|js|cjs)$/.test(nomeArquivo)) nomeArquivo += '.ts';
    if (cache.has(nomeArquivo)) return cache.get(nomeArquivo).exports;
    const m = { exports: {} }; cache.set(nomeArquivo, m);
    const js = ts.transpileModule(fs.readFileSync(nomeArquivo, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    new Function('require', 'module', 'exports', js)(nome => {
      if (nome === '@tanstack/react-start') return { createServerFn: () => { const f = { validator() { return f; }, handler(h) { return args => h({ data: args?.data }); } }; return f; } };
      if (nome === './sessao.server') {
        const usuario = async () => ({ login: 'ficticio', displayName: 'Teste', escopo: { tipo: 'comunidade', comunidadeId } });
        return { exigirSessao: usuario, exigirEscrita: usuario };
      }
      if (nome.endsWith('/client.server')) { eventos.push('banco'); throw new Error('Banco não deveria ser acessado.'); }
      return nome.startsWith('.') ? modulo(path.resolve(path.dirname(nomeArquivo), nome)) : require(nome);
    }, m, m.exports);
    return m.exports;
  }
  return { api: modulo(arquivo), eventos };
}

test('contas comunitárias não acessam dados de gestão interna nem mural por chamada direta', async () => {
  for (const id of ['a', 'b']) {
    const mural = carregar('src/app/mensagens.server.ts', id);
    await assert.rejects(mural.api.listarMensagens(), /somente para a equipe interna/);
    await assert.rejects(mural.api.enviarMensagem({ data: { texto: 'Teste', autorLogin: 'ficticio', autorNome: 'Teste' } }), /somente para a equipe interna/);
    assert.deepEqual(mural.eventos, []);
    const quadro = carregar('src/app/tarefasGestao.server.ts', id);
    await assert.rejects(quadro.api.listarTarefasGestao(), /somente para a equipe interna/);
    assert.deepEqual(quadro.eventos, []);
    const atribuicoes = carregar('src/app/atribuicoes.server.ts', id);
    await assert.rejects(atribuicoes.api.listarAtribuicoes({ data: { login: 'outra-conta' } }), /somente para a equipe interna/);
    assert.deepEqual(atribuicoes.eventos, []);
    const rotas = carregar('src/app/cronogramaRotas.server.ts', id);
    await assert.rejects(rotas.api.obterCronogramaRotas(), /somente para a equipe interna/);
    assert.deepEqual(rotas.eventos, []);
  }
});
