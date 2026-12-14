// Server functions de autenticação e gestão de usuários/papéis.
// Substitui a lista fixa que existia em src/app/auth/authStore.tsx pela tabela
// public.usuarios (ver supabase/migrations/0003_usuarios.sql). Sem Supabase Auth
// ainda — a checagem de papel é feita aqui, com a service-role key.
//
// Senhas nunca ficam em texto puro: hash com scrypt (Node nativo, sem
// dependência nova) — ver hashPassword/verifyPassword abaixo.
import { createServerFn } from '@tanstack/react-start';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export type UserRole = 'admin' | 'estagiario' | 'visualizador';

export interface PublicUser {
  id?: string;
  login: string;
  displayName: string;
  role: UserRole;
  adminOverride: boolean;
  /** Timestamp ISO do último heartbeat de presença (null = nunca acessou). */
  ultimoAcesso: string | null;
  /** Foto de perfil como data URL (já redimensionada/comprimida no cliente). */
  avatarUrl: string | null;
  tagCesupa?: boolean;
}

/** Retornado só pelo login — inclui o e-mail, que listarPessoas/listarUsuarios não expõem a qualquer um. */
export interface SessionUser extends PublicUser {
  email: string | null;
  notifEmail: boolean;
  escopo: { tipo: 'interno' } | { tipo: 'comunidade'; comunidadeId: string };
}

export interface ManagedUser extends PublicUser {
  email: string | null;
  notifEmail: boolean;
  criadoEm: string;
  tipoAcesso: 'interno' | 'comunidade';
  comunidadeAcessoId: string | null;
}

async function getAdmin() {
  const { supabaseAdmin } = await import('../integrations/supabase/client.server');
  return supabaseAdmin;
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const hashBuffer = Buffer.from(hash, 'hex');
  const candidateBuffer = scryptSync(password, salt, 64);
  return hashBuffer.length === candidateBuffer.length && timingSafeEqual(hashBuffer, candidateBuffer);
}

function toPublicUser(row: any): PublicUser {
  return {
    id: row.id, login: row.login, displayName: row.nome_exibicao, role: row.papel, adminOverride: row.admin_override,
    ultimoAcesso: row.ultimo_acesso ?? null, avatarUrl: row.avatar_data_url ?? null, tagCesupa: row.tag_cesupa === true,
  };
}

function toSessionUser(row: any): SessionUser {
  if (row.tipo_acesso === 'comunidade' && !row.comunidade_acesso_id) throw new Error('Conta sem comunidade vinculada.');
  return { ...toPublicUser(row), email: row.email ?? null, notifEmail: row.notif_email, escopo: row.tipo_acesso === 'comunidade' && row.comunidade_acesso_id ? { tipo: 'comunidade', comunidadeId: row.comunidade_acesso_id } : { tipo: 'interno' } };
}

function hasAdminPowers(row: any): boolean {
  return row.papel === 'admin' || !!row.admin_override;
}

/** Autentica login+senha. Retorna o usuário (com e-mail, sem hash) ou null. */
export const autenticar = createServerFn({ method: 'POST' })
  .validator((d: { login: string; senha: string }) => d)
  .handler(async ({ data: { login, senha } }): Promise<SessionUser | null> => {
    const supabaseAdmin = await getAdmin();
    const { data, error } = await supabaseAdmin
      .from('usuarios')
      .select('*')
      .ilike('login', login.trim())
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data || !verifyPassword(senha, data.senha_hash)) return null;
    if (data.tipo_acesso !== 'interno' && data.tipo_acesso !== 'comunidade') return null;
    if (data.tipo_acesso === 'comunidade' && (!data.comunidade_acesso_id || data.papel !== 'estagiario' || data.admin_override)) return null;
    // Abre a sessão do lado do servidor (cookie httpOnly). O objeto devolvido
    // aqui alimenta a UI, mas quem autoriza escrita é o cookie — ver
    // sessao.server.ts e RN-001.
    const { abrirSessao } = await import('./sessao.server');
    await abrirSessao(data.id);
    return toSessionUser(data);
  });

/** Confirma que login+senha pertencem a um admin (poderes administrativos). */
export const verificarAdmin = createServerFn({ method: 'POST' })
  .validator((d: { login: string; senha: string }) => d)
  .handler(async ({ data: { login, senha } }): Promise<boolean> => {
    const supabaseAdmin = await getAdmin();
    const { data, error } = await supabaseAdmin
      .from('usuarios')
      .select('*')
      .ilike('login', login.trim())
      .maybeSingle();
    if (error) throw new Error(error.message);
    return !!data && verifyPassword(senha, data.senha_hash) && hasAdminPowers(data);
  });

/** Heartbeat de presença — chamado periodicamente pelo cliente enquanto a aba está aberta. */
export const registrarPresenca = createServerFn({ method: 'POST' })
  .validator((d: { login: string }) => d)
  .handler(async (): Promise<void> => {
    const usuario = await (await import('./sessao.server')).exigirSessao();
    const supabaseAdmin = await getAdmin();
    const { error } = await supabaseAdmin
      .from('usuarios')
      .update({ ultimo_acesso: new Date().toISOString() })
      .eq('id', usuario.id);
    if (error) throw new Error(error.message);
  });

/** Lista pública de pessoas (para seleção de responsáveis) — sem dados sensíveis. */
export const listarPessoas = createServerFn({ method: 'GET' }).handler(async (): Promise<PublicUser[]> => {
  const usuario = await (await import('./sessao.server')).exigirSessao();
  const supabaseAdmin = await getAdmin();
  let consulta = supabaseAdmin.from('usuarios').select('*').order('nome_exibicao');
  if (usuario.escopo?.tipo === 'comunidade') {
    if (!usuario.escopo.comunidadeId) throw new Error('Conta sem comunidade vinculada.');
    consulta = consulta.eq('tipo_acesso', 'comunidade').eq('comunidade_acesso_id', usuario.escopo.comunidadeId);
  }
  const { data, error } = await consulta;
  if (error) throw new Error(error.message);
  return (data ?? []).map(toPublicUser);
});

interface AdminAction { actingLogin: string; actingSenha: string }

async function requireAdmin(actingLogin: string, actingSenha: string) {
  const supabaseAdmin = await getAdmin();
  const { data, error } = await supabaseAdmin
    .from('usuarios')
    .select('*')
    .ilike('login', actingLogin.trim())
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || !verifyPassword(actingSenha, data.senha_hash) || !hasAdminPowers(data)) {
    throw new Error('Credenciais administrativas inválidas.');
  }
  return supabaseAdmin;
}

/** Lista completa de usuários (tela de gestão) — só para admins. */
export const listarUsuarios = createServerFn({ method: 'POST' })
  .validator((d: AdminAction) => d)
  .handler(async ({ data: { actingLogin, actingSenha } }): Promise<ManagedUser[]> => {
    const supabaseAdmin = await requireAdmin(actingLogin, actingSenha);
    const { data, error } = await supabaseAdmin.from('usuarios').select('*').order('nome_exibicao');
    if (error) throw new Error(error.message);
    return (data ?? []).map(row => ({
      ...toPublicUser(row), email: row.email ?? null, notifEmail: row.notif_email, criadoEm: row.criado_em,
      tipoAcesso: row.tipo_acesso === 'comunidade' ? 'comunidade' : 'interno', comunidadeAcessoId: row.comunidade_acesso_id ?? null,
    }));
  });

/** Cria um novo usuário — só para admins. */
export const criarUsuario = createServerFn({ method: 'POST' })
  .validator((d: AdminAction & { login: string; senha: string; nomeExibicao: string; role: UserRole; adminOverride?: boolean; email?: string; tagCesupa?: boolean; comunidadeAcessoId?: string }) => d)
  .handler(async ({ data }): Promise<void> => {
    const supabaseAdmin = await requireAdmin(data.actingLogin, data.actingSenha);
    const login = data.login.trim();
    if (!login || !data.senha || !data.nomeExibicao.trim()) throw new Error('Preencha login, senha e nome de exibição.');
    const comunidadeId = data.comunidadeAcessoId?.trim() || null;
    if (comunidadeId) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(comunidadeId)) throw new Error('Comunidade inválida.');
      if (data.role !== 'estagiario' || data.adminOverride || data.tagCesupa) throw new Error('Conta comunitária não pode ter poderes administrativos ou identificação CESUPA.');
      const { data: comunidade, error: erroComunidade } = await supabaseAdmin.from('comunidades').select('id').eq('id', comunidadeId).maybeSingle();
      if (erroComunidade || !comunidade) throw new Error('Comunidade não encontrada.');
    }
    const { data: existing } = await supabaseAdmin.from('usuarios').select('id').ilike('login', login).maybeSingle();
    if (existing) throw new Error('Já existe um usuário com esse login.');
    const { error } = await supabaseAdmin.from('usuarios').insert({
      login, senha_hash: hashPassword(data.senha), nome_exibicao: data.nomeExibicao.trim(),
      papel: data.role, admin_override: !!data.adminOverride, email: data.email?.trim() || null, tag_cesupa: data.tagCesupa === true,
      tipo_acesso: comunidadeId ? 'comunidade' : 'interno', comunidade_acesso_id: comunidadeId,
    });
    if (error) throw new Error(error.message);
  });

/** Atualiza o vínculo de uma conta já comunitária sem alterar contas internas. */
export const vincularComunidadeUsuario = createServerFn({ method: 'POST' })
  .validator((d: AdminAction & { usuarioId: string; comunidadeId: string }) => d)
  .handler(async ({ data }): Promise<void> => {
    const db = await requireAdmin(data.actingLogin, data.actingSenha);
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(data.usuarioId) || !uuid.test(data.comunidadeId)) throw new Error('Conta ou comunidade inválida.');
    const { data: org, error: erroOrg } = await db.from('comunidades').select('id').eq('id', data.comunidadeId).maybeSingle();
    if (erroOrg || !org) throw new Error('Comunidade não encontrada.');
    const { data: conta, error } = await db.from('usuarios').update({ comunidade_acesso_id: data.comunidadeId })
      .eq('id', data.usuarioId).eq('tipo_acesso', 'comunidade').select('id').maybeSingle();
    if (error) throw new Error(error.message);
    if (!conta) throw new Error('Conta comunitária não encontrada.');
  });

/** Atualiza papel/override/e-mail/senha de um usuário existente — só para admins. */
export const atualizarUsuario = createServerFn({ method: 'POST' })
  .validator((d: AdminAction & { alvoLogin: string; role?: UserRole; adminOverride?: boolean; email?: string | null; novaSenha?: string; nomeExibicao?: string; tagCesupa?: boolean }) => d)
  .handler(async ({ data }): Promise<void> => {
    const supabaseAdmin = await requireAdmin(data.actingLogin, data.actingSenha);
    const patch: Record<string, unknown> = {};
    if (data.role !== undefined) patch.papel = data.role;
    if (data.adminOverride !== undefined) patch.admin_override = data.adminOverride;
    if (data.tagCesupa !== undefined) {
      if (typeof data.tagCesupa !== 'boolean') throw new Error('Tag CESUPA inválida.');
      patch.tag_cesupa = data.tagCesupa;
    }
    if (data.email !== undefined) patch.email = data.email?.trim() || null;
    if (data.nomeExibicao !== undefined) patch.nome_exibicao = data.nomeExibicao.trim();
    if (data.novaSenha) patch.senha_hash = hashPassword(data.novaSenha);
    if (Object.keys(patch).length === 0) return;
    const { error } = await supabaseAdmin.from('usuarios').update(patch).ilike('login', data.alvoLogin.trim());
    if (error) throw new Error(error.message);
  });

/** Exclui um usuário — só para admins. Não permite excluir a si mesmo. */
export const excluirUsuario = createServerFn({ method: 'POST' })
  .validator((d: AdminAction & { alvoLogin: string }) => d)
  .handler(async ({ data }): Promise<void> => {
    if (data.alvoLogin.trim().toLowerCase() === data.actingLogin.trim().toLowerCase()) {
      throw new Error('Você não pode excluir seu próprio usuário.');
    }
    const supabaseAdmin = await requireAdmin(data.actingLogin, data.actingSenha);
    const { error } = await supabaseAdmin.from('usuarios').delete().ilike('login', data.alvoLogin.trim());
    if (error) throw new Error(error.message);
  });

/** Atualiza o nome de exibição do próprio usuário logado (exige a senha atual). */
export const atualizarNomeExibicao = createServerFn({ method: 'POST' })
  .validator((d: { login: string; senha: string; novoNome: string }) => d)
  .handler(async ({ data }): Promise<void> => {
    const supabaseAdmin = await getAdmin();
    const { data: user, error: findError } = await supabaseAdmin
      .from('usuarios').select('*').ilike('login', data.login.trim()).maybeSingle();
    if (findError) throw new Error(findError.message);
    if (!user || !verifyPassword(data.senha, user.senha_hash)) throw new Error('Sessão inválida.');
    const novoNome = data.novoNome.trim();
    if (!novoNome) throw new Error('O nome não pode ficar vazio.');
    const { error } = await supabaseAdmin
      .from('usuarios')
      .update({ nome_exibicao: novoNome })
      .eq('id', user.id);
    if (error) throw new Error(error.message);
  });

/** Busca o próprio usuário e confere a senha atual — base comum das trocas self-service abaixo. */
async function findAndVerifySelf(login: string, senha: string) {
  const supabaseAdmin = await getAdmin();
  const { data: user, error } = await supabaseAdmin
    .from('usuarios').select('*').ilike('login', login.trim()).maybeSingle();
  if (error) throw new Error(error.message);
  if (!user || !verifyPassword(senha, user.senha_hash)) throw new Error('Senha incorreta.');
  return { supabaseAdmin, user };
}

/** Altera o login do próprio usuário logado (exige a senha atual). */
export const atualizarLogin = createServerFn({ method: 'POST' })
  .validator((d: { login: string; senha: string; novoLogin: string }) => d)
  .handler(async ({ data }): Promise<void> => {
    const { supabaseAdmin, user } = await findAndVerifySelf(data.login, data.senha);
    const novoLogin = data.novoLogin.trim();
    if (!novoLogin) throw new Error('O login não pode ficar vazio.');
    const { data: existing } = await supabaseAdmin
      .from('usuarios').select('id').ilike('login', novoLogin).neq('id', user.id).maybeSingle();
    if (existing) throw new Error('Já existe um usuário com esse login.');
    const { error } = await supabaseAdmin.from('usuarios').update({ login: novoLogin }).eq('id', user.id);
    if (error) throw new Error(error.message);
  });

/** Altera o e-mail de contato do próprio usuário logado (exige a senha atual). */
export const atualizarEmail = createServerFn({ method: 'POST' })
  .validator((d: { login: string; senha: string; novoEmail: string }) => d)
  .handler(async ({ data }): Promise<void> => {
    const { supabaseAdmin, user } = await findAndVerifySelf(data.login, data.senha);
    const { error } = await supabaseAdmin
      .from('usuarios').update({ email: data.novoEmail.trim() || null }).eq('id', user.id);
    if (error) throw new Error(error.message);
  });

/** Altera a senha do próprio usuário logado (exige a senha atual). */
export const atualizarSenha = createServerFn({ method: 'POST' })
  .validator((d: { login: string; senhaAtual: string; novaSenha: string }) => d)
  .handler(async ({ data }): Promise<void> => {
    const { supabaseAdmin, user } = await findAndVerifySelf(data.login, data.senhaAtual);
    if (!data.novaSenha) throw new Error('Informe a nova senha.');
    const { error } = await supabaseAdmin
      .from('usuarios').update({ senha_hash: hashPassword(data.novaSenha) }).eq('id', user.id);
    if (error) throw new Error(error.message);
  });

const MAX_AVATAR_LENGTH = 250_000;

/** Define/remove a foto de perfil do próprio usuário logado (data URL já redimensionada no cliente). */
export const atualizarAvatar = createServerFn({ method: 'POST' })
  .validator((d: { login: string; senha: string; avatarDataUrl: string | null }) => d)
  .handler(async ({ data }): Promise<void> => {
    const { supabaseAdmin, user } = await findAndVerifySelf(data.login, data.senha);
    if (data.avatarDataUrl && data.avatarDataUrl.length > MAX_AVATAR_LENGTH) {
      throw new Error('Imagem muito grande. Escolha uma foto menor.');
    }
    const { error } = await supabaseAdmin
      .from('usuarios').update({ avatar_data_url: data.avatarDataUrl }).eq('id', user.id);
    if (error) throw new Error(error.message);
  });

/** Lê e-mail e preferência de notificação do próprio usuário logado. */
export const obterPreferenciasNotificacao = createServerFn({ method: 'POST' })
  .validator((d: { login: string; senha: string }) => d)
  .handler(async ({ data }): Promise<{ email: string; notifEmail: boolean } | null> => {
    const supabaseAdmin = await getAdmin();
    const { data: user, error } = await supabaseAdmin
      .from('usuarios').select('*').ilike('login', data.login.trim()).maybeSingle();
    if (error) throw new Error(error.message);
    if (!user || !verifyPassword(data.senha, user.senha_hash)) return null;
    return { email: user.email ?? '', notifEmail: user.notif_email };
  });

/** Salva as preferências de notificação por e-mail do próprio usuário logado. */
export const atualizarPreferenciasNotificacao = createServerFn({ method: 'POST' })
  .validator((d: { login: string; senha: string; email: string; notifEmail: boolean }) => d)
  .handler(async ({ data }): Promise<void> => {
    const supabaseAdmin = await getAdmin();
    const { data: user, error: findError } = await supabaseAdmin
      .from('usuarios').select('*').ilike('login', data.login.trim()).maybeSingle();
    if (findError) throw new Error(findError.message);
    if (!user || !verifyPassword(data.senha, user.senha_hash)) throw new Error('Sessão inválida.');
    const { error } = await supabaseAdmin
      .from('usuarios')
      .update({ email: data.email.trim() || null, notif_email: data.notifEmail })
      .eq('id', user.id);
    if (error) throw new Error(error.message);
  });

/** Registra uma nova solicitação pendente e avisa os admins (in-app fica a cargo do realtime; aqui só o e-mail). */
// ---------------------------------------------------------------------------
// Sessão exposta ao cliente
//
// Vivem aqui, e não em sessao.server.ts, porque o authStore (client) precisa
// chamá-los: importar sessao.server.ts do client arrastaria os helpers de
// cookie do TanStack para o bundle do navegador, o que build e dev recusam.
// O import dentro do handler resolve só no servidor.
// ---------------------------------------------------------------------------

export interface UsuarioSessao {
  id: string;
  login: string;
  displayName: string;
  role: UserRole;
  adminOverride: boolean;
  escopo: import('./lib/acessoComunidade').EscopoUsuario;
}

/**
 * Quem sou eu, segundo o servidor. O authStore usa isto para reidratar a
 * sessão ao abrir a página, em vez de confiar no que está no localStorage — o
 * que está guardado no navegador é conveniência de UI, não prova de identidade.
 */
export const obterSessao = createServerFn({ method: 'GET' }).handler(
  async (): Promise<UsuarioSessao | null> => {
    const { usuarioAtual } = await import('./sessao.server');
    return usuarioAtual();
  },
);

/** Encerra a sessão no servidor e apaga o cookie. */
export const encerrarSessao = createServerFn({ method: 'POST' }).handler(
  async (): Promise<void> => {
    const { fecharSessao } = await import('./sessao.server');
    return fecharSessao();
  },
);
