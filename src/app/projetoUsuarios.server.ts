import { createServerFn } from '@tanstack/react-start';
import { exigirAcessoRecurso } from './acessoComunidade.server';

async function admin() { return (await import('../integrations/supabase/client.server')).supabaseAdmin; }
async function sessao() { return (await import('./sessao.server')).exigirSessao(); }
async function escrita() { return (await import('./sessao.server')).exigirEscrita(); }
const projetoValido = (id: number) => Number.isSafeInteger(id) && id > 0;

export const listarUsuariosProjeto = createServerFn({ method: 'GET' })
  .validator((d: { projetoId: number }) => d)
  .handler(async ({ data }) => {
    const usuario = await sessao();
    if (!projetoValido(data.projetoId)) throw new Error('Projeto inválido.');
    const db = await admin();
    if (usuario.escopo?.tipo === 'comunidade') await exigirAcessoRecurso(db, usuario.escopo, 'projeto', data.projetoId);
    const { data: linhas, error } = await db.from('projeto_usuarios').select('usuario_id').eq('projeto_id', data.projetoId);
    if (error) throw new Error(error.message);
    return (linhas ?? []).map(l => l.usuario_id as string);
  });

export const alterarUsuarioProjeto = createServerFn({ method: 'POST' })
  .validator((d: { projetoId: number; usuarioId: string; vincular: boolean }) => d)
  .handler(async ({ data }) => {
    const usuario = await escrita();
    if (usuario.escopo?.tipo === 'comunidade') throw new Error('Apenas a equipe interna pode alterar vínculos de usuários.');
    if (!projetoValido(data.projetoId) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.usuarioId) || typeof data.vincular !== 'boolean') throw new Error('Vínculo inválido.');
    const db = await admin();
    const consulta = db.from('projeto_usuarios');
    const { error } = data.vincular
      ? await consulta.upsert({ projeto_id: data.projetoId, usuario_id: data.usuarioId }, { onConflict: 'projeto_id,usuario_id', ignoreDuplicates: true })
      : await consulta.delete().eq('projeto_id', data.projetoId).eq('usuario_id', data.usuarioId);
    if (error) throw new Error(error.message);
  });
