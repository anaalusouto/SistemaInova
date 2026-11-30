import { useState } from 'react';
import { useFichaOrganizacao } from '../organizacoes/useOrganizacoes';
import { AbaRegistrosContato } from '../organizacoes/AbaRegistrosContato';
import { AbaEncaminhamentos } from '../organizacoes/AbaEncaminhamentos';
import { Painel } from './PainelBase';
import { ApoioInstitucional } from './ApoioInstitucional';

export type ContextoAcompanhamento = { projetoId: number; tipo: 'meta' | 'etapa' | 'atividade'; itemId: string; titulo: string };

export function AcompanhamentoItem({ organizacaoId, contexto, apoioInicial, novoApoio, aoFechar }: { organizacaoId: string; contexto: ContextoAcompanhamento; apoioInicial?: string; novoApoio?: boolean; aoFechar: () => void }) {
  const { data: org, isLoading, error } = useFichaOrganizacao(organizacaoId);
  const [foco, setFoco] = useState<string | null>(null);
  const registros = org?.registros.filter(r => r.acompanhamentoProjetoId === contexto.projetoId && r.acompanhamentoTipo === contexto.tipo && r.acompanhamentoItemId === contexto.itemId) ?? [];
  const ids = new Set(registros.map(r => r.id));
  const acoes = org?.encaminhamentos.filter(e => e.origem?.tipo === 'contato' && ids.has(e.origem.registroId)) ?? [];
  return <Painel titulo="Acompanhamento" caminho={`${contexto.tipo} · ${contexto.titulo}`} aoFechar={aoFechar} largo>
    {isLoading ? <p>Carregando acompanhamento…</p> : error || !org ? <p role="alert">Não foi possível carregar o acompanhamento.</p> : <>
      <h3 className="mt-4 font-semibold">Encaminhamentos</h3>
      <AbaEncaminhamentos org={{ ...org, registros, encaminhamentos: acoes, pendentes: acoes.filter(a => a.status !== 'Concluído').length }} foco={foco} aoVerRegistro={setFoco} somenteVinculados />
      <h3 className="mt-4 font-semibold">Contatos</h3>
      <AbaRegistrosContato org={{ ...org, registros }} foco={foco} aoVerEncaminhamentos={setFoco} contexto={contexto} />
      <ApoioInstitucional contexto={contexto} apoioInicial={apoioInicial} iniciarNovo={novoApoio} />
    </>}
  </Painel>;
}
