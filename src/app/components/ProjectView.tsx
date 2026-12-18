import { useState } from "react";
import { FileText, ClipboardList, DollarSign, Info, ChevronDown, ShieldAlert } from "lucide-react";
import type { Project } from "../data/mockData";
import { useStore, type ProjectExt } from "../store";
import { TituloNavegacao } from "./TituloNavegacao";
import { ResumoProjetoTopo } from "./project-tabs/ResumoProjetoTopo";
import { TabDescricao } from "./project-tabs/TabDescricao";
import { UsuariosDoProjeto } from "./project-tabs/UsuariosDoProjeto";
import { TabPlanoTrabalho, type PedidoVisaoPlano } from "./plano/TabPlanoTrabalho";
import { TabOrcamento } from "./orcamento/TabOrcamento";
import { TabFinanceiro } from "./project-tabs/TabFinanceiro";
import type { AbaProjeto } from "../lib/navegacaoApp";
import { DocumentosRegistro } from "./DocumentosRegistro";
import { NavegacaoModulo } from './NavegacaoModulo';
import { navegarSemPendencias } from './PendenciasModulo';
import { ParecerOrganizacao } from './organizacoes/ParecerOrganizacao';
import { useAuth } from '../auth/authStore';
import "./project-responsive.css";

const tabs = [
  { id: "descricao", label: "Descrição", icon: FileText },
  { id: "plano", label: "Plano de Trabalho", icon: ClipboardList },
  { id: "orcamento", label: "Orçamento", icon: DollarSign },
  { id: "riscos", label: "Riscos", icon: ShieldAlert },
] as const;
interface ProjectViewProps {
  project: Project;
  onBack: () => void;
  rotuloVoltar?: string;
  dentroDaOrganizacao?: boolean;
  organizacaoId?: string;
  abaAtual?: AbaProjeto;
  focoAtual?: string | null;
  aoMudarAba?: (aba: AbaProjeto, foco?: string | null) => void;
}
export function ProjectView({
  project: initial,
  onBack,
  rotuloVoltar = "Organizações",
  dentroDaOrganizacao = false,
  organizacaoId,
  abaAtual,
  aoMudarAba,
}: ProjectViewProps) {
  const { getProject, updateProject } = useStore();
  const { readOnly } = useAuth();
  const project = getProject(initial.id) ?? initial;
  const [abaLocal, setAbaLocal] = useState<AbaProjeto>("plano");
  const [pedidoVisao, setPedidoVisao] = useState<PedidoVisaoPlano | null>(null);
  const [mostrarResumo, setMostrarResumo] = useState(true);
  const [haPendencias, setHaPendencias] = useState(false);
  const [parecerAberto, setParecerAberto] = useState(false);
  const activeTab = abaAtual ?? abaLocal;
  const mudarAba = (aba: AbaProjeto, foco?: string | null) => {
    if (haPendencias && aba !== activeTab) {
      navegarSemPendencias(true, () => {});
      return;
    }
    if (aoMudarAba) aoMudarAba(aba, foco);
    else {
      setAbaLocal(aba);
    }
  };
  return (
    <div className="project-shell min-w-0">
      {!dentroDaOrganizacao && (
        <TituloNavegacao nome={(project as ProjectExt).organizacao?.nome ?? (project as ProjectExt).org ?? project.name} aoVoltar={() => navegarSemPendencias(haPendencias, onBack)} rotulo={rotuloVoltar} />
      )}
      <section className="relative border-b" aria-label="Resumo do projeto">
        <button
          type="button"
          className="project-summary-toggle absolute z-10 flex size-6 items-center justify-center rounded-full border bg-background text-muted-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2"
          aria-label={mostrarResumo ? "Recolher resumo" : "Expandir resumo"}
          title={mostrarResumo ? "Recolher resumo" : "Expandir resumo"}
          aria-expanded={mostrarResumo}
          aria-controls={`project-context-${project.id}`}
          onClick={() => setMostrarResumo((v) => !v)}
        >
          <ChevronDown size={14} aria-hidden className={mostrarResumo ? "rotate-180" : ""} />
        </button>
        <div
          id={`project-context-${project.id}`}
          hidden={!mostrarResumo}
          data-expanded={mostrarResumo}
        >
          <ResumoProjetoTopo
            project={project}
            aoAlterarStatus={readOnly ? undefined : status => updateProject(project.id, { status })}
            aoDescricao={() => mudarAba("descricao")}
            aoPlano={() => {
              if (haPendencias) {
                navegarSemPendencias(true, () => {});
                return;
              }
              mudarAba("plano");
              setPedidoVisao((p) => ({ visao: "gantt", contador: (p?.contador ?? 0) + 1 }));
            }}
            aoOrcamento={() => mudarAba("orcamento")}
            aoParecer={() => setParecerAberto(true)}
            bloqueado={haPendencias}
            aoRiscos={() => {
              if (haPendencias) {
                navegarSemPendencias(true, () => {});
                return;
              }
              mudarAba("riscos");
              setPedidoVisao((p) => ({ visao: "riscos", somenteAbertos: true, contador: (p?.contador ?? 0) + 1 }));
            }}
          />
        </div>
      </section>
      <div className="modulo-grupo">
      <NavegacaoModulo abas={tabs.map(({ icon: Icon, ...tab }) => ({ ...tab, icone: <Icon size={14} aria-hidden /> }))} atual={activeTab} aoMudar={mudarAba} rotulo="Abas do projeto" bloqueado={haPendencias} />
      <div className="project-layout modulo-bloco">
        <div className="project-main min-w-0">
          {activeTab === "descricao" && <><TabDescricao project={project} /><UsuariosDoProjeto projetoId={project.id} /></>}
          {activeTab === "plano" && (
            <TabPlanoTrabalho
              project={project}
              pedidoVisao={pedidoVisao?.visao === "riscos" ? null : pedidoVisao}
              acoesExternas
              aoPendencias={setHaPendencias}
            />
          )}
          {activeTab === "riscos" && <TabPlanoTrabalho project={project} somenteRiscos acoesExternas pedidoVisao={pedidoVisao?.visao === "riscos" ? pedidoVisao : null} aoPendencias={setHaPendencias} />}
          {activeTab === "orcamento" && <TabOrcamentoInterino project={project} />}
        </div>
      </div>
      </div>
      <details open className="project-disclosure border-t">
        <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 sm:px-6 py-3 text-sm font-medium">Documentos do projeto<ChevronDown size={16} aria-hidden /></summary>
        <div className="px-4 sm:px-6 pb-3"><DocumentosRegistro area="projeto" projetoId={project.id} /></div>
      </details>
      {parecerAberto && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onMouseDown={e => { if (e.target === e.currentTarget) setParecerAberto(false); }}><section role="dialog" aria-modal="true" aria-label="Pareceres da organização" className="max-h-[90dvh] w-full max-w-5xl overflow-y-auto rounded-xl bg-card shadow-xl">{(organizacaoId || (project as ProjectExt).organizacao?.id) ? <ParecerOrganizacao organizacaoId={(organizacaoId || (project as ProjectExt).organizacao?.id)!} aoVoltar={() => setParecerAberto(false)} /> : <div className="p-6"><p>Organização não vinculada ao projeto.</p><button type="button" className="mt-3 underline" onClick={() => setParecerAberto(false)}>Fechar</button></div>}</section></div>}
    </div>
  );
}

/**
 * Aba Orçamento.
 *
 * "Execução" é a tela da seção 14: itens vindos da planilha, com proposto e
 * executado, exclusão lógica e histórico.
 *
 * "Contrapartidas e aportes" preserva a visão financeira anterior. Esses dois
 * registros NÃO estão na especificação do Orçamento, e removê-los junto com a
 * reformulação tiraria da equipe algo que ela usa hoje e que ninguém pediu para
 * tirar. Ficam acessíveis e rotulados até haver decisão sobre eles.
 */
function TabOrcamentoInterino({ project }: { project: Project }) {
  const [sub, setSub] = useState<"execucao" | "legado">("execucao");

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-6 pt-4 flex-shrink-0">
        <div
          className="inline-flex rounded-lg border overflow-hidden"
          style={{ borderColor: "var(--border)" }}
        >
          {(
            [
              ["execucao", "Execução"],
              ["legado", "Contrapartidas e aportes"],
            ] as const
          ).map(([valor, rotulo], i) => (
            <button
              key={valor}
              onClick={() => setSub(valor)}
              className="px-3 py-1.5 text-[12px]"
              style={{
                background: sub === valor ? "var(--brand-soft)" : "transparent",
                color: sub === valor ? "var(--brand-text)" : "var(--ink-3)",
                fontWeight: sub === valor ? 600 : 400,
                borderRight: i === 0 ? "1px solid var(--border)" : undefined,
              }}
            >
              {rotulo}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0">
        {sub === "execucao" ? (
          <TabOrcamento project={project} />
        ) : (
          <div className="flex flex-col h-full min-h-0">
            <div className="px-6 pt-3 flex-shrink-0">
              <div
                className="flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5"
                style={{ borderColor: "var(--border)", background: "var(--surface-2)" }}
                role="note"
              >
                <Info size={15} color="var(--ink-4)" style={{ flexShrink: 0, marginTop: 1 }} />
                <div style={{ fontSize: "0.78rem", color: "var(--ink-3)", lineHeight: 1.5 }}>
                  Visão financeira anterior. Contrapartidas e aportes não fazem parte da
                  especificação do Orçamento — continuam aqui até haver decisão sobre eles. A tabela
                  de itens desta tela foi substituída pela aba Execução.
                </div>
              </div>
            </div>
            <div className="flex-1 min-h-0">
              <TabFinanceiro project={project} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
