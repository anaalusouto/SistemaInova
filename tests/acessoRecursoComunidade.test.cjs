const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const cache = new Map();
function carregar(arquivo) {
  arquivo = path.resolve(arquivo.endsWith('.ts') ? arquivo : `${arquivo}.ts`);
  if (cache.has(arquivo)) return cache.get(arquivo).exports;
  const mod = { exports: {} }; cache.set(arquivo, mod);
  const js = ts.transpileModule(fs.readFileSync(arquivo, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('require', 'module', 'exports', js)(nome => nome.startsWith('.') ? carregar(path.resolve(path.dirname(arquivo), nome)) : require(nome), mod, mod.exports);
  return mod.exports;
}
const { exigirAcessoRecurso } = carregar('src/app/acessoComunidade.server.ts');
function banco(linhas, falha = false) {
  return { from: tabela => ({ select: coluna => ({ eq: (_, id) => ({ maybeSingle: async () => ({ data: linhas[tabela]?.[id] ? typeof linhas[tabela][id] === 'object' ? linhas[tabela][id] : { [coluna]: linhas[tabela][id] } : null, error: falha ? { message: 'erro' } : null }) }) }) }) };
}
test('projeto e mapeamento são autorizados pela organização obtida do banco', async () => {
  const db = banco({ projetos: { 1: 'a', 2: 'b' }, diagnosticos: { d1: 'a', d2: 'b' } });
  const usuario = { tipo: 'comunidade', comunidadeId: 'a' };
  assert.equal(await exigirAcessoRecurso(db, usuario, 'projeto', 1), 'a');
  assert.equal(await exigirAcessoRecurso(db, usuario, 'diagnostico', 'd1'), 'a');
  await assert.rejects(exigirAcessoRecurso(db, usuario, 'projeto', 2), /Sem permissão/);
  await assert.rejects(exigirAcessoRecurso(db, usuario, 'diagnostico', 'd2'), /Sem permissão/);
  await assert.rejects(exigirAcessoRecurso(db, usuario, 'diagnostico', 'inexistente'), /não encontrado/);
});
test('falhas e vínculos ausentes negam acesso comunitário', async () => {
  const usuario = { tipo: 'comunidade', comunidadeId: null };
  await assert.rejects(exigirAcessoRecurso(banco({ projetos: { 1: 'a' } }), usuario, 'projeto', 1), /Sem permissão/);
  await assert.rejects(exigirAcessoRecurso(banco({ projetos: { 1: 'a' } }, true), usuario, 'projeto', 1), /indisponível/);
});
test('anexos herdam organização do projeto ou mapeamento, inclusive ao manipular IDs', async () => {
  const db = banco({ projetos: { 1: 'a', 2: 'b' }, diagnosticos: { d1: 'a', d2: 'b' }, projeto_anexos: { pa: { projeto_id: 1 }, pb: { projeto_id: 2 }, ca: { comunidade_id: 'a' }, cb: { comunidade_id: 'b' }, conflito: { projeto_id: 1, comunidade_id: 'b' } }, diagnostico_anexos: { da: 'd1', db: 'd2' } });
  const usuario = { tipo: 'comunidade', comunidadeId: 'a' };
  assert.equal(await exigirAcessoRecurso(db, usuario, 'anexoProjeto', 'pa'), 'a');
  assert.equal(await exigirAcessoRecurso(db, usuario, 'anexoDiagnostico', 'da'), 'a');
  await assert.rejects(exigirAcessoRecurso(db, usuario, 'anexoProjeto', 'pb'), /Sem permissão/);
  await assert.rejects(exigirAcessoRecurso(db, usuario, 'anexoDiagnostico', 'db'), /Sem permissão/);
  assert.equal(await exigirAcessoRecurso(db, usuario, 'anexoProjeto', 'ca'), 'a');
  await assert.rejects(exigirAcessoRecurso(db, usuario, 'anexoProjeto', 'cb'), /Sem permissão/);
  await assert.rejects(exigirAcessoRecurso(db, usuario, 'anexoProjeto', 'conflito'), /inconsistentes/);
});
test('atividades, notas e contatos herdam o acesso de seus registros de origem', async () => {
  const db = banco({ projetos: { 1: 'a', 2: 'b' }, metas: { ma: 1, mb: 2 }, etapas: { ea: 'ma', eb: 'mb' }, atividades: { aa: 'ea', ab: 'eb' }, orcamento_notas: { na: 1, nb: 2 }, logs_comunicacao: { ca: 'a', cb: 'b' } });
  const usuario = { tipo: 'comunidade', comunidadeId: 'a' };
  for (const [tipo, permitido, negado] of [['atividade', 'aa', 'ab'], ['notaOrcamento', 'na', 'nb'], ['contato', 'ca', 'cb']]) {
    assert.equal(await exigirAcessoRecurso(db, usuario, tipo, permitido), 'a');
    await assert.rejects(exigirAcessoRecurso(db, usuario, tipo, negado), /Sem permissão/);
  }
});

test('duas comunidades fictícias só acessam seus próprios projetos e anexos, em ambos os sentidos', async () => {
  const db = banco({ projetos: { 1: 'a', 2: 'b' }, projeto_anexos: { aa: { projeto_id: 1 }, ab: { projeto_id: 2 } } });
  for (const [comunidadeId, proprio, outro, anexoProprio, anexoOutro] of [['a', 1, 2, 'aa', 'ab'], ['b', 2, 1, 'ab', 'aa']]) {
    const usuario = { tipo: 'comunidade', comunidadeId };
    assert.equal(await exigirAcessoRecurso(db, usuario, 'projeto', proprio), comunidadeId);
    assert.equal(await exigirAcessoRecurso(db, usuario, 'anexoProjeto', anexoProprio), comunidadeId);
    await assert.rejects(exigirAcessoRecurso(db, usuario, 'projeto', outro), /Sem permissão/);
    await assert.rejects(exigirAcessoRecurso(db, usuario, 'anexoProjeto', anexoOutro), /Sem permissão/);
  }
});

test('uma edição não pode apontar para um registro de outro projeto, mesmo na mesma comunidade', async () => {
  const { exigirRecursoDoProjeto } = carregar('src/app/acessoComunidade.server.ts');
  const db = banco({ projetos: { 1: 'a', 2: 'a' }, metas: { ma: 1, mb: 2 }, etapas: { ea: 'ma', eb: 'mb' }, atividades: { aa: 'ea', ab: 'eb' } });
  await exigirRecursoDoProjeto(db, 'atividade', 'aa', 1);
  await assert.rejects(exigirRecursoDoProjeto(db, 'atividade', 'ab', 1), /não pertence/);
  await assert.rejects(exigirRecursoDoProjeto(db, 'atividade', 'inexistente', 1), /não encontrado/);
});
