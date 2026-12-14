/** Decisão de escopo feita no servidor, nunca a partir de dados enviados pelo navegador. */
export type EscopoUsuario =
  | { tipo: 'interno' }
  | { tipo: 'comunidade'; comunidadeId: string | null };

export class AcessoComunidadeNegado extends Error {
  constructor() {
    super('Sem permissão para acessar esta organização.');
    this.name = 'AcessoComunidadeNegado';
  }
}

/** Uma conta comunitária sem vínculo válido não tem acesso a nenhuma organização. */
export function exigirAcessoComunidade(escopo: EscopoUsuario, comunidadeId: string | null | undefined): void {
  if (escopo.tipo === 'interno') return;
  if (!escopo.comunidadeId || !comunidadeId || escopo.comunidadeId !== comunidadeId) throw new AcessoComunidadeNegado();
}

/** Usar somente com IDs obtidos do banco, depois de conferir o vínculo do recurso. */
export function filtrarComunidadesPermitidas<T>(escopo: EscopoUsuario, registros: readonly T[], id: (registro: T) => string | null | undefined): T[] {
  if (escopo.tipo === 'interno') return [...registros];
  if (!escopo.comunidadeId) return [];
  return registros.filter(registro => id(registro) === escopo.comunidadeId);
}

/** Orienta a navegação; a autorização de dados continua no servidor. */
export function rotaPermitidaComunidade(escopo: EscopoUsuario | undefined, area: string, orgId: string | undefined): boolean {
  if (!escopo || escopo.tipo === 'interno') return true;
  if (!escopo.comunidadeId) return false;
  return area === 'settings' || (area === 'organizations' && orgId === escopo.comunidadeId);
}
