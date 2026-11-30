import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '../../auth/authStore';
import { alterarUsuarioProjeto, listarUsuariosProjeto } from '../../projetoUsuarios.server';

export function UsuariosDoProjeto({ projetoId }: { projetoId: number }) {
  const { readOnly, people: pessoas } = useAuth();
  const cliente = useQueryClient();
  const [selecionado, setSelecionado] = useState('');
  const [salvando, setSalvando] = useState(false);
  const consulta = useQuery({ queryKey: ['usuarios-projeto', projetoId], queryFn: () => listarUsuariosProjeto({ data: { projetoId } }) });
  const ids = consulta.data ?? [];
  const mudar = async (usuarioId: string, vincular: boolean) => {
    if (salvando) return;
    setSalvando(true);
    try {
      await alterarUsuarioProjeto({ data: { projetoId, usuarioId, vincular } });
      await cliente.invalidateQueries({ queryKey: ['usuarios-projeto', projetoId] });
      setSelecionado('');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível atualizar os usuários do projeto.'); }
    finally { setSalvando(false); }
  };
  return <section className="mx-4 mb-5 rounded-xl border bg-card p-4 sm:mx-6" aria-label="Usuários do projeto">
    <h3 className="font-semibold">Usuários do projeto</h3>
    <p className="mt-1 text-xs text-muted-foreground">Os vínculos identificam os membros e não alteram permissões. A equipe informada na proposta permanece registrada.</p>
    {consulta.isLoading ? <p>Carregando usuários…</p> : consulta.error ? <p role="alert">Não foi possível carregar os usuários do projeto.</p> : <>
      {ids.length === 0 ? <p className="mt-3 text-sm">Nenhuma conta vinculada.</p> : <ul className="mt-3 space-y-2">{ids.map(id => {
        const pessoa = pessoas.find(p => p.id === id);
        return <li key={id} className="flex flex-wrap items-center gap-2 text-sm"><span>{pessoa?.displayName ?? 'Conta indisponível'}</span>{pessoa?.tagCesupa && <span className="rounded bg-primary/10 px-1.5 py-0.5 text-xs">CESUPA</span>}{!readOnly && <button type="button" disabled={salvando} className="underline" onClick={() => void mudar(id, false)} aria-label={`Desvincular ${pessoa?.displayName ?? 'conta'}`}>Desvincular</button>}</li>;
      })}</ul>}
      {!readOnly && <div className="mt-3 flex flex-wrap gap-2"><label className="text-sm">Conta <select className="rounded border bg-card p-2" value={selecionado} onChange={e => setSelecionado(e.target.value)}><option value="">Selecione</option>{pessoas.filter(p => p.id && !ids.includes(p.id)).map(p => <option key={p.id} value={p.id}>{p.displayName}{p.tagCesupa ? ' · CESUPA' : ''}</option>)}</select></label><button type="button" className="rounded border px-3 py-2 text-sm" disabled={!selecionado || salvando} onClick={() => void mudar(selecionado, true)}>Vincular usuário</button></div>}
    </>}
  </section>;
}
