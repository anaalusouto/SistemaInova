import { exigirAcessoComunidade, type EscopoUsuario } from './lib/acessoComunidade';

/** Os nomes de tabela e coluna são fixos: nunca aceitar um nome vindo da requisição. */
const RECURSOS = {
  projeto: { tabela: 'projetos', coluna: 'comunidade_id' },
  diagnostico: { tabela: 'diagnosticos', coluna: 'comunidade_id' },
  meta: { tabela: 'metas', coluna: 'projeto_id', pai: 'projeto' },
  etapa: { tabela: 'etapas', coluna: 'meta_id', pai: 'meta' },
  atividade: { tabela: 'atividades', coluna: 'etapa_id', pai: 'etapa' },
  tarefa: { tabela: 'tarefas', coluna: 'atividade_id', pai: 'atividade' },
  risco: { tabela: 'plano_riscos', coluna: 'projeto_id', pai: 'projeto' },
  mudanca: { tabela: 'mudancas', coluna: 'projeto_id', pai: 'projeto' },
  contrapartida: { tabela: 'orcamento_contrapartidas', coluna: 'projeto_id', pai: 'projeto' },
  evidencia: { tabela: 'evidencias', coluna: 'projeto_id', pai: 'projeto' },
  aporte: { tabela: 'aportes', coluna: 'projeto_id', pai: 'projeto' },
  contatoProjeto: { tabela: 'contatos', coluna: 'projeto_id', pai: 'projeto' },
  parecerProjeto: { tabela: 'pareceres_tecnicos', coluna: 'projeto_id', pai: 'projeto' },
  notaOrcamento: { tabela: 'orcamento_notas', coluna: 'projeto_id', pai: 'projeto' },
  itemOrcamento: { tabela: 'orcamento_itens', coluna: 'projeto_id', pai: 'projeto' },
  contato: { tabela: 'logs_comunicacao', coluna: 'comunidade_id' },
  encaminhamento: { tabela: 'encaminhamentos', coluna: 'comunidade_id' },
  notaOrganizacao: { tabela: 'organizacao_notas', coluna: 'comunidade_id' },
  anexoProjeto: { tabela: 'projeto_anexos', coluna: 'projeto_id,comunidade_id', pai: 'projeto' },
  anexoDiagnostico: { tabela: 'diagnostico_anexos', coluna: 'diagnostico_id', pai: 'diagnostico' },
} as const;
export type RecursoComOrganizacao = keyof typeof RECURSOS;

/** Confere toda a hierarquia até o projeto, sem confiar em IDs do cliente. */
export async function exigirRecursoDoProjeto(
  banco: unknown, tipo: RecursoComOrganizacao, id: string | number, projetoId: string | number,
): Promise<void> {
  if (tipo === 'projeto') {
    if (String(id) !== String(projetoId)) throw new Error('O registro não pertence a este projeto.');
    return;
  }
  const definicao = RECURSOS[tipo];
  if (!definicao || !('pai' in definicao) || tipo === 'anexoProjeto' || !id) throw new Error('Vínculo de projeto inválido.');
  const db = banco as Consulta;
  const { data, error } = await db.from(definicao.tabela).select(definicao.coluna).eq('id', id).maybeSingle();
  const pai = data?.[definicao.coluna];
  if (error || (typeof pai !== 'string' && typeof pai !== 'number')) throw new Error('Registro não encontrado ou sem vínculo válido.');
  await exigirRecursoDoProjeto(db, definicao.pai, pai, projetoId);
}

type Consulta = {
  from: (tabela: string) => {
    select: (campos: string) => {
      eq: (coluna: string, valor: string | number) => {
        maybeSingle: () => PromiseLike<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
      };
    };
  };
};

/**
 * Resolve a organização na fonte confiável antes de autorizar qualquer operação.
 * Não aceita comunidadeId informado pelo cliente como prova de pertencimento.
 */
export async function exigirAcessoRecurso(
  banco: unknown, escopo: EscopoUsuario, tipo: RecursoComOrganizacao, id: string | number,
): Promise<string | null> {
  const db = banco as Consulta;
  const definicao = RECURSOS[tipo];
  if (!definicao || id === '' || id === null || id === undefined) throw new Error('Recurso inválido.');
  const { data, error } = await db.from(definicao.tabela).select(definicao.coluna).eq('id', id).maybeSingle();
  if (error || !data) throw new Error('Recurso não encontrado ou indisponível.');
  if (tipo === 'anexoProjeto') {
    const projetoId = data.projeto_id;
    const comunidadeId = data.comunidade_id;
    if (typeof projetoId === 'number' || typeof projetoId === 'string') {
      const comunidadeProjeto = await exigirAcessoRecurso(db, escopo, 'projeto', projetoId);
      if (comunidadeId != null && comunidadeId !== comunidadeProjeto) throw new Error('Anexo com vínculos inconsistentes.');
      return comunidadeProjeto;
    }
    if (typeof comunidadeId !== 'string' || !comunidadeId) throw new Error('Recurso sem vínculo válido.');
    exigirAcessoComunidade(escopo, comunidadeId);
    return comunidadeId;
  }
  const vinculo = data[definicao.coluna];
  if ('pai' in definicao) {
    if (typeof vinculo !== 'string' && typeof vinculo !== 'number') throw new Error('Recurso sem vínculo válido.');
    return exigirAcessoRecurso(db, escopo, definicao.pai, vinculo);
  }
  const comunidadeId = typeof vinculo === 'string' && vinculo ? vinculo : null;
  exigirAcessoComunidade(escopo, comunidadeId);
  return comunidadeId;
}
