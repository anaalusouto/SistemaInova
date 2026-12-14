const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), ts = require('typescript');
function ambiente({ leitura = false, semSessao = false, comunitario = false } = {}) {
  const eventos = [];
  const sessao = async () => { if (semSessao) throw Error('Sem sessão'); return comunitario ? { escopo: { tipo: 'comunidade', comunidadeId: 'a' } } : {}; };
  const escrita = async () => { const usuario = await sessao(); if (leitura) throw Error('Sem permissão'); return usuario; };
  const db = { from(tabela) { const b = { select() { return b; }, eq() { return b; }, upsert(dados) { eventos.push({ tabela, dados }); return Promise.resolve({ error:null }); }, delete() { eventos.push({ tabela, remover:true }); return b; }, then(resolve) { return Promise.resolve({ data: [], error:null }).then(resolve); } }; return b; } };
  const m = { exports:{} }, js = ts.transpileModule(fs.readFileSync('src/app/projetoUsuarios.server.ts','utf8'), { compilerOptions:{ module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require','module','exports',js)(r => {
    if (r === '@tanstack/react-start') return { createServerFn: () => { const f = { validator() { return f; }, handler(h) { return args => h({data:args.data}); } }; return f; } };
    if (r === './sessao.server') return { exigirSessao:sessao, exigirEscrita:escrita };
    if (r === './acessoComunidade.server') return { exigirAcessoRecurso: async (_db, _escopo, _tipo, id) => { if (id !== 1) throw Error('Sem permissão'); } };
    if (r.endsWith('/client.server')) return { supabaseAdmin:db };
    return require(r);
  },m,m.exports);
  return { api:m.exports, eventos };
}
test('acesso de consulta não altera vínculos e requisições sem sessão são recusadas', async () => {
  const dados={projetoId:1,usuarioId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',vincular:true};
  const consulta=ambiente({leitura:true}); await assert.rejects(consulta.api.alterarUsuarioProjeto({data:dados}),/Sem permissão/); assert.deepEqual(consulta.eventos,[]);
  const anon=ambiente({semSessao:true}); await assert.rejects(anon.api.listarUsuariosProjeto({data:{projetoId:1}}),/Sem sessão/);
  const editor=ambiente(); await editor.api.alterarUsuarioProjeto({data:dados}); assert.equal(editor.eventos.length,1);
  await assert.rejects(editor.api.alterarUsuarioProjeto({data:{...dados, usuarioId:'inválido'}}),/inválido/); assert.equal(editor.eventos.length,1);
});

test('conta comunitária não altera vínculos e não lista pessoas de outro projeto', async () => {
  const a = ambiente({ comunitario: true });
  await assert.rejects(a.api.listarUsuariosProjeto({ data: { projetoId: 2 } }), /Sem permissão/);
  await assert.rejects(a.api.alterarUsuarioProjeto({ data: { projetoId: 1, usuarioId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', vincular: true } }), /equipe interna/);
  assert.deepEqual(a.eventos, []);
});

test('tag CESUPA altera somente identificação e exige credenciais administrativas', async () => {
  const { scryptSync } = require('node:crypto');
  const credencial = `sal:${scryptSync('senha-teste','sal',64).toString('hex')}`;
  const patches=[];
  const db={from(){ const q={select(){return q},ilike(){return q},async maybeSingle(){return {data:{senha_hash:credencial,papel:'admin',admin_override:false}}},update(p){patches.push(p);return q},then(resolve){return Promise.resolve({error:null}).then(resolve)}};return q;}};
  const m={exports:{}}, js=ts.transpileModule(fs.readFileSync('src/app/usuarios.server.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','module','exports',js)(r=>{
    if(r==='@tanstack/react-start')return {createServerFn:()=>{const f={validator(){return f},handler(h){return args=>h({data:args.data})}};return f}};
    if(r.endsWith('/client.server'))return {supabaseAdmin:db};
    if(r==='./email.server')return {};
    return require(r);
  },m,m.exports);
  await m.exports.atualizarUsuario({data:{actingLogin:'admin',actingSenha:'senha-teste',alvoLogin:'pessoa',tagCesupa:true}});
  assert.deepEqual(patches,[{tag_cesupa:true}]);
  await assert.rejects(m.exports.atualizarUsuario({data:{actingLogin:'admin',actingSenha:'errada',alvoLogin:'pessoa',tagCesupa:true}}),/inválidas/);
  assert.equal(patches.length,1);
});

test('cadastro comunitário exige administrador e vínculo existente, sem poderes administrativos', async () => {
  const { scryptSync } = require('node:crypto');
  const credencial = `sal:${scryptSync('senha-teste','sal',64).toString('hex')}`;
  const gravados = [];
  const org = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const db = { from(tabela) {
    let login;
    const q = { select() { return q; }, ilike(_, valor) { login = valor; return q; }, eq() { return q; },
      async maybeSingle() { return { data: tabela === 'comunidades' ? { id: org } : login === 'admin' ? { senha_hash: credencial, papel: 'admin', admin_override: false } : null, error: null }; },
      async insert(linha) { gravados.push(linha); return { error: null }; } };
    return q;
  } };
  const m = { exports: {} }, js = ts.transpileModule(fs.readFileSync('src/app/usuarios.server.ts','utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require','module','exports',js)(r => {
    if (r === '@tanstack/react-start') return { createServerFn: () => { const f = { validator() { return f; }, handler(h) { return args => h({ data: args.data }); } }; return f; } };
    if (r.endsWith('/client.server')) return { supabaseAdmin: db };
    if (r === './email.server') return {};
    return require(r);
  }, m, m.exports);
  const dados = { actingLogin: 'admin', actingSenha: 'senha-teste', login: 'conta', senha: 'senha', nomeExibicao: 'Comunidade', role: 'estagiario', comunidadeAcessoId: org };
  await assert.rejects(m.exports.criarUsuario({ data: { ...dados, actingSenha: 'incorreta' } }), /inválidas/);
  await assert.rejects(m.exports.criarUsuario({ data: { ...dados, role: 'admin' } }), /administrativos/);
  await m.exports.criarUsuario({ data: dados });
  assert.equal(gravados.length, 1);
  assert.equal(gravados[0].tipo_acesso, 'comunidade');
  assert.equal(gravados[0].comunidade_acesso_id, org);
  assert.equal(gravados[0].admin_override, false);
  assert.notEqual(gravados[0].senha_hash, dados.senha);
});

test('duas contas comunitárias fictícias autenticam com o vínculo correto', async () => {
  const { scryptSync } = require('node:crypto');
  const contas = ['a', 'b'].map(id => ({ id, login: `comunidade-${id}`, tipo_acesso: 'comunidade', comunidade_acesso_id: id, papel: 'estagiario', admin_override: false, senha_hash: `sal-${id}:${scryptSync(`senha-${id}`, `sal-${id}`, 64).toString('hex')}` }));
  const sessoes = [];
  const db = { from() { let login; const q = { select() { return q; }, ilike(_campo, valor) { login = valor; return q; }, async maybeSingle() { return { data: contas.find(c => c.login === login) ?? null, error: null }; } }; return q; } };
  const m = { exports: {} }, js = ts.transpileModule(fs.readFileSync('src/app/usuarios.server.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', js)(r => {
    if (r === '@tanstack/react-start') return { createServerFn: () => { const f = { validator() { return f; }, handler(h) { return args => h({ data: args.data }); } }; return f; } };
    if (r.endsWith('/client.server')) return { supabaseAdmin: db };
    if (r === './sessao.server') return { abrirSessao: async id => sessoes.push(id) };
    if (r === './email.server') return {};
    return require(r);
  }, m, m.exports);
  for (const id of ['a', 'b']) {
    assert.equal(await m.exports.autenticar({ data: { login: `comunidade-${id}`, senha: 'senha-incorreta' } }), null);
    assert.deepEqual((await m.exports.autenticar({ data: { login: `comunidade-${id}`, senha: `senha-${id}` } })).escopo, { tipo: 'comunidade', comunidadeId: id });
  }
  assert.deepEqual(sessoes, ['a', 'b']);
});
