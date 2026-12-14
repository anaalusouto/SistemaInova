const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs'),ts=require('typescript');
function ambiente(consulta=false){const chamadas=[];const sessao=async()=>({id:'11111111-1111-4111-8111-111111111111',displayName:'Pessoa'}),escrita=async()=>{if(consulta)throw Error('Sem permissão');return sessao()};const db={async rpc(nome,dados){chamadas.push({nome,dados});return{data:dados.p_id,error:null}}};const m={exports:{}},js=ts.transpileModule(fs.readFileSync('src/app/apoioInstitucional.server.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','module','exports',js)(r=>{if(r==='@tanstack/react-start')return{createServerFn:()=>{const f={validator(){return f},handler(h){return args=>h({data:args.data})}};return f}};if(r==='./acessoComunidade.server')return{exigirAcessoRecurso:async()=>{}};if(r==='./sessao.server')return{exigirSessao:sessao,exigirEscrita:escrita};if(r.endsWith('/client.server'))return{supabaseAdmin:db};return require(r)},m,m.exports);return{api:m.exports,chamadas};}
test('apoios e intervenções exigem escrita e validam seus campos',async()=>{const dados={id:'22222222-2222-4222-8222-222222222222',projetoId:1,tipo:'meta',itemId:'33333333-3333-4333-8333-333333333333',titulo:'Apoio',classificacao:'Condicionante',status:'A iniciar',executor:'',suporte:'',dataIdentificacao:'2026-11-30',prazoOriginal:'',resultadoEsperado:'',documentoId:null};const a=ambiente();await a.api.criarApoio({data:dados});assert.equal(a.chamadas[0].nome,'registrar_apoio_institucional');await assert.rejects(a.api.criarApoio({data:{...dados,titulo:''}}),/Preencha/);const c=ambiente(true);await assert.rejects(c.api.criarApoio({data:dados}),/Sem permissão/);await assert.rejects(c.api.criarIntervencao({data:{}}),/Sem permissão/);assert.equal(c.chamadas.length,0)});

test('resumo consulta somente o projeto, pagina os apoios e propaga falhas',async()=>{
  const registros=Array.from({length:501},(_,i)=>({id:String(i).padStart(4,'0'),item_tipo:'meta',item_id:'meta-1',titulo:`Apoio ${i}`,classificacao:'Complementar',status:'A iniciar',executor:'Equipe',suporte:'Parceiro',projeto_id:7}));
  let filtro, falhar=false, chamadas=0;
  const db={from(tabela){assert.equal(tabela,'apoios_institucionais');return {select(campos){assert.doesNotMatch(campos,/documento/);return this},eq(campo,valor){assert.equal(campo,'projeto_id');filtro=valor;return this},order(){return this},async range(inicio,fim){chamadas++;return falhar?{error:{message:'erro'}}:{data:registros.filter(r=>r.projeto_id===filtro).slice(inicio,fim+1),error:null}}}}};
  const m={exports:{}},js=ts.transpileModule(fs.readFileSync('src/app/apoioInstitucional.server.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','module','exports',js)(r=>{if(r==='@tanstack/react-start')return{createServerFn:()=>{const f={validator(){return f},handler(h){return args=>h({data:args.data})}};return f}};if(r==='./acessoComunidade.server')return{exigirAcessoRecurso:async()=>{}};if(r==='./sessao.server')return{exigirSessao:async()=>({id:'pessoa'})};if(r.endsWith('/client.server'))return{supabaseAdmin:db};return require(r)},m,m.exports);
  const lista=await m.exports.listarResumoApoiosProjeto({data:{projetoId:7}});assert.equal(lista.length,501);assert.equal(chamadas,2);assert.equal(lista[0].itemId,'meta-1');
  assert.deepEqual(await m.exports.listarResumoApoiosProjeto({data:{projetoId:8}}),[]);
  await assert.rejects(m.exports.listarResumoApoiosProjeto({data:{projetoId:0}}),/inválido/);
  falhar=true;await assert.rejects(m.exports.listarResumoApoiosProjeto({data:{projetoId:7}}),/Não foi possível/);
});

test('conta comunitária não consulta nem altera apoio de projeto de outra comunidade', async () => {
  let chamadas = 0;
  const usuario = { id: 'conta', displayName: 'Conta', escopo: { tipo: 'comunidade', comunidadeId: 'a' } };
  const db = { rpc() { chamadas++; throw Error('Não deveria gravar'); }, from() { chamadas++; throw Error('Não deveria consultar apoios'); } };
  const m = { exports: {} }, js = ts.transpileModule(fs.readFileSync('src/app/apoioInstitucional.server.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', js)(r => {
    if (r === '@tanstack/react-start') return { createServerFn: () => { const f = { validator() { return f; }, handler(h) { return args => h({ data: args.data }); } }; return f; } };
    if (r === './sessao.server') return { exigirSessao: async () => usuario, exigirEscrita: async () => usuario };
    if (r === './acessoComunidade.server') return { exigirAcessoRecurso: async () => { throw Error('Sem permissão'); } };
    if (r.endsWith('/client.server')) return { supabaseAdmin: db };
    return require(r);
  }, m, m.exports);
  await assert.rejects(m.exports.listarResumoApoiosProjeto({ data: { projetoId: 2 } }), /Sem permissão/);
  await assert.rejects(m.exports.criarApoio({ data: { id:'22222222-2222-4222-8222-222222222222', projetoId:2, tipo:'meta', itemId:'33333333-3333-4333-8333-333333333333', titulo:'Apoio', classificacao:'Condicionante', status:'A iniciar', executor:'', suporte:'', dataIdentificacao:'2026-11-30', prazoOriginal:'', resultadoEsperado:'', documentoId:null } }), /Sem permissão/);
  assert.equal(chamadas, 0);
});
