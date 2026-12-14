const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('notificações são internas às operações autorizadas e não têm endpoints próprios', () => {
  const usuarios = fs.readFileSync('src/app/usuarios.server.ts', 'utf8');
  const email = fs.readFileSync('src/app/emailNotificacoes.server.ts', 'utf8');
  const projetos = fs.readFileSync('src/app/projetos.server.ts', 'utf8');
  assert.doesNotMatch(usuarios, /export const avisar(?:NovaSolicitacao|SolicitacaoDecidida)\s*=\s*createServerFn/);
  assert.doesNotMatch(email, /createServerFn/);
  assert.equal((projetos.match(/import\('\.\/emailNotificacoes\.server'\)/g) ?? []).length, 3);
  const submeter = projetos.slice(projetos.indexOf('export const submeterEdicaoMeta'), projetos.indexOf('export const aprovarEdicaoMeta'));
  const envio = submeter.indexOf("import('./emailNotificacoes.server')");
  assert.ok(submeter.indexOf('await exigirEscrita()') >= 0 && submeter.indexOf('await exigirEscrita()') < envio);
  assert.ok(submeter.indexOf('await protegerProjeto(') >= 0 && submeter.indexOf('await protegerProjeto(') < envio);
  for (const [inicio, fim] of [['aprovarEdicaoMeta', 'rejeitarEdicaoMeta'], ['rejeitarEdicaoMeta', 'addRisco']]) {
    const decisao = projetos.slice(projetos.indexOf(`export const ${inicio}`), projetos.indexOf(`export const ${fim}`));
    assert.ok(decisao.indexOf('await exigirAdmin()') >= 0 && decisao.indexOf('await exigirAdmin()') < decisao.indexOf("import('./emailNotificacoes.server')"));
  }
});
