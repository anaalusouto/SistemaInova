const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
function carregar(file,mocks,cache=new Map()){
  file=path.resolve(file);if(file.endsWith('.css'))return {};if(!path.extname(file))file+=fs.existsSync(file+'.tsx')?'.tsx':'.ts';
  if(cache.has(file))return cache.get(file).exports;const m={exports:{}};cache.set(file,m);
  const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','module','exports',js)(r=>r in mocks?mocks[r]:r.startsWith('.')?carregar(path.resolve(path.dirname(file),r),mocks,cache):require(r),m,m.exports);return m.exports;
}
test('encaminhamentos apresentam vínculo, responsável e prazo juntos',()=>{
  const mocks={'../../store':{useStore:()=>({projects:[],projectsLoading:false})},'../../auth/authStore':{},'../plano/PainelAtividade':{PainelAtividade:()=>null},'../plano/PainelRisco':{PainelRisco:()=>null}};
  const {TabelaEncaminhamentos}=carregar('src/app/components/organizacoes/TabelaEncaminhamentos.tsx',mocks);
  const html=renderToStaticMarkup(React.createElement(TabelaEncaminhamentos,{org:{id:'o1'},foco:null,linhas:[{id:'e1',descricao:'Ação de teste',classificacaoOrigem:'Riscos',dataFim:'2027-03-31',status:'Em andamento',responsavel:'Nome oculto'}],mostrarConcluidos:true,readOnly:true,pessoas:[],textoOrigem:()=>({texto:'Risco vinculado'}),aoConsultar(){},aoContato(){},aoEditar(){},aoExcluir(){}}));
  assert.match(html,/Risco vinculado/);assert.match(html,/Ação de teste/);assert.match(html,/31\/03\/2027/);
  const table=html.match(/<table[\s\S]*?<\/table>/)[0];
  assert.match(table,/>Vínculo</);assert.match(table,/>Prazo</);assert.match(table,/>Responsável</);assert.match(table,/Nome oculto/);
  assert.doesNotMatch(html,/>Colunas </);
});

test('agrupa as linhas por origem preservando cada ação',()=>{
  const mocks={'../../store':{useStore:()=>({projects:[],projectsLoading:false})},'../../auth/authStore':{},'../plano/PainelAtividade':{PainelAtividade:()=>null},'../plano/PainelRisco':{PainelRisco:()=>null}};
  const {TabelaEncaminhamentos}=carregar('src/app/components/organizacoes/TabelaEncaminhamentos.tsx',mocks);
  const linhas=[{id:'1',descricao:'Ação 1',classificacaoOrigem:'Riscos',status:'A iniciar'},{id:'2',descricao:'Ação 2',classificacaoOrigem:'Riscos',status:'A iniciar'},{id:'3',descricao:'Ação 3',classificacaoOrigem:'Outros',status:'A iniciar'}];
  const html=renderToStaticMarkup(React.createElement(TabelaEncaminhamentos,{org:{id:'o1'},foco:null,linhas,mostrarConcluidos:true,readOnly:true,pessoas:[],textoOrigem:()=>null,aoConsultar(){},aoContato(){},aoEditar(){},aoExcluir(){}}));
  assert.match(html, /scope="rowgroup" rowspan="2"[^>]*>Riscos<\/th>/i);
  for (const l of linhas) assert.match(html,new RegExp(l.descricao));
});
