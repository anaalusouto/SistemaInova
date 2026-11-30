const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), ts = require('typescript'), React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

test('histórico de solicitações é visível em consulta e cadastro só aparece para quem pode editar', () => {
  for (const readOnly of [true,false]) {
    const mod={exports:{}}, js=ts.transpileModule(fs.readFileSync('src/app/components/plano/SolicitacoesMudanca.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
    new Function('require','module','exports',js)(r=>{
      if(r==='@tanstack/react-query')return{useQuery:()=>({data:[]}),useQueryClient:()=>({invalidateQueries:async()=>{}})};
      if(r==='../../auth/authStore')return{useAuth:()=>({readOnly})};
      if(r==='../../documentosRegistro.server'||r==='../../solicitacoesMudanca.server'||r==='../../lib/visualizacaoDocumento')return{};
      if(r==='../PopupDetalhe')return{PopupDetalhe:({children})=>React.createElement('section',null,children)};
      return require(r);
    },mod,mod.exports);
    const html=renderToStaticMarkup(React.createElement(mod.exports.SolicitacoesMudanca,{projeto:{id:1,name:'Projeto',goals:[],orcamentoItens:[]},aoFechar(){}}));
    assert.match(html,/Nenhuma solicitação registrada/);
    if(readOnly)assert.doesNotMatch(html,/Nova solicitação/);else assert.match(html,/Nova solicitação/);
  }
});

test('somente administrador visualiza ação de decidir pedido pendente', () => {
  for (const isAdmin of [false,true]) {
    const mod={exports:{}}, js=ts.transpileModule(fs.readFileSync('src/app/components/plano/SolicitacoesMudanca.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
    new Function('require','module','exports',js)(r=>{
      if(r==='@tanstack/react-query')return{useQuery:({queryKey})=>({data:queryKey[0]==='solicitacoes-mudanca'?[{id:'s1',escopo:'meta',criadoEm:'2026-11-30T12:00:00Z',descricao:'Proposta',justificativa:'Motivo',autor:'Pessoa',decisao:null}]:[]}),useQueryClient:()=>({invalidateQueries:async()=>{}})};
      if(r==='../../auth/authStore')return{useAuth:()=>({readOnly:false,isAdmin})};
      if(r==='../../documentosRegistro.server'||r==='../../solicitacoesMudanca.server'||r==='../../lib/visualizacaoDocumento')return{};
      if(r==='../PopupDetalhe')return{PopupDetalhe:({children})=>React.createElement('section',null,children)};
      return require(r);
    },mod,mod.exports);
    const html=renderToStaticMarkup(React.createElement(mod.exports.SolicitacoesMudanca,{projeto:{id:1,name:'Projeto',goals:[],orcamentoItens:[]},aoFechar(){}}));
    assert.match(html,/Aguardando decisão/);
    if(isAdmin)assert.match(html,/Registrar decisão/);else assert.doesNotMatch(html,/Registrar decisão/);
  }
});
