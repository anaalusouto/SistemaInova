const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), ts = require('typescript');
function ambiente({ leitura = false, semSessao = false } = {}) {
  const eventos = [];
  const sessao = async () => { if (semSessao) throw Error('Sem sessão'); return {}; };
  const escrita = async () => { await sessao(); if (leitura) throw Error('Sem permissão'); return {}; };
  const db = { from(tabela) { const b = { select() { return b; }, eq() { return b; }, upsert(dados) { eventos.push({ tabela, dados }); return Promise.resolve({ error:null }); }, delete() { eventos.push({ tabela, remover:true }); return b; }, then(resolve) { return Promise.resolve({ data: [], error:null }).then(resolve); } }; return b; } };
  const m = { exports:{} }, js = ts.transpileModule(fs.readFileSync('src/app/projetoUsuarios.server.ts','utf8'), { compilerOptions:{ module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require','module','exports',js)(r => {
    if (r === '@tanstack/react-start') return { createServerFn: () => { const f = { validator() { return f; }, handler(h) { return args => h({data:args.data}); } }; return f; } };
    if (r === './sessao.server') return { exigirSessao:sessao, exigirEscrita:escrita };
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
