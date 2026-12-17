/**
 * Escritas do Plano de Trabalho (RF-022 a RF-025).
 *
 * As validações de data (RN-014, RN-015, RN-016) vivem AQUI, e não só no
 * formulário. A regra do CA-02 vale para qualquer escrita: o que o navegador
 * checa é conveniência para quem digita; o que impede dado inconsistente de
 * entrar no banco é a checagem do servidor. Formulário e servidor chamam as
 * mesmas funções de src/app/lib/planoTrabalho.ts, então a mensagem que a
 * pessoa lê é exatamente a que o servidor aplicou.
 *
 * Fica em src/app/ com sufixo .server.ts pelo mesmo motivo dos outros módulos
 * — ver o cabeçalho de projetos.server.ts.
 */
import { createServerFn } from '@tanstack/react-start';
import { exigirAcessoRecurso, type RecursoComOrganizacao } from './acessoComunidade.server';
import type { UsuarioSessao } from './sessao.server';
import {
  validarDatasDaAtividade, validarPeriodoDaEtapa, validarJustificativaAtraso, validarMeta, motivoParaNaoRemoverEtapa, progressoParaStatus,
  type MetaInput, type Periodo,
} from './lib/planoTrabalho';
import type { ActivityStatus, BudgetLink } from './data/mockData';
import { errosPeriodoConclusao, validarConclusaoInput, type ConclusaoPlanoInput } from './lib/conclusaoPlano';

async function getAdmin() {
  const { supabaseAdmin } = await import('../integrations/supabase/client.server');
  return supabaseAdmin;
}

// Import sob demanda: store.tsx roda no client e importa este módulo; um
// import estático de sessao.server.ts arrastaria os helpers de cookie do
// TanStack para o bundle do navegador.
async function exigirEscrita() {
  const m = await import('./sessao.server');
  return m.exigirEscrita();
}
async function protegerRecurso(db: unknown, usuario: UsuarioSessao, tipo: RecursoComOrganizacao, id: string | number) {
  if (usuario.escopo?.tipo === 'comunidade') await exigirAcessoRecurso(db, usuario.escopo, tipo, id);
}

/** Erro de validação de regra de negócio — a UI mostra a lista ao usuário. */
export class DadosInvalidos extends Error {
  erros: string[];
  constructor(erros: string[]) {
    super(erros.join(' '));
    this.name = 'DadosInvalidos';
    this.erros = erros;
  }
}

/** O check dos pais é derivado das atividades, sem status paralelo em meta/etapa. */
export const alterarConclusaoPlano = createServerFn({ method: 'POST' })
  .validator((d: ConclusaoPlanoInput) => d)
  .handler(async ({ data }): Promise<void> => {
    const usuario = await exigirEscrita();
    validarConclusaoInput(data);
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, usuario, data.tipo, data.id);
    for (const periodo of data.periodos ?? []) await protegerRecurso(supabaseAdmin, usuario, 'atividade', periodo.id);
    const { error } = await supabaseAdmin.rpc('concluir_plano_com_periodos', {
      p_tipo: data.tipo, p_id: data.id, p_concluido: data.concluido, p_periodos: data.periodos ?? [],
    });
    if (error) throw new Error(['PGRST202','42883'].includes(error.code) ? 'A conclusão com período precisa da migração de conclusão e movimentação de etapas no banco.' : error.message);
  });

const vazioParaNulo = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

/**
 * Próxima posição numa lista de irmãos. Ordem é campo próprio e independente
 * do número exibido (RN-003), então acrescentar ao fim nunca renumera nada.
 */
async function proximaOrdem(
  supabaseAdmin: Awaited<ReturnType<typeof getAdmin>>,
  tabela: 'atividades' | 'tarefas',
  colunaPai: 'etapa_id' | 'atividade_id',
  paiId: string,
): Promise<number> {
  const { data, error } = await supabaseAdmin.from(tabela).select('ordem').eq(colunaPai, paiId);
  if (error) throw new Error(error.message);
  const ordens = (data ?? []).map(r => Number(r.ordem) || 0);
  return ordens.length ? Math.max(...ordens) + 1 : 1;
}

/** Carrega a etapa com o que as validações precisam. */
async function carregarEtapa(supabaseAdmin: Awaited<ReturnType<typeof getAdmin>>, etapaId: string) {
  const { data, error } = await supabaseAdmin
    .from('etapas')
    .select('id, nome, inicio_previsto, fim_previsto, inicio_realizado, fim_realizado')
    .eq('id', etapaId)
    .single();
  if (error || !data) throw new Error('Etapa não encontrada.');
  return {
    plannedStart: data.inicio_previsto ?? null,
    plannedEnd: data.fim_previsto ?? null,
    actualStart: data.inicio_realizado ?? null,
    actualEnd: data.fim_realizado ?? null,
  };
}

// ---------------------------------------------------------------------------
// Etapa — período (RF-022, RN-014, CA-08)
// ---------------------------------------------------------------------------

export interface PeriodoEtapaInput {
  etapaId: string;
  /** Edição em células: opcionais para preservar os chamadores de período. */
  nome?: string;
  resultadoEsperado?: string;
  inicioPrevisto: string | null;
  fimPrevisto: string | null;
  inicioRealizado: string | null;
  fimRealizado: string | null;
}

export const salvarPeriodoDaEtapa = createServerFn({ method: 'POST' })
  .validator((d: PeriodoEtapaInput) => d)
  .handler(async ({ data }): Promise<void> => {
    const usuario = await exigirEscrita();
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, usuario, 'etapa', data.etapaId);

    if (data.nome !== undefined && (typeof data.nome !== 'string' || !data.nome.trim())) {
      throw new DadosInvalidos(['Informe o nome da etapa.']);
    }
    if (data.resultadoEsperado !== undefined && typeof data.resultadoEsperado !== 'string') {
      throw new DadosInvalidos(['O resultado esperado deve ser um texto.']);
    }
    if (data.nome !== undefined || data.resultadoEsperado !== undefined) await carregarEtapa(supabaseAdmin, data.etapaId);

    const { data: atividades, error: erroAtiv } = await supabaseAdmin
      .from('atividades')
      .select('nome, inicio_previsto, fim_previsto')
      .eq('etapa_id', data.etapaId)
      .is('excluido_em', null);
    if (erroAtiv) throw new Error(erroAtiv.message);

    // CA-08: encurtar a etapa abaixo do fim de uma atividade existente é
    // recusado, e a data anterior permanece salva.
    const previsto: Periodo = { inicio: data.inicioPrevisto, fim: data.fimPrevisto };
    const validacao = validarPeriodoDaEtapa(
      previsto,
      (atividades ?? []).map(a => ({
        name: a.nome, plannedStart: a.inicio_previsto ?? null, plannedEnd: a.fim_previsto ?? null,
      })),
    );
    if (!validacao.ok) throw new DadosInvalidos(validacao.erros);

    if (data.inicioRealizado && data.fimRealizado && data.inicioRealizado > data.fimRealizado) {
      throw new DadosInvalidos(['O início realizado não pode ser posterior ao fim realizado.']);
    }

    const { error } = await supabaseAdmin
      .from('etapas')
      .update({
        ...(data.nome !== undefined ? { nome: data.nome.trim() } : {}),
        ...(data.resultadoEsperado !== undefined ? { resultado_esperado: vazioParaNulo(data.resultadoEsperado) } : {}),
        inicio_previsto: data.inicioPrevisto,
        fim_previsto: data.fimPrevisto,
        inicio_realizado: data.inicioRealizado,
        fim_realizado: data.fimRealizado,
      })
      .eq('id', data.etapaId);
    if (error) throw new Error(error.message);
  });

// ---------------------------------------------------------------------------
// Meta e suas etapas (RF04.1)
//
// Edição direta para quem tem escrita, sem fila de aprovação (decisão da
// equipe, 29/09/2026). Cada alteração vai para log_alteracoes_meta, o mesmo
// histórico que o fluxo de aprovação já alimenta.
// ---------------------------------------------------------------------------

type Sessao = Awaited<ReturnType<typeof exigirEscrita>>;

interface Registro {
  projetoId: number;
  entidade: 'meta' | 'etapa';
  acao: 'criar' | 'editar' | 'excluir';
  alvoId: string | null;
  paiId: string | null;
  caminho: string;
  campo?: string;
  de?: string | null;
  para?: string | null;
  payload?: Record<string, unknown>;
}

async function registrar(supabaseAdmin: Awaited<ReturnType<typeof getAdmin>>, sessao: Sessao, r: Registro) {
  const { error } = await supabaseAdmin.from('log_alteracoes_meta').insert({
    projeto_id: r.projetoId, entidade: r.entidade, acao: r.acao, target_id: r.alvoId, parent_id: r.paiId,
    target_path: r.caminho, campo: r.campo ?? null, de_valor: r.de ?? null, para_valor: r.para ?? null,
    payload: r.payload ?? null, autor: sessao.displayName, autor_papel: sessao.role, aprovado_por: sessao.displayName,
  });
  if (error) throw new Error(error.message);
}

async function carregarMeta(supabaseAdmin: Awaited<ReturnType<typeof getAdmin>>, metaId: string) {
  const { data, error } = await supabaseAdmin
    .from('metas')
    .select('id, projeto_id, nome, responsavel, inicio_previsto, fim_previsto')
    .eq('id', metaId)
    .single();
  if (error || !data) throw new Error('Meta não encontrada.');
  return data;
}

export const criarMetaDoProjeto = createServerFn({ method: 'POST' })
  .validator((d: { projetoId: number; nome: string }) => d)
  .handler(async ({ data }): Promise<string> => {
    const sessao = await exigirEscrita();
    if (!Number.isSafeInteger(data.projetoId) || data.projetoId <= 0 || typeof data.nome !== 'string' || !data.nome.trim() || data.nome.length > 500) throw new DadosInvalidos(['Informe um título de até 500 caracteres.']);
    const db = await getAdmin();
    await protegerRecurso(db, sessao, 'projeto', data.projetoId);
    const { data: id, error } = await db.rpc('criar_meta_plano', { p_projeto: data.projetoId, p_nome: data.nome.trim(), p_autor: sessao.displayName, p_papel: sessao.role });
    if (error) throw new Error(error.message);
    return id as string;
  });

export interface SalvarMetaInput extends MetaInput {
  metaId: string;
}

export const salvarMeta = createServerFn({ method: 'POST' })
  .validator((d: SalvarMetaInput) => d)
  .handler(async ({ data }): Promise<void> => {
    const sessao = await exigirEscrita();
    const validacao = validarMeta(data);
    if (!validacao.ok) throw new DadosInvalidos(validacao.erros);
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, sessao, 'meta', data.metaId);
    const antes = await carregarMeta(supabaseAdmin, data.metaId);

    const depois = {
      nome: data.nome.trim(),
      responsavel: vazioParaNulo(data.responsavel),
      inicio_previsto: data.inicioPrevisto || null,
      fim_previsto: data.fimPrevisto || null,
    };
    const { error } = await supabaseAdmin.from('metas').update(depois).eq('id', data.metaId);
    if (error) throw new Error(error.message);

    // Uma linha de histórico por campo alterado, como no fluxo de aprovação.
    const rotulos: Record<keyof typeof depois, string> = {
      nome: 'nome', responsavel: 'responsável', inicio_previsto: 'início previsto', fim_previsto: 'fim previsto',
    };
    for (const k of Object.keys(depois) as (keyof typeof depois)[]) {
      if ((antes[k] ?? null) === depois[k]) continue;
      await registrar(supabaseAdmin, sessao, {
        projetoId: antes.projeto_id, entidade: 'meta', acao: 'editar', alvoId: antes.id, paiId: null,
        caminho: `Meta ${depois.nome}`, campo: rotulos[k], de: antes[k] ?? null, para: depois[k],
      });
    }
  });

/** Exclui apenas metas sem vínculos, preservando etapas e registros associados. */
export const excluirMeta = createServerFn({ method: 'POST' })
  .validator((d: { metaId: string }) => d)
  .handler(async ({ data }): Promise<void> => {
    const sessao = await exigirEscrita();
    const db = await getAdmin();
    await protegerRecurso(db, sessao, 'meta', data.metaId);
    const { error } = await db.rpc('excluir_meta_segura', { p_meta: data.metaId, p_autor: sessao.displayName, p_papel: sessao.role });
    if (error) throw new Error(error.message);
  });

export const criarEtapaDaMeta = createServerFn({ method: 'POST' })
  .validator((d: { metaId: string; nome: string }) => d)
  .handler(async ({ data }): Promise<void> => {
    const sessao = await exigirEscrita();
    const nome = data.nome.trim();
    if (!nome) throw new DadosInvalidos(['Informe o nome da etapa.']);
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, sessao, 'meta', data.metaId);
    const meta = await carregarMeta(supabaseAdmin, data.metaId);

    const { data: irmas, error: erroOrdem } = await supabaseAdmin.from('etapas').select('ordem').eq('meta_id', meta.id);
    if (erroOrdem) throw new Error(erroOrdem.message);
    const ordens = (irmas ?? []).map(r => Number(r.ordem) || 0);
    const { data: nova, error } = await supabaseAdmin
      .from('etapas')
      .insert({ meta_id: meta.id, nome, ordem: ordens.length ? Math.max(...ordens) + 1 : 1 })
      .select('id')
      .single();
    if (error) throw new Error(error.message);

    await registrar(supabaseAdmin, sessao, {
      projetoId: meta.projeto_id, entidade: 'etapa', acao: 'criar', alvoId: nova.id, paiId: meta.id,
      caminho: `Meta ${meta.nome} › ${nome}`, para: nome,
    });
  });

export const renomearEtapa = createServerFn({ method: 'POST' })
  .validator((d: { etapaId: string; nome: string }) => d)
  .handler(async ({ data }): Promise<void> => {
    const sessao = await exigirEscrita();
    const nome = data.nome.trim();
    if (!nome) throw new DadosInvalidos(['Informe o nome da etapa.']);
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, sessao, 'etapa', data.etapaId);
    const { data: etapa, error: e1 } = await supabaseAdmin
      .from('etapas').select('id, nome, meta_id').eq('id', data.etapaId).single();
    if (e1 || !etapa) throw new Error('Etapa não encontrada.');
    if (etapa.nome === nome) return;
    const meta = await carregarMeta(supabaseAdmin, etapa.meta_id);

    const { error } = await supabaseAdmin.from('etapas').update({ nome }).eq('id', etapa.id);
    if (error) throw new Error(error.message);
    await registrar(supabaseAdmin, sessao, {
      projetoId: meta.projeto_id, entidade: 'etapa', acao: 'editar', alvoId: etapa.id, paiId: meta.id,
      caminho: `Meta ${meta.nome} › ${nome}`, campo: 'nome', de: etapa.nome, para: nome,
    });
  });

/**
 * Remove uma etapa. Só etapa sem atividade ativa e sem risco: apagar uma etapa
 * com conteúdo levaria junto atividades e anexos (ON DELETE CASCADE), e o
 * banco já recusa etapa com risco (ON DELETE RESTRICT). A mensagem diz o que
 * mover ou excluir antes.
 */
export const excluirEtapa = createServerFn({ method: 'POST' })
  .validator((d: { etapaId: string }) => d)
  .handler(async ({ data }): Promise<void> => {
    const sessao = await exigirEscrita();
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, sessao, 'etapa', data.etapaId);
    const { data: etapa, error: e1 } = await supabaseAdmin
      .from('etapas').select('id, nome, meta_id').eq('id', data.etapaId).single();
    if (e1 || !etapa) throw new Error('Etapa não encontrada.');

    const [ativs, riscos] = await Promise.all([
      supabaseAdmin.from('atividades').select('id', { count: 'exact', head: true }).eq('etapa_id', etapa.id).is('excluido_em', null),
      supabaseAdmin.from('plano_riscos').select('id', { count: 'exact', head: true }).eq('etapa_id', etapa.id),
    ]);
    if (ativs.error) throw new Error(ativs.error.message);
    if (riscos.error) throw new Error(riscos.error.message);
    const motivo = motivoParaNaoRemoverEtapa(etapa.nome, ativs.count ?? 0, riscos.count ?? 0);
    if (motivo) throw new DadosInvalidos([motivo]);

    const meta = await carregarMeta(supabaseAdmin, etapa.meta_id);
    const { error } = await supabaseAdmin.from('etapas').delete().eq('id', etapa.id);
    if (error) throw new Error(error.message);
    await registrar(supabaseAdmin, sessao, {
      projetoId: meta.projeto_id, entidade: 'etapa', acao: 'excluir', alvoId: etapa.id, paiId: meta.id,
      caminho: `Meta ${meta.nome} › ${etapa.nome}`, de: etapa.nome,
    });
  });

// ---------------------------------------------------------------------------
// Atividade (RF-023, RF-024, RN-015, RN-016)
// ---------------------------------------------------------------------------

export interface AtividadeInput {
  etapaId: string;
  nome: string;
  responsavel: string;
  status: ActivityStatus;
  progresso: number;
  inicioPrevisto: string | null;
  fimPrevisto: string | null;
  inicioRealizado: string | null;
  fimRealizado: string | null;
  justificativaAtraso: string;
  vinculoOrcamentario: BudgetLink;
  observacoes: string;
  proximoPasso: string;
  proximoPassoResponsavel: string;
  proximoPassoPrazo: string | null;
  /** Preenchido quando a atividade é ação de resposta a um risco (RN-020). */
  riscoOrigemId?: string | null;
}

/** Validações comuns a criar e editar. */
async function validarAtividade(
  supabaseAdmin: Awaited<ReturnType<typeof getAdmin>>,
  data: AtividadeInput,
): Promise<void> {
  const erros: string[] = [];
  if (!data.nome.trim()) erros.push('Informe o título da atividade.');
  if (data.status === 'Concluído') erros.push(...errosPeriodoConclusao(data.inicioRealizado, data.fimRealizado));
  if (!data.inicioPrevisto || !data.fimPrevisto) {
    erros.push('Informe o início e o fim previstos da atividade.');
  }
  if (erros.length) throw new DadosInvalidos(erros);

  const etapa = await carregarEtapa(supabaseAdmin, data.etapaId);
  const validacao = validarDatasDaAtividade(
    {
      plannedStart: data.inicioPrevisto, plannedEnd: data.fimPrevisto,
      actualStart: data.inicioRealizado, actualEnd: data.fimRealizado,
    },
    etapa,
  );
  if (!validacao.ok) throw new DadosInvalidos(validacao.erros);

  const justificativa = validarJustificativaAtraso({
    plannedStart: data.inicioPrevisto, plannedEnd: data.fimPrevisto,
    actualStart: data.inicioRealizado, actualEnd: data.fimRealizado,
  }, data.justificativaAtraso);
  if (!justificativa.ok) throw new DadosInvalidos(justificativa.erros);
}

function linhaAtividade(data: AtividadeInput) {
  return {
    etapa_id: data.etapaId,
    nome: data.nome.trim(),
    responsavel: vazioParaNulo(data.responsavel),
    status: data.status,
    // RN-009: o progresso é normalizado contra o status, nunca aceito cru.
    progresso: progressoParaStatus(data.status, data.progresso),
    inicio_previsto: data.inicioPrevisto,
    fim_previsto: data.fimPrevisto,
    inicio_realizado: data.inicioRealizado,
    fim_realizado: data.fimRealizado,
    justificativa_atraso: vazioParaNulo(data.justificativaAtraso),
    vinculo_orcamentario: data.vinculoOrcamentario,
    observacoes: vazioParaNulo(data.observacoes),
    proximo_passo: vazioParaNulo(data.proximoPasso),
    proximo_passo_responsavel: vazioParaNulo(data.proximoPassoResponsavel),
    proximo_passo_prazo: data.proximoPassoPrazo,
    risco_origem_id: data.riscoOrigemId ?? null,
  };
}

export const criarAtividade = createServerFn({ method: 'POST' })
  .validator((d: AtividadeInput) => d)
  .handler(async ({ data }): Promise<string> => {
    const sessao = await exigirEscrita();
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, sessao, 'etapa', data.etapaId);
    await validarAtividade(supabaseAdmin, data);

    const ordem = await proximaOrdem(supabaseAdmin, 'atividades', 'etapa_id', data.etapaId);
    const { data: criada, error } = await supabaseAdmin
      .from('atividades')
      .insert({ ...linhaAtividade(data), ordem, criado_por: sessao.displayName, criado_por_login: sessao.login,
        ...(data.proximoPasso.trim() ? { proximo_passo_criado_por: sessao.displayName, proximo_passo_criado_por_login: sessao.login } : {}) })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    return criada.id as string;
  });

export const atualizarAtividade = createServerFn({ method: 'POST' })
  .validator((d: { atividadeId: string; dados: AtividadeInput }) => d)
  .handler(async ({ data: { atividadeId, dados } }): Promise<void> => {
    const sessao = await exigirEscrita();
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, sessao, 'atividade', atividadeId);
    await protegerRecurso(supabaseAdmin, sessao, 'etapa', dados.etapaId);
    await validarAtividade(supabaseAdmin, dados);

    let autoriaAcao = {};
    if (dados.proximoPasso.trim()) {
      const { data: anterior, error } = await supabaseAdmin.from('atividades').select('proximo_passo').eq('id', atividadeId).single();
      if (error || !anterior) throw new Error('Não foi possível conferir a ação anterior.');
      if (!anterior.proximo_passo?.trim()) autoriaAcao = { proximo_passo_criado_por: sessao.displayName, proximo_passo_criado_por_login: sessao.login };
    }

    const { error } = await supabaseAdmin
      .from('atividades')
      .update({ ...linhaAtividade(dados), ...autoriaAcao })
      .eq('id', atividadeId);
    if (error) throw new Error(error.message);
  });

/**
 * Exclusão de atividade (RN-005).
 *
 * Marca `excluido_em` em vez de apagar a linha: o histórico e os anexos
 * continuam recuperáveis conforme a política de retenção, e nenhum vínculo é
 * rompido. A confirmação acontece na interface, antes de chegar aqui.
 */
export const excluirAtividade = createServerFn({ method: 'POST' })
  .validator((d: { atividadeId: string }) => d)
  .handler(async ({ data: { atividadeId } }): Promise<void> => {
    const usuario = await exigirEscrita();
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, usuario, 'atividade', atividadeId);
    const { error } = await supabaseAdmin
      .from('atividades')
      .update({ excluido_em: new Date().toISOString() })
      .eq('id', atividadeId);
    if (error) throw new Error(error.message);
  });

// ---------------------------------------------------------------------------
// Tarefas (RF-025)
// ---------------------------------------------------------------------------

export const criarTarefa = createServerFn({ method: 'POST' })
  .validator((d: { atividadeId: string; titulo: string }) => d)
  .handler(async ({ data: { atividadeId, titulo } }): Promise<void> => {
    const sessao = await exigirEscrita();
    if (!titulo.trim()) throw new DadosInvalidos(['Informe o título da tarefa.']);
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, sessao, 'atividade', atividadeId);
    const ordem = await proximaOrdem(supabaseAdmin, 'tarefas', 'atividade_id', atividadeId);
    const { error } = await supabaseAdmin
      .from('tarefas')
      .insert({ atividade_id: atividadeId, titulo: titulo.trim(), ordem, criado_por: sessao.displayName, criado_por_login: sessao.login });
    if (error) throw new Error(error.message);
  });

export const renomearTarefa = createServerFn({ method: 'POST' })
  .validator((d: { tarefaId: string; titulo: string }) => d)
  .handler(async ({ data: { tarefaId, titulo } }): Promise<void> => {
    const usuario = await exigirEscrita();
    if (!titulo.trim()) throw new DadosInvalidos(['Informe o título da tarefa.']);
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, usuario, 'tarefa', tarefaId);
    const { error } = await supabaseAdmin
      .from('tarefas')
      .update({ titulo: titulo.trim() })
      .eq('id', tarefaId);
    if (error) throw new Error(error.message);
  });

export const excluirTarefa = createServerFn({ method: 'POST' })
  .validator((d: { tarefaId: string }) => d)
  .handler(async ({ data: { tarefaId } }): Promise<void> => {
    const usuario = await exigirEscrita();
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, usuario, 'tarefa', tarefaId);
    const { error } = await supabaseAdmin.from('tarefas').delete().eq('id', tarefaId);
    if (error) throw new Error(error.message);
  });

// ---------------------------------------------------------------------------
// Risco da etapa (RF-022, RF-028)
// ---------------------------------------------------------------------------

export interface RiscoInput {
  projetoId: number;
  etapaId: string;
  titulo: string;
  descricao: string;
  categoria: string;
  responsavel: string;
  probabilidade: number;
  impacto: number;
  status: 'Aberto' | 'Em mitigação' | 'Monitorando' | 'Encerrado';
  estrategiaResposta: string;
  especificacao: string;
}

function validarRisco(data: RiscoInput, permitirSemEtapa = false): void {
  const erros: string[] = [];
  if (!data.titulo.trim()) erros.push('Informe o título do risco.');
  if (!data.categoria.trim()) erros.push('Informe a categoria.');
  if (!data.responsavel.trim()) erros.push('Informe o responsável.');
  if (!data.descricao.trim()) erros.push('Informe a descrição.');
  if (!Number.isInteger(data.probabilidade) || !(data.probabilidade >= 1 && data.probabilidade <= 5)) erros.push('A probabilidade deve ser um inteiro entre 1 e 5.');
  if (!Number.isInteger(data.impacto) || !(data.impacto >= 1 && data.impacto <= 5)) erros.push('O impacto deve ser um inteiro entre 1 e 5.');
  if (!['Aberto', 'Em mitigação', 'Monitorando', 'Encerrado'].includes(data.status)) erros.push('Status de risco inválido.');
  // RN-028: risco NOVO sempre nasce preso a uma etapa. Só as linhas legadas
  // podem continuar sem vínculo ao editar outros campos.
  if (!data.etapaId && !permitirSemEtapa) erros.push('O risco precisa pertencer a uma etapa.');
  if (erros.length) throw new DadosInvalidos(erros);
}

async function metaDaEtapaDoRisco(supabaseAdmin: Awaited<ReturnType<typeof getAdmin>>, etapaId: string, projetoId: number) {
  const { data: etapa, error } = await supabaseAdmin
    .from('etapas').select('meta_id').eq('id', etapaId).single();
  if (error || !etapa) throw new Error('Etapa não encontrada.');
  const meta = await carregarMeta(supabaseAdmin, etapa.meta_id);
  if (meta.projeto_id !== projetoId) throw new DadosInvalidos(['A etapa selecionada não pertence a este projeto.']);
  return meta.id;
}

export const criarRisco = createServerFn({ method: 'POST' })
  .validator((d: RiscoInput) => d)
  .handler(async ({ data }): Promise<void> => {
    const sessao = await exigirEscrita();
    validarRisco(data);
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, sessao, 'projeto', data.projetoId);
    if (data.etapaId) await protegerRecurso(supabaseAdmin, sessao, 'etapa', data.etapaId);

    // meta_id é derivada da etapa, nunca informada à parte: duas fontes para o
    // mesmo vínculo acabariam discordando.
    const metaId = await metaDaEtapaDoRisco(supabaseAdmin, data.etapaId, data.projetoId);

    const { error } = await supabaseAdmin.from('plano_riscos').insert({
      criado_por: sessao.displayName, criado_por_login: sessao.login,
      resposta_criada_por: sessao.displayName, resposta_criada_por_login: sessao.login,
      projeto_id: data.projetoId,
      etapa_id: data.etapaId,
      meta_id: metaId,
      titulo: data.titulo.trim(),
      descricao: data.descricao.trim(),
      categoria: vazioParaNulo(data.categoria),
      responsavel: vazioParaNulo(data.responsavel),
      probabilidade: data.probabilidade,
      impacto: data.impacto,
      status: data.status,
      estrategia_mitigacao: vazioParaNulo(data.estrategiaResposta),
      especificacao: vazioParaNulo(data.especificacao),
    });
    if (error) throw new Error(error.message);
  });

export const atualizarRisco = createServerFn({ method: 'POST' })
  .validator((d: { riscoId: string; dados: RiscoInput }) => d)
  .handler(async ({ data: { riscoId, dados } }): Promise<void> => {
    const sessao = await exigirEscrita();
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, sessao, 'risco', riscoId);
    await protegerRecurso(supabaseAdmin, sessao, 'projeto', dados.projetoId);
    if (dados.etapaId) await protegerRecurso(supabaseAdmin, sessao, 'etapa', dados.etapaId);
    const { data: risco, error: erroRisco } = await supabaseAdmin
      .from('plano_riscos').select('id, projeto_id, etapa_id, meta_id, estrategia_mitigacao').eq('id', riscoId).single();
    if (erroRisco || !risco) throw new Error('Risco não encontrado.');
    if (risco.projeto_id !== dados.projetoId) throw new DadosInvalidos(['O risco não pertence a este projeto.']);
    validarRisco(dados, !risco.etapa_id);
    const metaId = dados.etapaId
      ? await metaDaEtapaDoRisco(supabaseAdmin, dados.etapaId, risco.projeto_id)
      : risco.meta_id;

    const { error } = await supabaseAdmin.from('plano_riscos').update({
      ...(!risco.estrategia_mitigacao?.trim() && dados.estrategiaResposta.trim() ? {
        resposta_criada_por: sessao.displayName, resposta_criada_por_login: sessao.login,
      } : {}),
      etapa_id: dados.etapaId || null,
      meta_id: metaId,
      titulo: dados.titulo.trim(),
      descricao: dados.descricao.trim(),
      categoria: vazioParaNulo(dados.categoria),
      responsavel: vazioParaNulo(dados.responsavel),
      probabilidade: dados.probabilidade,
      impacto: dados.impacto,
      status: dados.status,
      estrategia_mitigacao: vazioParaNulo(dados.estrategiaResposta),
      especificacao: vazioParaNulo(dados.especificacao),
    }).eq('id', riscoId);
    if (error) throw new Error(error.message);
  });

/** Remove qualquer risco; os vínculos usam ON DELETE SET NULL e preservam atividades e orçamento. */
export const excluirRisco = createServerFn({ method: 'POST' })
  .validator((d: { riscoId: string }) => d)
  .handler(async ({ data: { riscoId } }): Promise<void> => {
    const usuario = await exigirEscrita();
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, usuario, 'risco', riscoId);
    const { data: removido, error } = await supabaseAdmin
      .from('plano_riscos').delete().eq('id', riscoId).select('id').single();
    if (error || !removido) throw new Error(error?.message ?? 'Risco não encontrado.');
  });

// ---------------------------------------------------------------------------
// Parecer técnico (RF-034, RN-026)
//
// As "ações derivadas" (RF-036, RN-029) saíram do parecer: o RC-04 as
// substitui pelos Encaminhamentos da organização (organizacoes.server.ts),
// que valem para qualquer origem e não só para um parecer.
// ---------------------------------------------------------------------------

export interface ParecerInput {
  projetoId: number;
  data: string;
  origem: string;
  autor: string;
  pontosObservados: string;
  itensCriticos: string;
  limitacoesOrcamentarias: string;
  recomendacao: string;
  logComunicacaoId: string | null;
}

function validarParecer(data: ParecerInput): void {
  const erros: string[] = [];
  if (!data.data) erros.push('Informe a data da visita ou reunião.');
  if (!data.origem) erros.push('Informe a origem do registro.');
  if (!data.autor.trim()) erros.push('Informe o responsável pelo registro.');
  if (!data.pontosObservados.trim()) erros.push('Informe os pontos observados.');
  if (erros.length) throw new DadosInvalidos(erros);
}

function linhaParecer(data: ParecerInput) {
  return {
    projeto_id: data.projetoId,
    data: data.data,
    origem: data.origem,
    autor: data.autor.trim(),
    pontos_observados: data.pontosObservados.trim(),
    itens_criticos: vazioParaNulo(data.itensCriticos),
    limitacoes_orcamentarias: vazioParaNulo(data.limitacoesOrcamentarias),
    recomendacao: vazioParaNulo(data.recomendacao),
    log_comunicacao_id: data.logComunicacaoId,
  };
}

export const criarParecer = createServerFn({ method: 'POST' })
  .validator((d: ParecerInput) => d)
  .handler(async ({ data }): Promise<string> => {
    const sessao = await exigirEscrita();
    validarParecer(data);
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, sessao, 'projeto', data.projetoId);
    if (data.logComunicacaoId) await protegerRecurso(supabaseAdmin, sessao, 'contato', data.logComunicacaoId);

    // O autor do registro é o que a pessoa digitou (pode ser quem fez a
    // visita, não quem digitou); a AUTORIA da escrita vai para a auditoria,
    // vinda da sessão (RN-027).
    const { data: criado, error } = await supabaseAdmin
      .from('pareceres_tecnicos')
      .insert({ ...linhaParecer(data), autor: data.autor.trim() || sessao.displayName })
      .select('id').single();
    if (error) throw new Error(error.message);
    return criado.id as string;
  });

export const atualizarParecer = createServerFn({ method: 'POST' })
  .validator((d: { parecerId: string; dados: ParecerInput }) => d)
  .handler(async ({ data: { parecerId, dados } }): Promise<void> => {
    const usuario = await exigirEscrita();
    validarParecer(dados);
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, usuario, 'parecerProjeto', parecerId);
    await protegerRecurso(supabaseAdmin, usuario, 'projeto', dados.projetoId);
    if (dados.logComunicacaoId) await protegerRecurso(supabaseAdmin, usuario, 'contato', dados.logComunicacaoId);

    const { error } = await supabaseAdmin
      .from('pareceres_tecnicos').update(linhaParecer(dados)).eq('id', parecerId);
    if (error) throw new Error(error.message);
  });

/**
 * Exclui o parecer.
 *
 * RN-026: excluir parecer NÃO mexe em orçamento, riscos ou percentuais. O
 * parecer registra análise e encaminhamento; nada nele altera outro módulo
 * automaticamente.
 */
export const excluirParecer = createServerFn({ method: 'POST' })
  .validator((d: { parecerId: string }) => d)
  .handler(async ({ data: { parecerId } }): Promise<void> => {
    const usuario = await exigirEscrita();
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, usuario, 'parecerProjeto', parecerId);
    const { error } = await supabaseAdmin.from('pareceres_tecnicos').delete().eq('id', parecerId);
    if (error) throw new Error(error.message);
  });

/**
 * Troca só o responsável da atividade (RF-020).
 *
 * Existe separado de `atualizarAtividade` porque arrastar um cartão entre
 * colunas de responsável não deve reexecutar a validação de datas: a pessoa
 * não tocou em data nenhuma, e recusar o arraste por causa de uma divergência
 * preexistente seria incompreensível para quem só queria reatribuir a tarefa.
 */
export const definirResponsavel = createServerFn({ method: 'POST' })
  .validator((d: { atividadeId: string; responsavel: string }) => d)
  .handler(async ({ data: { atividadeId, responsavel } }): Promise<void> => {
    const usuario = await exigirEscrita();
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, usuario, 'atividade', atividadeId);
    const { error } = await supabaseAdmin
      .from('atividades')
      .update({ responsavel: vazioParaNulo(responsavel) })
      .eq('id', atividadeId);
    if (error) throw new Error(error.message);
  });

/** Atualização atômica de índices; a RPC valida origem, lista completa e concorrência. */
export const reordenarPlano = createServerFn({ method: 'POST' })
  .validator((d: import('./lib/reordenacaoPlano').ReordenarPlanoInput) => d)
  .handler(async ({ data }): Promise<void> => {
    const sessao = await exigirEscrita();
    const { validarReordenacao } = await import('./lib/reordenacaoPlano');
    validarReordenacao(data);
    const supabaseAdmin = await getAdmin();
    await protegerRecurso(supabaseAdmin, sessao, data.nivel === 'meta' ? 'projeto' : data.nivel === 'etapa' ? 'meta' : 'etapa', data.paiId);
    const { error } = await supabaseAdmin.rpc('reordenar_plano', {
      p_nivel: data.nivel, p_pai: String(data.paiId), p_antes: data.antes, p_ids: data.ids,
      p_autor: sessao.displayName, p_papel: sessao.role,
    });
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') throw new Error('A ordenação manual requer a migração 0021 no banco de dados.');
      throw new Error(error.message);
    }
  });

export const moverEtapaPlano = createServerFn({ method: 'POST' })
  .validator((d: import('./lib/reordenacaoPlano').MoverEtapaInput) => d)
  .handler(async ({ data }): Promise<void> => {
    const sessao = await exigirEscrita();
    const { validarMovimentoEtapa } = await import('./lib/reordenacaoPlano');
    validarMovimentoEtapa(data);
    const db = await getAdmin();
    await protegerRecurso(db, sessao, 'projeto', data.projetoId);
    await protegerRecurso(db, sessao, 'etapa', data.etapaId);
    await protegerRecurso(db, sessao, 'meta', data.origemId);
    await protegerRecurso(db, sessao, 'meta', data.destinoId);
    const { error } = await db.rpc('mover_etapa_plano', {
      p_projeto: data.projetoId, p_etapa: data.etapaId, p_origem: data.origemId, p_destino: data.destinoId,
      p_posicao: data.posicao, p_antes_origem: data.antesOrigem, p_antes_destino: data.antesDestino,
      p_autor: sessao.displayName, p_papel: sessao.role,
    });
    if (error) throw new Error(['PGRST202','42883'].includes(error.code) ? 'A movimentação de etapas ainda precisa ser instalada no banco.' : error.message);
  });
