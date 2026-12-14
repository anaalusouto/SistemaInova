import { createServerFn } from '@tanstack/react-start';
import { exigirAcessoRecurso } from './acessoComunidade.server';
type Tipo = 'meta' | 'etapa' | 'atividade';
export interface ApoioInput { id:string; projetoId:number; tipo:Tipo; itemId:string; titulo:string; classificacao:'Condicionante'|'Complementar'; status:string; executor:string; suporte:string; dataIdentificacao:string; prazoOriginal:string; resultadoEsperado:string; documentoId:string|null }
export interface IntervencaoInput { id:string; projetoId:number; apoioId:string; data:string; instituicao:string; descricao:string; resultado:string; documentoId:string|null }
export interface Intervencao { id:string; data:string; instituicao:string; descricao:string; resultado:string; documentoId:string|null; autor:string }
export interface Apoio { id:string; titulo:string; classificacao:string; status:string; executor:string; suporte:string; dataIdentificacao:string; prazoOriginal:string|null; resultadoEsperado:string; documentoId:string|null; intervencoes:Intervencao[] }
export interface ResumoApoio { id:string; tipo:Tipo; itemId:string; titulo:string; classificacao:string; status:string; executor:string; suporte:string }
type IntervencaoRow = { id:string; data:string; instituicao:string; descricao:string; resultado:string; documento_id:string|null; autor_nome:string };
const uuid=(v:unknown)=>typeof v==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const dataValida=(v:unknown)=>typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const projetoValido=(v:number)=>Number.isSafeInteger(v)&&v>0;
const texto=(v:unknown)=>typeof v==='string' && v.length<=20000;
async function db(){return (await import('../integrations/supabase/client.server')).supabaseAdmin;}
async function auth(escrita=false){const m=await import('./sessao.server');return escrita?m.exigirEscrita():m.exigirSessao();}

export const listarResumoApoiosProjeto = createServerFn({method:'GET'}).validator((d:{projetoId:number})=>d).handler(async({data}):Promise<ResumoApoio[]>=>{
  const u=await auth();
  if(!projetoValido(data.projetoId)) throw Error('Projeto inválido.');
  const c=await db(); if(u.escopo?.tipo==='comunidade') await exigirAcessoRecurso(c,u.escopo,'projeto',data.projetoId);
  const resultado:ResumoApoio[]=[]; const pagina=500;
  for(let inicio=0;;inicio+=pagina){
    const {data:rows,error}=await c.from('apoios_institucionais').select('id,item_tipo,item_id,titulo,classificacao,status,executor,suporte').eq('projeto_id',data.projetoId).order('id').range(inicio,inicio+pagina-1);
    if(error) throw Error('Não foi possível carregar os apoios do projeto.');
    resultado.push(...(rows??[]).map(r=>({id:r.id,tipo:r.item_tipo as Tipo,itemId:r.item_id,titulo:r.titulo,classificacao:r.classificacao,status:r.status,executor:r.executor,suporte:r.suporte})));
    if((rows?.length??0)<pagina) break;
  }
  return resultado;
});

export const listarApoios = createServerFn({method:'GET'}).validator((d:{projetoId:number;tipo:Tipo;itemId:string})=>d).handler(async({data}):Promise<Apoio[]>=>{
  const u=await auth();
  if(!projetoValido(data.projetoId)||!uuid(data.itemId)||!['meta','etapa','atividade'].includes(data.tipo))throw Error('Contexto inválido.');
  const c=await db();
  if(u.escopo?.tipo==='comunidade') await exigirAcessoRecurso(c,u.escopo,'projeto',data.projetoId);
  const {data:rows,error}=await c.from('apoios_institucionais').select('*,apoio_intervencoes(*)').eq('projeto_id',data.projetoId).eq('item_tipo',data.tipo).eq('item_id',data.itemId).order('criado_em',{ascending:false});
  if(error)throw Error('Não foi possível carregar os apoios.');
  return (rows??[]).map(r=>({id:r.id,titulo:r.titulo,classificacao:r.classificacao,status:r.status,executor:r.executor,suporte:r.suporte,dataIdentificacao:r.data_identificacao,prazoOriginal:r.prazo_original,resultadoEsperado:r.resultado_esperado,documentoId:r.documento_id,intervencoes:(r.apoio_intervencoes??[]).map((i:IntervencaoRow)=>({id:i.id,data:i.data,instituicao:i.instituicao,descricao:i.descricao,resultado:i.resultado,documentoId:i.documento_id,autor:i.autor_nome})).sort((a:Intervencao,b:Intervencao)=>a.data.localeCompare(b.data)||a.id.localeCompare(b.id))}));
});
export const criarApoio = createServerFn({method:'POST'}).validator((d:ApoioInput)=>d).handler(async({data}):Promise<string>=>{
  const u=await auth(true);
  if(!uuid(data.id)||!projetoValido(data.projetoId)||!uuid(data.itemId)||!['meta','etapa','atividade'].includes(data.tipo)||!['Condicionante','Complementar'].includes(data.classificacao)||!texto(data.titulo)||!data.titulo.trim()||!texto(data.status)||!data.status.trim()||!texto(data.executor)||!texto(data.suporte)||!texto(data.resultadoEsperado)||!dataValida(data.dataIdentificacao)||(data.prazoOriginal!==''&&!dataValida(data.prazoOriginal))||(data.documentoId!==null&&!uuid(data.documentoId)))throw Error('Preencha os dados do apoio corretamente.');
  const c=await db();if(u.escopo?.tipo==='comunidade') await exigirAcessoRecurso(c,u.escopo,'projeto',data.projetoId);const {data:id,error}=await c.rpc('registrar_apoio_institucional',{p_id:data.id,p_projeto:data.projetoId,p_tipo:data.tipo,p_item:data.itemId,p_dados:data,p_usuario:u.id,p_autor:u.displayName});if(error)throw Error(error.message);return id as string;
});
export const criarIntervencao = createServerFn({method:'POST'}).validator((d:IntervencaoInput)=>d).handler(async({data}):Promise<string>=>{
  const u=await auth(true);
  if(!uuid(data.id)||!projetoValido(data.projetoId)||!uuid(data.apoioId)||!dataValida(data.data)||!texto(data.instituicao)||!data.instituicao.trim()||!texto(data.descricao)||!data.descricao.trim()||!texto(data.resultado)||(data.documentoId!==null&&!uuid(data.documentoId)))throw Error('Preencha os dados da intervenção corretamente.');
  const c=await db();if(u.escopo?.tipo==='comunidade') await exigirAcessoRecurso(c,u.escopo,'projeto',data.projetoId);const {data:id,error}=await c.rpc('registrar_intervencao_apoio',{p_id:data.id,p_projeto:data.projetoId,p_apoio:data.apoioId,p_dados:data,p_usuario:u.id,p_autor:u.displayName});if(error)throw Error(error.message);return id as string;
});
