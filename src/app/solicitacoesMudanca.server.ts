import { createServerFn } from '@tanstack/react-start';
import { exigirAcessoRecurso } from './acessoComunidade.server';

export type EscopoSolicitacao = 'meta' | 'rubrica' | 'ambas';
export interface SolicitacaoInput {
  id: string; projetoId: number; escopo: EscopoSolicitacao; metaId: string | null; rubricaId: string | null;
  descricao: string; justificativa: string; documentoId: string | null;
}
export interface SolicitacaoMudanca {
  id: string; escopo: EscopoSolicitacao; metaNome: string | null; rubricaNome: string | null;
  descricao: string; justificativa: string; documentoId: string | null; autor: string; criadoEm: string;
  decisao: 'Aprovada' | 'Recusada' | null; decisaoParecer: string | null; decisaoAutor: string | null; decisaoEm: string | null;
}
async function admin() { return (await import('../integrations/supabase/client.server')).supabaseAdmin; }
async function sessao(escrita = false) { const m = await import('./sessao.server'); return escrita ? m.exigirEscrita() : m.exigirSessao(); }
const uuid = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const projetoValido = (n: number) => Number.isSafeInteger(n) && n > 0;

export const listarSolicitacoesMudanca = createServerFn({ method: 'GET' })
  .validator((d: { projetoId: number }) => d)
  .handler(async ({ data }): Promise<SolicitacaoMudanca[]> => {
    const usuario = await sessao();
    if (!projetoValido(data.projetoId)) throw new Error('Projeto inválido.');
    const db = await admin();
    if (usuario.escopo?.tipo === 'comunidade') await exigirAcessoRecurso(db, usuario.escopo, 'projeto', data.projetoId);
    const { data: linhas, error } = await db.from('solicitacoes_mudanca').select('id,escopo,meta_nome,rubrica_nome,descricao,justificativa,documento_id,autor_nome,criado_em,decisao,decisao_parecer,decisao_autor,decisao_em').eq('projeto_id', data.projetoId).order('criado_em', { ascending: false });
    if (error) throw new Error('Não foi possível carregar as solicitações.');
    return (linhas ?? []).map(r => ({ id:r.id, escopo:r.escopo as EscopoSolicitacao, metaNome:r.meta_nome, rubricaNome:r.rubrica_nome, descricao:r.descricao, justificativa:r.justificativa, documentoId:r.documento_id, autor:r.autor_nome, criadoEm:r.criado_em, decisao:r.decisao, decisaoParecer:r.decisao_parecer, decisaoAutor:r.decisao_autor, decisaoEm:r.decisao_em }));
  });

export const decidirSolicitacaoMudanca = createServerFn({ method: 'POST' })
  .validator((d: { projetoId: number; id: string; decisao: 'Aprovada' | 'Recusada'; parecer: string }) => d)
  .handler(async ({ data }): Promise<void> => {
    const usuario = await (await import('./sessao.server')).exigirAdmin();
    if (!projetoValido(data.projetoId) || !uuid(data.id) || !['Aprovada','Recusada'].includes(data.decisao) || typeof data.parecer !== 'string' || !data.parecer.trim() || data.parecer.length > 20000) throw new Error('Informe uma decisão e o parecer.');
    const db = await admin();
    const { error } = await db.rpc('decidir_solicitacao_mudanca', {p_projeto:data.projetoId,p_id:data.id,p_decisao:data.decisao,p_parecer:data.parecer,p_usuario:usuario.id,p_autor:usuario.displayName});
    if (error) throw new Error(error.message);
  });

export const criarSolicitacaoMudanca = createServerFn({ method: 'POST' })
  .validator((d: SolicitacaoInput) => d)
  .handler(async ({ data }): Promise<string> => {
    const usuario = await sessao(true);
    if (!projetoValido(data.projetoId) || !uuid(data.id) || !['meta','rubrica','ambas'].includes(data.escopo)
      || (['meta','ambas'].includes(data.escopo) ? !uuid(data.metaId) : data.metaId !== null)
      || (['rubrica','ambas'].includes(data.escopo) ? !uuid(data.rubricaId) : data.rubricaId !== null)
      || (data.documentoId !== null && !uuid(data.documentoId))
      || typeof data.descricao !== 'string' || !data.descricao.trim() || data.descricao.length > 20000
      || typeof data.justificativa !== 'string' || !data.justificativa.trim() || data.justificativa.length > 20000) throw new Error('Preencha o escopo, os vínculos, a descrição e a justificativa.');
    const db = await admin();
    if (usuario.escopo?.tipo === 'comunidade') await exigirAcessoRecurso(db, usuario.escopo, 'projeto', data.projetoId);
    const { data: id, error } = await db.rpc('registrar_solicitacao_mudanca', { p_id:data.id, p_projeto:data.projetoId, p_escopo:data.escopo, p_meta:data.metaId, p_rubrica:data.rubricaId, p_descricao:data.descricao, p_justificativa:data.justificativa, p_documento:data.documentoId, p_usuario:usuario.id, p_autor:usuario.displayName });
    if (error) throw new Error(error.message);
    return id as string;
  });
