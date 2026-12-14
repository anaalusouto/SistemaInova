const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), ts = require('typescript');
function ambiente({ consulta=false, anonimo=false, admin=false }={}) {
  const chamadas=[];
  const sessao=async()=>{if(anonimo)throw Error('Sem sessão');return{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',displayName:'Pessoa'}};
  const escrita=async()=>{const s=await sessao();if(consulta)throw Error('Sem permissão');return s};
  const exigirAdmin=async()=>{const s=await sessao();if(!admin)throw Error('Somente administrador');return s};
  const db={async rpc(nome,dados){chamadas.push({nome,dados});return{data:dados.p_id,error:null}},from(){throw Error('Leitura não esperada')}};
  const mod={exports:{}}, js=ts.transpileModule(fs.readFileSync('src/app/solicitacoesMudanca.server.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','module','exports',js)(r=>{
    if(r==='@tanstack/react-start')return{createServerFn:()=>{const f={validator(){return f},handler(h){return args=>h({data:args.data})}};return f}};
    if(r==='./sessao.server')return{exigirSessao:sessao,exigirEscrita:escrita,exigirAdmin};
    if(r==='./acessoComunidade.server')return{exigirAcessoRecurso:async()=>{}};
    if(r.endsWith('/client.server'))return{supabaseAdmin:db};
    return require(r);
  },mod,mod.exports);
  return{api:mod.exports,chamadas};
}
test('servidor valida o pedido e nega escrita a perfis de consulta',async()=>{
  const id='11111111-1111-4111-8111-111111111111', meta='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const dados={id,projetoId:1,escopo:'meta',metaId:meta,rubricaId:null,descricao:'Proposta',justificativa:'Motivo',documentoId:null};
  const a=ambiente();assert.equal(await a.api.criarSolicitacaoMudanca({data:dados}),id);assert.equal(a.chamadas[0].nome,'registrar_solicitacao_mudanca');
  await assert.rejects(a.api.criarSolicitacaoMudanca({data:{...dados,escopo:'ambas'}}),/Preencha/);assert.equal(a.chamadas.length,1);
  const b=ambiente({consulta:true});await assert.rejects(b.api.criarSolicitacaoMudanca({data:dados}),/Sem permissão/);assert.equal(b.chamadas.length,0);
  const c=ambiente({anonimo:true});await assert.rejects(c.api.listarSolicitacoesMudanca({data:{projetoId:1}}),/Sem sessão/);
});
test('decisão exige administrador e parecer, com autor obtido da sessão',async()=>{
  const dados={projetoId:1,id:'11111111-1111-4111-8111-111111111111',decisao:'Aprovada',parecer:'Parecer fundamentado'};
  const comum=ambiente();await assert.rejects(comum.api.decidirSolicitacaoMudanca({data:dados}),/Somente administrador/);assert.equal(comum.chamadas.length,0);
  const adm=ambiente({admin:true});await adm.api.decidirSolicitacaoMudanca({data:dados});assert.equal(adm.chamadas[0].dados.p_autor,'Pessoa');
  await assert.rejects(adm.api.decidirSolicitacaoMudanca({data:{...dados,parecer:''}}),/parecer/);assert.equal(adm.chamadas.length,1);
});
