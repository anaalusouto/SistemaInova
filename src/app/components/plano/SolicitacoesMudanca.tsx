import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ProjectExt } from '../../store';
import { useAuth } from '../../auth/authStore';
import { listarDocumentosRegistro, abrirDocumentoRegistro } from '../../documentosRegistro.server';
import { visualizarDocumento } from '../../lib/visualizacaoDocumento';
import { criarSolicitacaoMudanca, decidirSolicitacaoMudanca, listarSolicitacoesMudanca, type EscopoSolicitacao } from '../../solicitacoesMudanca.server';
import { PopupDetalhe } from '../PopupDetalhe';

export function SolicitacoesMudanca({ projeto, aoFechar }: { projeto: ProjectExt; aoFechar: () => void }) {
  const { readOnly, isAdmin } = useAuth();
  const cliente = useQueryClient();
  const key = ['solicitacoes-mudanca', projeto.id];
  const lista = useQuery({ queryKey:key, queryFn:() => listarSolicitacoesMudanca({data:{projetoId:projeto.id}}) });
  const docs = useQuery({ queryKey:['documentos-registro','projeto',projeto.id], queryFn:() => listarDocumentosRegistro({data:{area:'projeto',projetoId:projeto.id}}) });
  const [formAberto, setFormAberto] = useState(false);
  const [id, setId] = useState(() => crypto.randomUUID());
  const [escopo, setEscopo] = useState<EscopoSolicitacao>('meta');
  const [metaId, setMetaId] = useState('');
  const [rubricaId, setRubricaId] = useState('');
  const [descricao, setDescricao] = useState('');
  const [justificativa, setJustificativa] = useState('');
  const [documentoId, setDocumentoId] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [decidindo, setDecidindo] = useState<string | null>(null);
  const [parecer, setParecer] = useState('');
  const rubricas = (projeto.orcamentoItens ?? []).filter(r => r.vigente !== false && r.situacao === 'Ativo');
  const precisaMeta = escopo !== 'rubrica', precisaRubrica = escopo !== 'meta';
  const novo = () => { setId(crypto.randomUUID()); setEscopo('meta'); setMetaId(''); setRubricaId(''); setDescricao(''); setJustificativa(''); setDocumentoId(''); setErro(''); setFormAberto(true); };
  const salvar = async () => {
    if (salvando) return;
    if ((precisaMeta && !metaId) || (precisaRubrica && !rubricaId) || !descricao.trim() || !justificativa.trim()) { setErro('Selecione os vínculos necessários e preencha descrição e justificativa.'); return; }
    setSalvando(true); setErro('');
    try {
      await criarSolicitacaoMudanca({ data:{id,projetoId:projeto.id,escopo,metaId:precisaMeta ? metaId : null,rubricaId:precisaRubrica ? rubricaId : null,descricao,justificativa,documentoId:documentoId || null} });
      await cliente.invalidateQueries({queryKey:key});
      setFormAberto(false);
    } catch (e) { setErro(e instanceof Error ? e.message : 'Não foi possível registrar a solicitação.'); }
    finally { setSalvando(false); }
  };
  const abrirDocumento = async (docId:string) => { try { visualizarDocumento(await abrirDocumentoRegistro({data:{id:docId}})); } catch (e) { setErro(e instanceof Error ? e.message : 'Não foi possível abrir o documento.'); } };
  const decidir = async (solicitacaoId: string, decisao: 'Aprovada' | 'Recusada') => {
    if (salvando) return;
    if (!parecer.trim()) { setErro('Informe o parecer antes de decidir.'); return; }
    setSalvando(true); setErro('');
    try { await decidirSolicitacaoMudanca({data:{projetoId:projeto.id,id:solicitacaoId,decisao,parecer}}); await cliente.invalidateQueries({queryKey:key}); setDecidindo(null); setParecer(''); }
    catch (e) { setErro(e instanceof Error ? e.message : 'Não foi possível registrar a decisão.'); }
    finally { setSalvando(false); }
  };
  return <PopupDetalhe titulo="Solicitações de mudança" descricao={projeto.name} aoFechar={aoFechar} largo bloqueado={salvando}>
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Os pedidos são registrados para consulta e não modificam o plano ou o orçamento.</p>
      {!readOnly && !formAberto && <button type="button" className="rounded border px-3 py-2 text-sm" onClick={novo}>Nova solicitação</button>}
      <div className="rounded-lg border bg-muted/40 px-3 py-2 text-sm"><span className="font-semibold">Projeto:</span> {projeto.name}</div>
      <div className={formAberto && !readOnly ? 'grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]' : ''}>
      {formAberto && !readOnly && <section aria-label="Nova solicitação" className="space-y-3 rounded border p-4">
        <h3 className="border-b pb-2 font-semibold">Detalhes da solicitação</h3>
        <fieldset><legend className="mb-1 text-sm font-medium">Onde está a mudança?</legend><div className="grid gap-2 sm:grid-cols-3">{([{valor:'meta',rotulo:'Meta'},{valor:'rubrica',rotulo:'Rubrica'},{valor:'ambas',rotulo:'Meta e rubrica'}] as const).map(opcao=><label key={opcao.valor} className={`flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-sm ${escopo===opcao.valor?'border-primary bg-primary/10':''}`}><input type="radio" name="escopo-mudanca" checked={escopo===opcao.valor} onChange={()=>setEscopo(opcao.valor)} />{opcao.rotulo}</label>)}</div></fieldset>
        {precisaMeta && <label className="block text-sm">Meta <select className="block w-full rounded border bg-card p-2" value={metaId} onChange={e => setMetaId(e.target.value)}><option value="">Selecione</option>{projeto.goals.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
        {precisaRubrica && <label className="block text-sm">Rubrica <select className="block w-full rounded border bg-card p-2" value={rubricaId} onChange={e => setRubricaId(e.target.value)}><option value="">Selecione</option>{rubricas.map(r => <option key={r.id} value={r.id}>{r.grupo} · {r.descricao}</option>)}</select>{rubricas.length === 0 && <span role="status">Este projeto não possui rubricas disponíveis.</span>}</label>}
        <label className="block text-sm">Descrição da mudança <textarea className="block w-full rounded border bg-card p-2" value={descricao} onChange={e => setDescricao(e.target.value)} maxLength={20000} /></label>
        <label className="block text-sm">Justificativa <textarea className="block w-full rounded border bg-card p-2" value={justificativa} onChange={e => setJustificativa(e.target.value)} maxLength={20000} /></label>
        <label className="block text-sm">Documento do projeto (opcional) <select className="block w-full rounded border bg-card p-2" value={documentoId} onChange={e => setDocumentoId(e.target.value)}><option value="">Sem documento</option>{(docs.data ?? []).map(d => <option key={d.id} value={d.id}>{d.nomeArquivo}</option>)}</select></label>
        {docs.error && <p role="alert" className="text-sm text-destructive">Não foi possível carregar os documentos do projeto.</p>}
        <p className="text-xs text-muted-foreground">Para anexar um novo arquivo, use Documentos do projeto e depois selecione-o aqui.</p>
        <div className="flex gap-2"><button type="button" disabled={salvando || (precisaRubrica && !rubricas.length)} className="rounded bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50" onClick={() => void salvar()}>{salvando ? 'Registrando…' : 'Registrar solicitação'}</button><button type="button" disabled={salvando} className="rounded border px-3 py-2 text-sm" onClick={() => setFormAberto(false)}>Cancelar</button></div>
      </section>}
      <section aria-label="Histórico de acompanhamento" className="min-w-0 space-y-3 rounded border p-4">
      {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
      <h3 className="border-b pb-2 font-semibold">Histórico de acompanhamento</h3>
      {lista.isLoading ? <p>Carregando solicitações…</p> : lista.error ? <p role="alert">Não foi possível carregar as solicitações.</p> : !lista.data?.length ? <p className="text-sm">Nenhuma solicitação registrada.</p> : <ol className="space-y-3">{lista.data.map(s => <li key={s.id} className="space-y-1 rounded border p-3 text-sm"><p className="font-medium">{s.escopo === 'ambas' ? 'Meta e rubrica' : s.escopo === 'meta' ? 'Meta' : 'Rubrica'} · {new Date(s.criadoEm).toLocaleString('pt-BR')}</p>{s.metaNome && <p>Meta: {s.metaNome}</p>}{s.rubricaNome && <p>Rubrica: {s.rubricaNome}</p>}<p className="whitespace-pre-wrap">Descrição: {s.descricao}</p><p className="whitespace-pre-wrap">Justificativa: {s.justificativa}</p><p>Registrado por: {s.autor}</p>{s.documentoId && <button type="button" className="underline" onClick={() => void abrirDocumento(s.documentoId!)}>Abrir documento associado</button>}
        <p>Situação: {s.decisao ?? 'Aguardando decisão'}</p>{s.decisao && <><p className="whitespace-pre-wrap">Parecer: {s.decisaoParecer}</p><p>Decidido por: {s.decisaoAutor}</p><p>A aprovação não altera automaticamente o plano ou orçamento.</p></>}
        {isAdmin && !s.decisao && (decidindo === s.id ? <div className="space-y-2"><label className="block">Parecer <textarea className="block w-full rounded border bg-card p-2" value={parecer} onChange={e=>setParecer(e.target.value)} maxLength={20000} /></label><div className="flex gap-2"><button type="button" disabled={salvando} onClick={()=>void decidir(s.id,'Aprovada')} className="rounded border p-2">Aprovar</button><button type="button" disabled={salvando} onClick={()=>void decidir(s.id,'Recusada')} className="rounded border p-2">Recusar</button><button type="button" disabled={salvando} onClick={()=>{setDecidindo(null);setParecer('')}} className="rounded border p-2">Cancelar</button></div></div> : <button type="button" className="underline" onClick={()=>{setErro('');setParecer('');setDecidindo(s.id)}}>Registrar decisão</button>)}
      </li>)}</ol>}
      </section>
      </div>
    </div>
  </PopupDetalhe>;
}
