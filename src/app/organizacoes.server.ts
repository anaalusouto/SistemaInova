/**
 * Organizações (RC-01 a RC-04): lista, ficha, registros de contato e
 * encaminhamentos.
 *
 * Mesmo padrão de projetos.server.ts: service-role no servidor e papel
 * conferido pela sessão (RN-001, CA-02), nunca pelo que o cliente declara.
 * A leitura exige só sessão — a SEMAS consulta; a escrita exige papel de
 * escrita.
 */
import { createServerFn } from '@tanstack/react-start';
import { exigirAcessoComunidade } from './lib/acessoComunidade';
import { exigirAcessoRecurso, type RecursoComOrganizacao } from './acessoComunidade.server';
import type { UsuarioSessao } from './sessao.server';
import { nomeCurtoOrg } from './lib/navegacaoOrg';
import { normalizarLinkRelatorio, type AreaRelatorioOrg } from './lib/relatoriosOrg';
import {
  categoriaDe, tipoDe, ordenarRegistros, ordenarEncaminhamentos,
  validarRegistro, validarEncaminhamento, juntarErros,
  type OrganizacaoResumo, type OrganizacaoFicha, type ProjetoDaOrganizacao, type NotaOrganizacao, type RegistroContato, type Encaminhamento,
  type RegistroContatoInput, type EncaminhamentoInput, type PessoaReferencia, type NovoAcompanhamentoInput,
  LIMITE_NOTA,
} from './lib/organizacoes';

async function getAdmin() {
  const { supabaseAdmin } = await import('../integrations/supabase/client.server');
  return supabaseAdmin;
}
// Importadas sob demanda pelo mesmo motivo de projetos.server.ts: um import
// estático de sessao.server.ts levaria os helpers de cookie para o navegador.
async function exigirSessao() {
  const m = await import('./sessao.server');
  return m.exigirSessao();
}
async function exigirEscrita() {
  const m = await import('./sessao.server');
  return m.exigirEscrita();
}
function protegerOrganizacao(usuario: UsuarioSessao, organizacaoId: string) {
  if (usuario.escopo?.tipo === 'comunidade') exigirAcessoComunidade(usuario.escopo, organizacaoId);
}
async function protegerRegistro(db: unknown, usuario: UsuarioSessao, tipo: RecursoComOrganizacao, id: string | number) {
  if (usuario.escopo?.tipo === 'comunidade') await exigirAcessoRecurso(db, usuario.escopo, tipo, id);
}

const vazioParaNulo = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
const BUCKET_ANEXOS = 'projeto-anexos';

// ---------------------------------------------------------------------------
// Mapeamento
// ---------------------------------------------------------------------------

function mapProjeto(p: any): ProjetoDaOrganizacao {
  return { id: p.id, codigo: p.code, nome: p.nome, coordenador: p.coordenador ?? null };
}

function mapResumo(row: any, pendentes: number, projetos: ProjetoDaOrganizacao[]): OrganizacaoResumo {
  return {
    id: row.id,
    lacunasEtapas: row.lacunas_etapas ?? null,
    codigo: row.code,
    nome: nomeCurtoOrg(row.nome),
    nomeCompleto: row.nome,
    categoria: categoriaDe(row.segmento_social),
    tipo: tipoDe(row.tipo),
    municipio: row.municipio ?? null,
    uf: row.uf ?? null,
    status: row.status ?? null,
    pendentes,
    projetos,
  };
}

export function mapRegistro(r: any): RegistroContato {
  // Um arquivo por registro (RF-009): substituir apaga o anterior.
  const anexos = (r.projeto_anexos ?? []) as any[];
  const a = anexos.length ? anexos[anexos.length - 1] : null;
  return {
    id: r.id,
    data: r.data,
    hora: r.hora ?? null,
    participantes: (r.participantes ?? []) as string[],
    executor: r.executor ?? null, suporte: r.suporte ?? null,
    assunto: r.assunto ?? null,
    resumo: r.resumo ?? '',
    meio: r.meio ?? null,
    projetoId: r.projeto_id ?? null,
    acompanhamentoTipo: r.acompanhamento_tipo ?? null,
    acompanhamentoItemId: r.acompanhamento_item_id ?? null,
    acompanhamentoProjetoId: r.acompanhamento_projeto_id ?? null,
    anexo: a
      ? {
          id: a.id, fileName: a.nome_arquivo, mimeType: a.tipo_mime ?? null,
          sizeBytes: a.tamanho_bytes ?? null, uploadedBy: a.enviado_por ?? '', uploadedAt: a.criado_em,
        }
      : null,
    criadoEm: r.criado_em,
    atualizadoEm: r.atualizado_em ?? r.criado_em,
  };
}

function mapEncaminhamento(e: any): Encaminhamento {
  return {
    id: e.id,
    executor: e.executor ?? null, suporte: e.suporte ?? null,
    descricao: e.descricao,
    responsavel: e.responsavel ?? null,
    responsavelUsuarioId: e.responsavel_usuario_id ?? null,
    dataInicio: e.data_inicio ?? null,
    dataFim: e.data_fim ?? null,
    status: e.status,
    classificacaoOrigem: e.classificacao_origem ?? (e.risco_origem_identificacao ? 'Riscos' : 'Outros'),
    origem: e.risco_origem_identificacao
      ? { tipo: 'risco', registroId: e.risco_origem_id ?? null, referencia: e.risco_origem_referencia ?? null, texto: e.risco_origem_identificacao, excluido: e.risco_origem_excluido }
      : e.log_comunicacao_id
      ? { tipo: 'contato', registroId: e.log_comunicacao_id }
      : e.origem_texto
        ? { tipo: 'texto', texto: e.origem_texto }
        : null,
    criadoPor: e.criado_por ?? null,
    atualizadoPor: e.atualizado_por ?? null,
    criadoEm: e.criado_em,
    atualizadoEm: e.atualizado_em,
  };
}

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

/** Conta a projeção do plano sem criar ou duplicar encaminhamentos no banco. */
function pendentesDoPlano(projeto: any): number {
  return (projeto.metas ?? []).reduce((total: number, m: any) => total + (m.etapas ?? []).reduce((subtotal: number, e: any) =>
    subtotal + (e.atividades ?? []).filter((a: any) => !a.excluido_em && a.status !== 'Concluído' && a.proximo_passo?.trim()).length, 0), 0);
}

export const listarOrganizacoes = createServerFn({ method: 'GET' })
  .handler(async (): Promise<OrganizacaoResumo[]> => {
    const usuario = await exigirSessao();
    const supabaseAdmin = await getAdmin();
    const comunidadeId = usuario.escopo?.tipo === 'comunidade' ? usuario.escopo.comunidadeId : null;
    if (usuario.escopo?.tipo === 'comunidade' && !comunidadeId) throw new Error('Conta sem comunidade vinculada.');
    let consultaOrgs = supabaseAdmin.from('comunidades').select('id, code, nome, segmento_social, tipo, municipio, uf, status').order('nome');
    let consultaPend = supabaseAdmin.from('encaminhamentos').select('comunidade_id').neq('status', 'Concluído');
    let consultaProjs = supabaseAdmin.from('projetos').select('id, code, nome, coordenador, comunidade_id, metas(etapas(atividades(proximo_passo, status, excluido_em)))').not('comunidade_id', 'is', null).order('code');
    if (comunidadeId) {
      consultaOrgs = consultaOrgs.eq('id', comunidadeId);
      consultaPend = consultaPend.eq('comunidade_id', comunidadeId);
      consultaProjs = consultaProjs.eq('comunidade_id', comunidadeId);
    }
    const [orgs, pend, projs] = await Promise.all([
      consultaOrgs, consultaPend, consultaProjs,
    ]);
    if (orgs.error) throw new Error(orgs.error.message);
    if (pend.error) throw new Error(pend.error.message);
    if (projs.error) throw new Error(projs.error.message);
    const contagem = new Map<string, number>();
    for (const r of pend.data ?? []) contagem.set(r.comunidade_id, (contagem.get(r.comunidade_id) ?? 0) + 1);
    const projetosPorOrg = new Map<string, ProjetoDaOrganizacao[]>();
    for (const p of projs.data ?? []) {
      contagem.set(p.comunidade_id, (contagem.get(p.comunidade_id) ?? 0) + pendentesDoPlano(p));
      projetosPorOrg.set(p.comunidade_id, [...(projetosPorOrg.get(p.comunidade_id) ?? []), mapProjeto(p)]);
    }
    return (orgs.data ?? []).map(o => mapResumo(o, contagem.get(o.id) ?? 0, projetosPorOrg.get(o.id) ?? []));
  });

export const obterOrganizacao = createServerFn({ method: 'GET' })
  .validator((d: { id: string }) => d)
  .handler(async ({ data: { id } }): Promise<OrganizacaoFicha> => {
    const usuario = await exigirSessao();
    if (usuario.escopo?.tipo === 'comunidade') exigirAcessoComunidade(usuario.escopo, id);
    const supabaseAdmin = await getAdmin();

    const [org, pessoas, projetos, registros, encaminhamentos, notas] = await Promise.all([
      supabaseAdmin.from('comunidades').select('*').eq('id', id).maybeSingle(),
      supabaseAdmin.from('comunidade_pessoas').select('*').eq('comunidade_id', id).order('nome'),
      supabaseAdmin.from('projetos').select('id, code, nome, coordenador, metas(etapas(atividades(proximo_passo, status, excluido_em)))').eq('comunidade_id', id).order('code'),
      supabaseAdmin.from('logs_comunicacao').select('*, projeto_anexos(*)').eq('comunidade_id', id),
      supabaseAdmin.from('encaminhamentos').select('*').eq('comunidade_id', id),
      supabaseAdmin.from('organizacao_notas').select('*').eq('comunidade_id', id).order('criado_em', { ascending: false }),
    ]);
    for (const r of [org, pessoas, projetos, registros, encaminhamentos, notas]) {
      if (r.error) throw new Error(r.error.message);
    }
    if (!org.data) throw new Error('Organização não encontrada.');

    const encs = (encaminhamentos.data ?? []).map(mapEncaminhamento);
    const o = org.data;
    return {
      ...mapResumo(o, encs.filter(e => e.status !== 'Concluído').length + (projetos.data ?? []).reduce((total, p) => total + pendentesDoPlano(p), 0), (projetos.data ?? []).map(mapProjeto)),
      mapeamentoRelatorioUrl: o.mapeamento_relatorio_url ?? null,
      parecerRelatorioUrl: o.parecer_relatorio_url ?? null,
      eixo: o.eixo_principal ?? null,
      localizacao: o.localizacao ?? null,
      territorio: o.territorio ?? null,
      responsavelTecnico: o.responsavel_tecnico ?? null,
      pessoas: (pessoas.data ?? []).map((p: any): PessoaReferencia => ({
        id: p.id, nome: p.nome, funcao: p.funcao ?? null, contato: p.contato ?? null,
      })),
      registros: ordenarRegistros((registros.data ?? []).map(mapRegistro)),
      encaminhamentos: ordenarEncaminhamentos(encs),
      notas: (notas.data ?? []).map((n: any): NotaOrganizacao => ({
        id: n.id, conteudo: n.conteudo, versao: n.versao,
        criadoPor: n.criado_por ?? null, atualizadoPor: n.atualizado_por ?? null,
        criadoEm: n.criado_em, atualizadoEm: n.atualizado_em,
      })),
    };
  });

// ---------------------------------------------------------------------------
// Registros de contato (RC-03)
// ---------------------------------------------------------------------------

export const salvarLinkRelatorioOrg = createServerFn({ method: 'POST' })
  .validator((d: { organizacaoId: string; area: AreaRelatorioOrg; url: string }) => d)
  .handler(async ({ data }): Promise<void> => {
    const usuario = await exigirEscrita();
    protegerOrganizacao(usuario, data.organizacaoId);
    if (!['mapeamento', 'parecer'].includes(data.area)) throw new Error('Área de relatório inválida.');
    const url = normalizarLinkRelatorio(data.url);
    const coluna = data.area === 'mapeamento' ? 'mapeamento_relatorio_url' : 'parecer_relatorio_url';
    const supabaseAdmin = await getAdmin();
    const { data: org, error } = await supabaseAdmin.from('comunidades')
      .update({ [coluna]: url }).eq('id', data.organizacaoId).select('id').maybeSingle();
    if (error) throw new Error(error.message);
    if (!org) throw new Error('Organização não encontrada.');
  });

export const salvarLacunasEtapas = createServerFn({ method: 'POST' })
  .validator((d: { organizacaoId: string; valor: boolean | null; anterior: boolean | null }) => d)
  .handler(async ({ data }): Promise<void> => {
    const usuario = await exigirEscrita();
    protegerOrganizacao(usuario, data.organizacaoId);
    if (!data.organizacaoId || ![true, false, null].includes(data.valor) || ![true, false, null].includes(data.anterior)) throw new Error('Informação de lacunas inválida.');
    const db = await getAdmin();
    let consulta = db.from('comunidades').update({ lacunas_etapas: data.valor }).eq('id', data.organizacaoId);
    consulta = data.anterior === null ? consulta.is('lacunas_etapas', null) : consulta.eq('lacunas_etapas', data.anterior);
    const { data: org, error } = await consulta.select('id').maybeSingle();
    if (error) throw new Error(error.message);
    if (!org) throw new Error('A informação foi alterada por outra pessoa ou a organização não existe. Recarregue e tente novamente.');
  });

function linhaRegistro(d: RegistroContatoInput) {
  return {
    comunidade_id: d.organizacaoId,
    ...(d.executor !== undefined ? { executor: d.executor || null } : {}),
    ...(d.suporte !== undefined ? { suporte: d.suporte || null } : {}),
    data: d.data,
    hora: vazioParaNulo(d.hora),
    participantes: d.participantes.map(p => p.trim()).filter(Boolean),
    assunto: d.assunto.trim(),
    resumo: d.resumo.trim(),
    meio: vazioParaNulo(d.meio),
  };
}

export const criarRegistroContato = createServerFn({ method: 'POST' })
  .validator((d: RegistroContatoInput) => d)
  .handler(async ({ data }): Promise<string> => {
    const usuario = await exigirEscrita();
    protegerOrganizacao(usuario, data.organizacaoId);
    const erros = validarRegistro(data);
    if (erros.length) throw new Error(juntarErros(erros));
    const supabaseAdmin = await getAdmin();
    const { data: criado, error } = await supabaseAdmin
      .from('logs_comunicacao').insert(linhaRegistro(data)).select('id').single();
    if (error) throw new Error(error.message);
    return criado.id as string;
  });

export const criarContatoComAcoes = createServerFn({ method: 'POST' })
  .validator((d: NovoAcompanhamentoInput) => d)
  .handler(async ({ data }): Promise<string> => {
    const sessao = await exigirEscrita();
    protegerOrganizacao(sessao, data.contato.organizacaoId);
    const erros = validarRegistro(data.contato);
    if (!Array.isArray(data.acoes) || data.acoes.length > 100) throw new Error('Lista de ações inválida.');
    for (const acao of data.acoes) {
      if (acao.organizacaoId !== data.contato.organizacaoId || acao.origem !== null) throw new Error('Ação inválida para esta organização.');
      erros.push(...validarEncaminhamento(acao));
    }
    if (erros.length) throw new Error(juntarErros(erros));
    const db = await getAdmin();
    if (data.contexto?.projetoId) await protegerRegistro(db, sessao, 'projeto', data.contexto.projetoId);
    const acoes = [];
    for (const acao of data.acoes) {
      const linha = await linhaEncaminhamento(db, acao);
      acoes.push({ ...acao, descricao: linha.descricao, responsavel: linha.responsavel ?? '' });
    }
    const { data: id, error } = await db.rpc('criar_contato_acompanhamento', {
      p_chave: data.chave, p_comunidade: data.contato.organizacaoId,
      p_projeto: data.contexto?.projetoId ?? null, p_tipo: data.contexto?.tipo ?? null,
      p_item: data.contexto?.itemId ?? null, p_contato: data.contato, p_acoes: acoes, p_autor: sessao.displayName,
    });
    if (error) throw new Error(error.message);
    return id as string;
  });

export const atualizarRegistroContato = createServerFn({ method: 'POST' })
  .validator((d: { registroId: string; dados: RegistroContatoInput }) => d)
  .handler(async ({ data: { registroId, dados } }): Promise<void> => {
    const usuario = await exigirEscrita();
    protegerOrganizacao(usuario, dados.organizacaoId);
    const erros = validarRegistro(dados);
    if (erros.length) throw new Error(juntarErros(erros));
    const supabaseAdmin = await getAdmin();
    await protegerRegistro(supabaseAdmin, usuario, 'contato', registroId);
    // A organização não muda na edição: o registro não troca de dono, e
    // trocar quebraria a origem dos encaminhamentos que apontam para ele.
    const { comunidade_id: _org, ...campos } = linhaRegistro(dados);
    void _org;
    const { error } = await supabaseAdmin
      .from('logs_comunicacao').update(campos).eq('id', registroId).eq('comunidade_id', dados.organizacaoId);
    if (error) throw new Error(error.message);
  });

/**
 * Exclui o registro e o arquivo anexado a ele.
 *
 * Encaminhamentos que tinham este registro como origem continuam existindo —
 * só perdem a origem (a FK é SET NULL). A tela avisa antes de confirmar.
 */
export const excluirRegistroContato = createServerFn({ method: 'POST' })
  .validator((d: { registroId: string }) => d)
  .handler(async ({ data: { registroId } }): Promise<void> => {
    const usuario = await exigirEscrita();
    const supabaseAdmin = await getAdmin();
    await protegerRegistro(supabaseAdmin, usuario, 'contato', registroId);

    const { data: anexos } = await supabaseAdmin
      .from('projeto_anexos').select('storage_path').eq('log_comunicacao_id', registroId);
    if (anexos?.length) {
      const { error: erroStorage } = await supabaseAdmin.storage
        .from(BUCKET_ANEXOS).remove(anexos.map(a => a.storage_path as string));
      if (erroStorage) {
        console.error('[organizacoes] anexo não removido do storage:',
          { caminhos: anexos.map(a => a.storage_path), erro: erroStorage.message });
      }
    }

    const { error } = await supabaseAdmin.from('logs_comunicacao').delete().eq('id', registroId);
    if (error) throw new Error(error.message);
  });

// ---------------------------------------------------------------------------
// Encaminhamentos (RC-04)
// ---------------------------------------------------------------------------

async function linhaEncaminhamento(
  supabaseAdmin: Awaited<ReturnType<typeof getAdmin>>,
  d: EncaminhamentoInput,
) {
  const erros = validarEncaminhamento(d);
  if (erros.length) throw new Error(juntarErros(erros));

  // O banco já recusa origem de outra organização (FK composta); conferir
  // aqui antes é só para devolver uma mensagem que a pessoa entenda.
  if (d.origem?.tipo === 'contato') {
    const { data: reg } = await supabaseAdmin
      .from('logs_comunicacao').select('id')
      .eq('id', d.origem.registroId).eq('comunidade_id', d.organizacaoId).maybeSingle();
    if (!reg) throw new Error('O registro de contato escolhido como origem não pertence a esta organização.');
  }

  let responsavel = vazioParaNulo(d.responsavel);
  if (d.responsavelUsuarioId) {
    const { data: pessoa, error } = await supabaseAdmin.from('usuarios').select('id,nome_exibicao')
      .eq('id', d.responsavelUsuarioId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!pessoa) throw new Error('A pessoa selecionada não está mais cadastrada. Escolha outra.');
    responsavel = pessoa.nome_exibicao;
  }
  return {
    ...(d.responsavelUsuarioId !== undefined ? { responsavel_usuario_id: d.responsavelUsuarioId || null } : {}),
    comunidade_id: d.organizacaoId,
    ...(d.executor !== undefined ? { executor: d.executor || null } : {}),
    ...(d.suporte !== undefined ? { suporte: d.suporte || null } : {}),
    descricao: d.descricao.trim(),
    responsavel,
    data_inicio: d.dataInicio || null,
    data_fim: d.dataFim || null,
    status: d.status,
    classificacao_origem: d.classificacaoOrigem ?? (d.origem?.tipo === 'risco' ? 'Riscos' : 'Outros'),
    log_comunicacao_id: d.origem?.tipo === 'contato' ? d.origem.registroId : null,
    origem_texto: d.origem?.tipo === 'texto' ? d.origem.texto.trim() : null,
    risco_origem_id: d.origem?.tipo === 'risco' ? d.origem.registroId : null,
    risco_origem_referencia: d.origem?.tipo === 'risco' ? (d.origem.referencia ?? d.origem.registroId) : null,
    risco_origem_identificacao: d.origem?.tipo === 'risco' ? d.origem.texto : null,
    risco_origem_excluido: d.origem?.tipo === 'risco' ? d.origem.excluido : false,
  };
}

export const criarEncaminhamento = createServerFn({ method: 'POST' })
  .validator((d: EncaminhamentoInput) => d)
  .handler(async ({ data }): Promise<string> => {
    const sessao = await exigirEscrita();
    protegerOrganizacao(sessao, data.organizacaoId);
    const supabaseAdmin = await getAdmin();
    const linha = await linhaEncaminhamento(supabaseAdmin, data);
    const { data: criado, error } = await supabaseAdmin
      .from('encaminhamentos')
      .insert({ ...linha, criado_por: sessao.displayName, atualizado_por: sessao.displayName })
      .select('id').single();
    if (error) throw new Error(error.message);
    return criado.id as string;
  });

export const atualizarEncaminhamento = createServerFn({ method: 'POST' })
  .validator((d: { encaminhamentoId: string; dados: EncaminhamentoInput }) => d)
  .handler(async ({ data: { encaminhamentoId, dados } }): Promise<void> => {
    const sessao = await exigirEscrita();
    protegerOrganizacao(sessao, dados.organizacaoId);
    const supabaseAdmin = await getAdmin();
    await protegerRegistro(supabaseAdmin, sessao, 'encaminhamento', encaminhamentoId);
    const { comunidade_id: _org, ...linha } = await linhaEncaminhamento(supabaseAdmin, dados);
    void _org;
    const { error } = await supabaseAdmin
      .from('encaminhamentos')
      .update({ ...linha, atualizado_por: sessao.displayName })
      .eq('id', encaminhamentoId).eq('comunidade_id', dados.organizacaoId);
    if (error) throw new Error(error.message);
  });

export const excluirEncaminhamento = createServerFn({ method: 'POST' })
  .validator((d: { encaminhamentoId: string }) => d)
  .handler(async ({ data: { encaminhamentoId } }): Promise<void> => {
    const usuario = await exigirEscrita();
    const supabaseAdmin = await getAdmin();
    await protegerRegistro(supabaseAdmin, usuario, 'encaminhamento', encaminhamentoId);
    const { error } = await supabaseAdmin.from('encaminhamentos').delete().eq('id', encaminhamentoId);
    if (error) throw new Error(error.message);
  });

// ---------------------------------------------------------------------------
// Notas da organização (Anotações, opção 1)
// ---------------------------------------------------------------------------

export class NotaDesatualizada extends Error {
  constructor() {
    super('Outra pessoa salvou esta nota depois que você a abriu. Copie o seu texto, recarregue a nota e salve de novo.');
    this.name = 'NotaDesatualizada';
  }
}

function validarConteudo(conteudo: string) {
  if (!conteudo.trim()) throw new Error('A nota está vazia.');
  if (conteudo.length > LIMITE_NOTA) {
    throw new Error(`A nota passou de ${LIMITE_NOTA.toLocaleString('pt-BR')} caracteres.`);
  }
}

/** Nova nota (post-it) da organização (0017). Devolve o id. */
export const criarNotaOrganizacao = createServerFn({ method: 'POST' })
  .validator((d: { organizacaoId: string; conteudo: string }) => d)
  .handler(async ({ data: { organizacaoId, conteudo } }): Promise<string> => {
    const sessao = await exigirEscrita();
    protegerOrganizacao(sessao, organizacaoId);
    validarConteudo(conteudo);
    const supabaseAdmin = await getAdmin();
    const { data, error } = await supabaseAdmin
      .from('organizacao_notas')
      .insert({
        comunidade_id: organizacaoId, conteudo, versao: 1,
        criado_por: sessao.displayName, atualizado_por: sessao.displayName,
      })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    return data.id as string;
  });

/**
 * Grava a nota se ninguém salvou desde que a pessoa a abriu.
 *
 * A troca só acontece se a versão no banco ainda for a que a pessoa viu;
 * senão, recusa. Última gravação vence em silêncio seria o pior resultado
 * possível num texto compartilhado: alguém perde o que escreveu sem saber.
 */
export const salvarNotaOrganizacao = createServerFn({ method: 'POST' })
  .validator((d: { notaId: string; conteudo: string; versaoAberta: number }) => d)
  .handler(async ({ data: { notaId, conteudo, versaoAberta } }): Promise<number> => {
    const sessao = await exigirEscrita();
    validarConteudo(conteudo);
    const supabaseAdmin = await getAdmin();
    await protegerRegistro(supabaseAdmin, sessao, 'notaOrganizacao', notaId);
    const { data, error } = await supabaseAdmin
      .from('organizacao_notas')
      .update({ conteudo, versao: versaoAberta + 1, atualizado_por: sessao.displayName })
      .eq('id', notaId)
      .eq('versao', versaoAberta)
      .select('versao');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new NotaDesatualizada();
    return versaoAberta + 1;
  });

export const excluirNotaOrganizacao = createServerFn({ method: 'POST' })
  .validator((d: { notaId: string }) => d)
  .handler(async ({ data: { notaId } }): Promise<void> => {
    const usuario = await exigirEscrita();
    const supabaseAdmin = await getAdmin();
    await protegerRegistro(supabaseAdmin, usuario, 'notaOrganizacao', notaId);
    const { error } = await supabaseAdmin.from('organizacao_notas').delete().eq('id', notaId);
    if (error) throw new Error(error.message);
  });
