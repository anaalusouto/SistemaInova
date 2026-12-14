const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

test('a rota histórica não cria contas nem contém senhas padrão', async () => {
  const codigo = fs.readFileSync('src/routes/api/admin/seed-usuarios.ts', 'utf8');
  assert.doesNotMatch(codigo, /senha\s*:\s*['"]/i);
  let opcoes;
  const m = { exports: {} };
  const js = ts.transpileModule(codigo, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', js)(nome => {
    if (nome === '@tanstack/react-router') return { createFileRoute: () => x => { opcoes = x; return x; } };
    throw Error('A rota desativada não deve carregar outros módulos.');
  }, m, m.exports);
  const resposta = await opcoes.server.handlers.GET();
  assert.equal(resposta.status, 410);
});
