// Chamadas apenas por operações de projeto que já verificaram a sessão e o
// acesso ao recurso. Não expor estas notificações como funções RPC.
import { notificarNovaSolicitacao, notificarSolicitacaoDecidida } from './email.server';

async function banco() {
  return (await import('../integrations/supabase/client.server')).supabaseAdmin;
}

export async function avisarNovaSolicitacao({ data }: { data: { autorNome: string; projetoNome: string; resumo: string } }): Promise<void> {
  const db = await banco();
  const { data: admins, error } = await db.from('usuarios').select('email').eq('papel', 'admin').eq('notif_email', true).not('email', 'is', null);
  if (error) throw new Error(error.message);
  const emails = (admins ?? []).map(a => a.email).filter((e): e is string => !!e);
  if (emails.length) await notificarNovaSolicitacao(emails, data.autorNome, data.projetoNome, data.resumo);
}

export async function avisarSolicitacaoDecidida({ data }: { data: { autorNome: string; aprovado: boolean; projetoNome: string; resumo: string; revisadoPor: string } }): Promise<void> {
  const db = await banco();
  const { data: user, error } = await db.from('usuarios').select('email, notif_email').ilike('nome_exibicao', data.autorNome).maybeSingle();
  if (error) throw new Error(error.message);
  if (user?.email && user.notif_email) await notificarSolicitacaoDecidida(user.email, data.aprovado, data.projetoNome, data.resumo, data.revisadoPor);
}
