import { useEffect, useMemo, useRef, useState } from 'react';
import './responsive-tables.css';
import { toast } from 'sonner';
import {
  User, Bell, Users, ChevronRight, Check, LogOut, Mail, Lock, FolderKanban, UserSearch, Search, ArrowLeft, Palette, Sun, Moon,
  UserCog, Trash2, X, Pencil,
} from 'lucide-react';
import { usePeople, ROLE_LABEL, useAuth, PRESENCE_ACTIVE_MS, type UserRole } from '../auth/authStore';
import { listarUsuarios, criarUsuario, atualizarUsuario, excluirUsuario, vincularComunidadeUsuario, type ManagedUser } from '../usuarios.server';
import { useListaOrganizacoes } from './organizacoes/useOrganizacoes';
import { AdminUnlockDialog } from '../auth/AdminUnlockDialog';
import { useAudit } from '../audit/auditStore';
import { useStore } from '../store';
import { useTheme, ACCENT_OPTIONS, ACCENT_LABEL, ACCENT_SWATCH, FONT_SCALE_LABEL, FONT_SCALE_ORDER, type FontScale } from '../theme/themeStore';
import { BotaoNovo } from './BotaoNovo';
import { FormatoProjetoSection } from './plano/FormatoProjetoSection';

const NOTIF_KEY = 'pp-notificacoes-v1';

interface NotifPrefs { deadlines: boolean }
const defaultPrefs: NotifPrefs = { deadlines: false };

const formatTs = (iso: string) => {
  try {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
  } catch { return iso; }
};
const dayOf = (iso: string) => iso.slice(0, 10);

/** Status de presença estilo WhatsApp: "Ativo agora" ou "Inativo desde ...". */
function presenceStatus(ultimoAcesso: string | null): { active: boolean; label: string } {
  if (!ultimoAcesso) return { active: false, label: 'Nunca acessou' };
  const active = Date.now() - new Date(ultimoAcesso).getTime() < PRESENCE_ACTIVE_MS;
  return { active, label: active ? 'Ativo agora' : `Inativo desde ${formatTs(ultimoAcesso)}` };
}

export function ConfiguracoesPage() {
  const { user, isAdmin, signOut, verifyOwnPassword, updateDisplayName, updateLogin, updateEmail } = useAuth();
  const APP_PEOPLE = usePeople();
  const { entries } = useAudit();
  const { projects } = useStore();
  const [activeSection, setActiveSection] = useState('profile');

  const [prefs, setPrefs] = useState<NotifPrefs>(defaultPrefs);
  const [hydrated, setHydrated] = useState(false);
  const [registrosUnlocked, setRegistrosUnlocked] = useState(false);
  const [pwd, setPwd] = useState('');

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(NOTIF_KEY);
      if (raw) setPrefs({ ...defaultPrefs, ...JSON.parse(raw) });
    } catch { /* ignore */ }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try { window.localStorage.setItem(NOTIF_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
  }, [prefs, hydrated]);

  const sections = [
    { id: 'profile', label: 'Perfil', icon: User },
    { id: 'appearance', label: 'Aparência', icon: Palette },
    { id: 'formato', label: 'Formato do projeto', icon: FolderKanban },
    { id: 'notifications', label: 'Notificações', icon: Bell },
    { id: 'team', label: 'Equipe', icon: Users },
    ...(isAdmin ? [{ id: 'usuarios', label: 'Usuários', icon: UserCog }] : []),
    ...(isAdmin ? [{ id: 'registros', label: 'Registros', icon: FolderKanban }] : []),
  ];

  return (
    <div className="flex flex-col lg:flex-row h-full min-h-0 min-w-0 overflow-hidden">
      {/* Left nav */}
      <div className="w-full lg:w-52 border-b lg:border-b-0 lg:border-r flex-shrink-0 py-3 lg:py-6 px-3 flex flex-col" style={{ borderColor: 'var(--border)', background: 'var(--surface-1)' }}>
        <div className="px-3 mb-2 lg:mb-4 hidden lg:block">
          <h1 style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1rem', color: 'var(--ink-1)' }}>
            Configurações
          </h1>
        </div>
        <nav className="flex flex-row lg:flex-col gap-0.5 lg:flex-1 overflow-x-auto lg:overflow-visible">
          {sections.map(s => {
            const Icon = s.icon;
            const isActive = activeSection === s.id;
            return (
              <button
                key={s.id}
                onClick={() => setActiveSection(s.id)}
                className="flex-shrink-0 whitespace-nowrap lg:w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left transition-all"
                style={{
                  background: isActive ? 'var(--brand-soft)' : 'transparent',
                  color: isActive ? 'var(--brand-text)' : 'var(--ink-3)',
                  fontWeight: isActive ? 600 : 400,
                }}
              >
                <Icon size={14} />
                <span style={{ fontSize: '0.825rem' }}>{s.label}</span>
                {isActive && <ChevronRight size={12} className="ml-auto hidden lg:inline-block" />}
              </button>
            );
          })}
        </nav>

        <button
          onClick={() => { signOut(); toast.success('Sessão encerrada.'); }}
          className="hidden lg:flex items-center gap-2 px-3 py-2 rounded-lg text-left transition-all mt-4"
          style={{ color: 'var(--danger)', fontSize: '0.8rem' }}
        >
          <LogOut size={13} /> Sair
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 min-w-0 overflow-y-auto p-4 sm:p-8">
        {activeSection === 'profile' && (
          <div className="max-w-3xl flex flex-col gap-6">
            <div className="flex items-center justify-between">
              <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.125rem', color: 'var(--ink-1)' }}>
                Perfil do Usuário
              </h2>
              <span
                className="px-2.5 py-1 rounded-full text-[11px] font-medium"
                style={user?.role === 'admin' ? { background: 'var(--warning-soft)', color: 'var(--warning-strong-text)' } : { background: 'var(--brand-soft)', color: 'var(--brand-text)' }}
              >
                {ROLE_LABEL[(user?.role ?? 'estagiario') as UserRole]}
              </span>
            </div>

            <div className="flex items-start gap-5 p-5 bg-card rounded-xl border" style={{ borderColor: 'var(--border)' }}>
              <AvatarEditor />
              <div className="flex-1 min-w-0 flex flex-col">
                <ProfileFieldEditor label="Nome de exibição" value={user?.displayName ?? ''} onSave={updateDisplayName} bordered />
                <ProfileFieldEditor label="Login" value={user?.login ?? ''} onSave={updateLogin} bordered />
                <ProfileFieldEditor
                  label="E-mail" value={user?.email ?? ''} inputType="email" placeholder="Nenhum e-mail cadastrado"
                  onSave={updateEmail} bordered
                />
                <SenhaEditor />
              </div>
            </div>
          </div>
        )}

        {activeSection === 'appearance' && <AparenciaSection />}
        {activeSection === 'formato' && <FormatoProjetoSection />}

        {activeSection === 'notifications' && (
          <NotificacoesSection prefs={prefs} setPrefs={setPrefs} />
        )}

        {activeSection === 'usuarios' && isAdmin && <UsuariosSection />}

        {activeSection === 'team' && (
          <div className="max-w-2xl flex flex-col gap-6">
            <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.125rem', color: 'var(--ink-1)' }}>
              Equipe
            </h2>
            <div className="bg-card rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
              <div className="overflow-x-auto">
              <table className="configuracoes-grade w-full table-fixed">
                <thead>
                  <tr style={{ background: 'var(--surface-1)', borderBottom: '1px solid var(--border)' }}>
                    {['Membro', 'Função', ...(isAdmin ? ['Status'] : [])].map(h => (
                      <th key={h} className="px-4 py-2.5 text-left" style={{ fontSize: '0.71rem', fontWeight: 600, color: 'var(--ink-5)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {APP_PEOPLE.map(m => {
                    const { active, label } = presenceStatus(m.ultimoAcesso);
                    return (
                      <tr key={m.login} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold overflow-hidden" style={{ background: 'var(--brand-soft)', color: 'var(--brand-text)' }}>
                              {m.avatarUrl
                                ? <img src={m.avatarUrl} alt="" className="w-full h-full object-cover" />
                                : m.name.split(' ').map(x => x[0]).slice(0, 2).join('')}
                            </div>
                            <div>
                              <div style={{ fontSize: '0.82rem', fontWeight: 500, color: 'var(--ink-1)' }}>{m.name}</div>
                              {isAdmin && <div style={{ fontSize: '0.7rem', color: 'var(--ink-5)' }}>{m.login}</div>}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span style={{ fontSize: '0.78rem', color: 'var(--ink-3)' }}>{ROLE_LABEL[m.role as UserRole]}</span>
                        </td>
                        {isAdmin && (
                          <td className="px-4 py-3">
                            <span
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium"
                              style={active ? { background: 'var(--success-soft)', color: 'var(--success)' } : { background: 'var(--surface-2)', color: 'var(--ink-4)' }}
                            >
                              {active ? <Check size={10} /> : null}
                              {label}
                            </span>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </div>
          </div>
        )}

        {activeSection === 'registros' && isAdmin && (
          registrosUnlocked ? (
            <RegistrosArea projects={projects} entries={entries} />
          ) : (
            <div className="max-w-sm">
              <h2 className="mb-2" style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.125rem', color: 'var(--ink-1)' }}>
                Registros
              </h2>
              <p style={{ fontSize: '0.78rem', color: 'var(--ink-4)', marginBottom: 12 }}>
                Área restrita. Confirme sua senha para acessar os registros de projetos e o acompanhamento individual.
              </p>
              <form
                onSubmit={async e => {
                  e.preventDefault();
                  if (await verifyOwnPassword(pwd)) { setRegistrosUnlocked(true); setPwd(''); }
                  else toast.error('Senha incorreta.');
                }}
                className="bg-card rounded-xl border p-4 flex flex-col gap-3"
                style={{ borderColor: 'var(--border)' }}
              >
                <label className="text-[11px] font-medium flex items-center gap-1.5" style={{ color: 'var(--ink-4)' }}>
                  <Lock size={11} /> Senha do seu login
                </label>
                <input
                  type="password" autoFocus value={pwd} onChange={e => setPwd(e.target.value)}
                  className="px-3 py-2 rounded-lg text-[13px]"
                  style={{ border: '1px solid var(--border)', background: 'var(--surface-1)' }}
                />
                <button type="submit" className="px-4 py-2 rounded-lg text-[13px] font-medium text-white" style={{ background: 'var(--primary)' }}>
                  Acessar registros
                </button>
              </form>
            </div>
          )
        )}
      </div>
    </div>
  );
}

function AparenciaSection() {
  const { mode, accent, fontScale, setMode, setAccent, setFontScale } = useTheme();

  return (
    <div className="max-w-xl flex flex-col gap-6">
      <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.125rem', color: 'var(--ink-1)' }}>
        Aparência
      </h2>

      <div className="bg-card rounded-xl border p-5 flex flex-col gap-4" style={{ borderColor: 'var(--border)' }}>
        <div>
          <div style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--ink-1)' }}>Tema</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--ink-5)', marginTop: 2 }}>Escolha entre o modo claro ou escuro para a plataforma.</div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setMode('light')}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-medium border transition-colors"
            style={{
              borderColor: mode === 'light' ? 'var(--brand)' : 'var(--border)',
              background: mode === 'light' ? 'var(--brand-soft)' : 'transparent',
              color: mode === 'light' ? 'var(--brand-text)' : 'var(--ink-3)',
            }}
          >
            <Sun size={14} /> Claro
          </button>
          <button
            onClick={() => setMode('dark')}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-medium border transition-colors"
            style={{
              borderColor: mode === 'dark' ? 'var(--brand)' : 'var(--border)',
              background: mode === 'dark' ? 'var(--brand-soft)' : 'transparent',
              color: mode === 'dark' ? 'var(--brand-text)' : 'var(--ink-3)',
            }}
          >
            <Moon size={14} /> Escuro
          </button>
        </div>
      </div>

      <div className="bg-card rounded-xl border p-5 flex flex-col gap-4" style={{ borderColor: 'var(--border)' }}>
        <div>
          <div style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--ink-1)' }}>Cor de destaque</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--ink-5)', marginTop: 2 }}>
            A plataforma utiliza a paleta institucional CRIA: azul nas ações principais e na navegação.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4" role="group" aria-label="Cor de destaque">
          {ACCENT_OPTIONS.map(a => {
            const isActive = accent === a;
            return (
              <button
                key={a}
                type="button"
                onClick={() => setAccent(a)}
                aria-label={ACCENT_LABEL[a]}
                aria-pressed={isActive}
                title={ACCENT_LABEL[a]}
                className="flex min-h-11 min-w-11 flex-col items-center gap-1.5 rounded focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
              >
                <span
                  className="rounded-full flex items-center justify-center transition-transform"
                  style={{
                    width: 34, height: 34, background: ACCENT_SWATCH[a],
                    outline: isActive ? `2px solid ${ACCENT_SWATCH[a]}` : 'none',
                    outlineOffset: 2,
                    transform: isActive ? 'scale(1.05)' : 'scale(1)',
                  }}
                >
                  {isActive && <Check size={15} color="var(--primary-foreground)" />}
                </span>
                <span style={{ fontSize: '0.68rem', color: isActive ? 'var(--ink-1)' : 'var(--ink-5)', fontWeight: isActive ? 600 : 400 }}>
                  {ACCENT_LABEL[a]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="bg-card rounded-xl border p-5 flex flex-col gap-4" style={{ borderColor: 'var(--border)' }}>
        <div>
          <div style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--ink-1)' }}>Tamanho do texto</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--ink-5)', marginTop: 2 }}>
            Ajusta o tamanho do texto em toda a plataforma, sem mudar o tamanho de botões, ícones e cards.
          </div>
        </div>
        <div className="flex items-center gap-2">
          {FONT_SCALE_ORDER.map(f => (
            <button
              key={f}
              onClick={() => setFontScale(f)}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg text-[13px] font-medium border transition-colors"
              style={{
                borderColor: fontScale === f ? 'var(--brand)' : 'var(--border)',
                background: fontScale === f ? 'var(--brand-soft)' : 'transparent',
                color: fontScale === f ? 'var(--brand-text)' : 'var(--ink-3)',
              }}
            >
              <span style={{ fontSize: FONT_SIZE_PREVIEW[f] }}>A</span>
              {FONT_SCALE_LABEL[f]}
            </button>
          ))}
        </div>
      </div>

      <p style={{ fontSize: '0.72rem', color: 'var(--ink-5)' }}>
        As preferências de aparência ficam salvas neste dispositivo.
      </p>
    </div>
  );
}

const FONT_SIZE_PREVIEW: Record<FontScale, string> = { sm: '0.75rem', md: '0.9rem', lg: '1.05rem', xl: '1.2rem' };

/** Editor inline genérico de um campo de identidade (nome, login, e-mail…): mostra o valor, e ao
 * salvar exige a senha atual antes de chamar onSave. */
function ProfileFieldEditor({ label, value, placeholder, inputType = 'text', bordered, onSave }: {
  label: string;
  value: string;
  placeholder?: string;
  inputType?: string;
  bordered?: boolean;
  onSave: (password: string, newValue: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(value);
  const [pwd, setPwd] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [saving, setSaving] = useState(false);

  const startEdit = () => { setVal(value); setEditing(true); };
  const cancel = () => { setEditing(false); setShowPwd(false); setPwd(''); };

  const startSave = () => {
    if (!val.trim()) { toast.error(`Preencha o campo "${label}".`); return; }
    if (val.trim() === value) { setEditing(false); return; }
    setShowPwd(true);
  };

  const confirmSave = async () => {
    if (!pwd) return;
    setSaving(true);
    try {
      const ok = await onSave(pwd, val.trim());
      if (ok) { toast.success(`${label} atualizado.`); cancel(); }
      else toast.error('Senha incorreta.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-center justify-between gap-3 py-2.5" style={bordered ? { borderBottom: '1px solid var(--border)' } : undefined}>
      <div className="flex-1 min-w-0">
        <div style={{ fontSize: '0.68rem', fontWeight: 600, color: 'var(--ink-4)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</div>
        {!editing ? (
          <div style={{ fontSize: '0.85rem', color: value ? 'var(--ink-1)' : 'var(--ink-5)', marginTop: 2 }}>
            {value || placeholder || 'Não definido'}
          </div>
        ) : (
          <div className="flex flex-col gap-2 mt-1.5 max-w-xs">
            <input
              type={inputType} autoFocus value={val} onChange={e => setVal(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && !showPwd && startSave()}
              className="px-2.5 py-1.5 rounded-lg text-[13px]"
              style={{ border: '1px solid var(--border)', background: 'var(--surface-1)' }}
            />
            {!showPwd ? (
              <div className="flex items-center gap-2">
                <button onClick={startSave} className="px-3 py-1.5 rounded-lg text-[12px] font-medium text-white" style={{ background: 'var(--primary)' }}>Salvar</button>
                <button onClick={cancel} className="px-3 py-1.5 rounded-lg text-[12px]" style={{ color: 'var(--ink-4)' }}>Cancelar</button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <input
                  type="password" autoFocus placeholder="Confirme sua senha" value={pwd} onChange={e => setPwd(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && confirmSave()}
                  className="flex-1 px-2.5 py-1.5 rounded-lg text-[13px]"
                  style={{ border: '1px solid var(--border)', background: 'var(--surface-1)' }}
                />
                <button onClick={confirmSave} disabled={saving} className="px-3 py-1.5 rounded-lg text-[12px] font-medium text-white disabled:opacity-60" style={{ background: 'var(--primary)' }}>
                  {saving ? 'Salvando…' : 'Confirmar'}
                </button>
                <button onClick={cancel} className="px-1.5 py-1.5 rounded-lg" style={{ color: 'var(--ink-4)' }}><X size={13} /></button>
              </div>
            )}
          </div>
        )}
      </div>
      {!editing && (
        <button onClick={startEdit} className="p-1.5 rounded hover:bg-accent flex-shrink-0" title={`Alterar ${label.toLowerCase()}`}>
          <Pencil size={12} color="var(--ink-4)" />
        </button>
      )}
    </div>
  );
}

function SenhaEditor() {
  const { updatePassword } = useAuth();
  const [editing, setEditing] = useState(false);
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [saving, setSaving] = useState(false);

  const cancel = () => { setEditing(false); setAtual(''); setNova(''); };

  const submit = async () => {
    if (!atual || !nova) { toast.error('Preencha a senha atual e a nova senha.'); return; }
    setSaving(true);
    try {
      const ok = await updatePassword(atual, nova);
      if (ok) { toast.success('Senha atualizada.'); cancel(); }
      else toast.error('Senha atual incorreta.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="flex-1 min-w-0">
        <div style={{ fontSize: '0.68rem', fontWeight: 600, color: 'var(--ink-4)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Senha</div>
        {!editing ? (
          <div style={{ fontSize: '0.85rem', color: 'var(--ink-1)', marginTop: 2 }}>••••••••</div>
        ) : (
          <div className="flex flex-col gap-2 mt-1.5 max-w-xs">
            <input
              type="password" autoFocus placeholder="Senha atual" value={atual} onChange={e => setAtual(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg text-[13px]"
              style={{ border: '1px solid var(--border)', background: 'var(--surface-1)' }}
            />
            <input
              type="password" placeholder="Nova senha" value={nova} onChange={e => setNova(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && submit()}
              className="px-2.5 py-1.5 rounded-lg text-[13px]"
              style={{ border: '1px solid var(--border)', background: 'var(--surface-1)' }}
            />
            <div className="flex items-center gap-2">
              <button onClick={submit} disabled={saving} className="px-3 py-1.5 rounded-lg text-[12px] font-medium text-white disabled:opacity-60" style={{ background: 'var(--primary)' }}>
                {saving ? 'Salvando…' : 'Salvar'}
              </button>
              <button onClick={cancel} className="px-3 py-1.5 rounded-lg text-[12px]" style={{ color: 'var(--ink-4)' }}>Cancelar</button>
            </div>
          </div>
        )}
      </div>
      {!editing && (
        <button onClick={() => setEditing(true)} className="p-1.5 rounded hover:bg-accent flex-shrink-0" title="Alterar senha">
          <Pencil size={12} color="var(--ink-4)" />
        </button>
      )}
    </div>
  );
}

/** Redimensiona/comprime a imagem no cliente antes de mandar pro servidor (sem bucket de Storage). */
function resizeImageToDataUrl(file: File, maxSize = 200, quality = 0.85): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      URL.revokeObjectURL(url);
      if (!ctx) { reject(new Error('Canvas não suportado.')); return; }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não foi possível ler a imagem.')); };
    img.src = url;
  });
}

function AvatarEditor() {
  const { user, updateAvatar } = useAuth();
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState(false);
  const [pwd, setPwd] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const initials = (user?.displayName ?? user?.login ?? '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || 'US';
  const shown = pendingRemove ? null : pendingImage ?? user?.avatarUrl ?? null;

  const cancel = () => { setPendingImage(null); setPendingRemove(false); setShowPwd(false); setPwd(''); };

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast.error('Escolha um arquivo de imagem.'); return; }
    try {
      setPendingImage(await resizeImageToDataUrl(file));
      setPendingRemove(false);
      setShowPwd(true);
    } catch {
      toast.error('Não foi possível processar a imagem.');
    }
  };

  const startRemove = () => { setPendingImage(null); setPendingRemove(true); setShowPwd(true); };

  const confirm = async () => {
    if (!pwd) return;
    setSaving(true);
    try {
      const ok = await updateAvatar(pwd, pendingRemove ? null : pendingImage);
      if (ok) { toast.success(pendingRemove ? 'Foto removida.' : 'Foto atualizada.'); cancel(); }
      else toast.error('Senha incorreta.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
      <div className="relative">
        <div
          className="w-16 h-16 rounded-full flex items-center justify-center text-xl font-bold overflow-hidden"
          style={{ background: 'var(--primary)', color: 'var(--primary-foreground)', fontFamily: 'var(--font-heading)' }}
        >
          {shown ? <img src={shown} alt="" className="w-full h-full object-cover" /> : initials}
        </div>
        <button
          onClick={() => fileRef.current?.click()}
          className="absolute -bottom-1 -right-1 p-1.5 rounded-full text-white"
          style={{ background: 'var(--primary)', border: '2px solid var(--card)' }}
          title="Alterar foto"
        >
          <Pencil size={10} />
        </button>
      </div>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPickFile} />
      {user?.avatarUrl && !showPwd && (
        <button onClick={startRemove} className="inline-flex items-center gap-1" style={{ fontSize: '0.68rem', color: 'var(--danger)' }}><Trash2 size={11} /> Remover foto</button>
      )}
      {showPwd && (
        <div className="flex items-center gap-1.5 mt-0.5">
          <input
            type="password" autoFocus placeholder="Senha" value={pwd} onChange={e => setPwd(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && confirm()}
            className="w-20 px-2 py-1 rounded-md text-[11px]"
            style={{ border: '1px solid var(--border)', background: 'var(--surface-1)' }}
          />
          <button onClick={confirm} disabled={saving} className="px-2 py-1 rounded-md text-[11px] font-medium text-white disabled:opacity-60" style={{ background: 'var(--primary)' }}>
            OK
          </button>
          <button onClick={cancel} className="p-1 rounded-md" style={{ color: 'var(--ink-4)' }}><X size={12} /></button>
        </div>
      )}
    </div>
  );
}

/* ============================================================
   NOTIFICAÇÕES POR E-MAIL
   ============================================================ */

function NotificacoesSection({ prefs, setPrefs }: { prefs: NotifPrefs; setPrefs: (p: NotifPrefs | ((p: NotifPrefs) => NotifPrefs)) => void }) {
  const { user, updateNotificationPrefs } = useAuth();
  const [emailOn, setEmailOn] = useState(user?.notifEmail ?? false);
  const [address, setAddress] = useState(user?.email ?? '');
  const [pwd, setPwd] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [saving, setSaving] = useState(false);

  const startSave = () => {
    if (emailOn && !address.trim()) { toast.error('Informe um e-mail para ativar os avisos.'); return; }
    setShowPwd(true);
  };

  const confirmSave = async () => {
    if (!pwd) return;
    setSaving(true);
    try {
      const ok = await updateNotificationPrefs(pwd, address, emailOn);
      if (ok) { toast.success('Preferências salvas.'); setShowPwd(false); setPwd(''); }
      else toast.error('Senha incorreta.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-xl flex flex-col gap-6">
      <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.125rem', color: 'var(--ink-1)' }}>
        Notificações
      </h2>

      <div className="bg-card rounded-xl border p-5 flex flex-col gap-4" style={{ borderColor: 'var(--border)' }}>
        <Toggle
          label="Notificações por e-mail"
          desc="Avisa por e-mail quando uma solicitação sua for aprovada/recusada (ou, se você for administrador, quando alguém enviar uma nova solicitação)."
          on={emailOn}
          onChange={v => setEmailOn(v)}
        />
        {emailOn && (
          <div className="pl-1">
            <label className="text-[11px] font-medium flex items-center gap-1.5 mb-1" style={{ color: 'var(--ink-4)' }}>
              <Mail size={11} /> E-mail para envio
            </label>
            <input
              type="email"
              value={address}
              onChange={e => setAddress(e.target.value)}
              placeholder="nome@dominio.com"
              className="w-full px-3 py-2 rounded-lg text-[13px]"
              style={{ border: '1px solid var(--border)', background: 'var(--surface-1)' }}
            />
          </div>
        )}

        <div className="border-t pt-4" style={{ borderColor: 'var(--border)' }}>
          <Toggle
            label="Alerta de prazos"
            desc="No mesmo e-mail: aviso quando a atividade passa da metade do prazo e quando ultrapassa o prazo final."
            on={prefs.deadlines}
            disabled={!emailOn}
            onChange={v => setPrefs(p => ({ ...p, deadlines: v }))}
          />
          {!emailOn && (
            <p style={{ fontSize: '0.7rem', color: 'var(--ink-5)', marginTop: 6 }}>
              Disponível apenas com as notificações por e-mail ligadas. (Este alerta específico ainda depende de uma rotina agendada — chega quando ela estiver configurada.)
            </p>
          )}
        </div>

        {!showPwd ? (
          <button onClick={startSave} className="self-start px-4 py-2 rounded-lg text-[13px] font-medium text-white" style={{ background: 'var(--primary)' }}>
            Salvar preferências
          </button>
        ) : (
          <div className="flex flex-col gap-2 pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
            <label className="text-[11px] font-medium flex items-center gap-1.5" style={{ color: 'var(--ink-4)' }}>
              <Lock size={11} /> Confirme sua senha para salvar
            </label>
            <div className="flex items-center gap-2">
              <input
                type="password" autoFocus value={pwd} onChange={e => setPwd(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && confirmSave()}
                className="flex-1 px-3 py-2 rounded-lg text-[13px]"
                style={{ border: '1px solid var(--border)', background: 'var(--surface-1)' }}
              />
              <button onClick={confirmSave} disabled={saving} className="px-3 py-2 rounded-lg text-[13px] font-medium text-white disabled:opacity-60" style={{ background: 'var(--primary)' }}>
                {saving ? 'Salvando…' : 'Confirmar'}
              </button>
              <button onClick={() => { setShowPwd(false); setPwd(''); }} className="px-2 py-2 rounded-lg" style={{ color: 'var(--ink-4)' }}><X size={14} /></button>
            </div>
          </div>
        )}
      </div>

      <p style={{ fontSize: '0.72rem', color: 'var(--ink-5)' }}>
        O e-mail e a preferência ficam salvos na sua conta (não só neste dispositivo).
      </p>
    </div>
  );
}

/* ============================================================
   USUÁRIOS E PAPÉIS (admin)
   ============================================================ */

const ROLE_OPTIONS: UserRole[] = ['admin', 'estagiario', 'visualizador'];

function UsuariosSection() {
  const { refreshPeople } = useAuth();
  const { data: organizacoes = [] } = useListaOrganizacoes();
  const [rows, setRows] = useState<ManagedUser[] | null>(null);
  const [unlock, setUnlock] = useState<{ login: string; senha: string } | null>(null);
  const [dialogOpen, setDialogOpen] = useState(true);
  const [showNew, setShowNew] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [colunasUsuarios, setColunasUsuarios] = useState<'acesso' | 'contato'>('acesso');

  const load = async (login: string, senha: string) => {
    try {
      setRows(await listarUsuarios({ data: { actingLogin: login, actingSenha: senha } }));
      setUnlock({ login, senha });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível carregar os usuários.');
    }
  };

  const run = async (action: (creds: { actingLogin: string; actingSenha: string }) => Promise<void>, successMsg: string) => {
    if (!unlock) return;
    try {
      await action({ actingLogin: unlock.login, actingSenha: unlock.senha });
      toast.success(successMsg);
      await load(unlock.login, unlock.senha);
      refreshPeople();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível concluir.');
    }
  };

  if (!unlock) {
    return (
      <div className="max-w-sm">
        <h2 className="mb-2" style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.125rem', color: 'var(--ink-1)' }}>
          Usuários
        </h2>
        <p style={{ fontSize: '0.78rem', color: 'var(--ink-4)', marginBottom: 12 }}>
          Área restrita. Confirme sua senha de administrador para gerenciar contas e papéis (admin / estagiário / visualizador).
        </p>
        {dialogOpen ? (
          <AdminUnlockDialog
            title="Gerenciar usuários"
            description="Confirme suas credenciais de administrador para ver e editar contas."
            onSuccess={(login, senha) => load(login, senha)}
            onClose={() => setDialogOpen(false)}
          />
        ) : (
          <button onClick={() => setDialogOpen(true)} className="px-4 py-2 rounded-lg text-[13px] font-medium text-white" style={{ background: 'var(--primary)' }}>
            Tentar de novo
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-4xl flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.125rem', color: 'var(--ink-1)' }}>Usuários</h2>
          <p style={{ fontSize: '0.78rem', color: 'var(--ink-4)', marginTop: 2 }}>
            Administradores têm poder total (edição e aprovação em tudo). Estagiários podem ter poderes de admin ativados individualmente.
          </p>
        </div>
        <BotaoNovo onClick={() => setShowNew(true)}>Novo usuário</BotaoNovo>
      </div>

      <div className="bg-card rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <label className="inline-flex items-center gap-2 px-3 py-2 text-xs">Colunas da tabela <select value={colunasUsuarios} onChange={e => setColunasUsuarios(e.target.value as typeof colunasUsuarios)} className="rounded border bg-card px-2 py-1.5"><option value="acesso">Acesso</option><option value="contato">Contato</option></select></label>
        <div className="min-w-0">
        <table className="configuracoes-grade w-full table-fixed">
          <thead>
            <tr style={{ background: 'var(--surface-1)', borderBottom: '1px solid var(--border)' }}>
              {(colunasUsuarios === 'acesso' ? ['Nome', 'Login', 'Papel', 'Admin total', 'CESUPA', 'Ações'] : ['Nome', 'E-mail', 'Ações']).map(h => (
                <th key={h} className="px-4 py-2.5 text-left" style={{ fontSize: '0.71rem', fontWeight: 600, color: 'var(--ink-5)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(rows ?? []).map(r => (
              <tr key={r.login} style={{ borderBottom: '1px solid var(--border)' }}>
                <td className="px-4 py-2.5" style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--ink-1)' }}>{r.displayName}{r.tagCesupa && <span className="ml-2 rounded bg-primary/10 px-1.5 py-0.5 text-xs">CESUPA</span>}</td>
                {colunasUsuarios === 'acesso' && <><td className="px-4 py-2.5" style={{ fontSize: '0.75rem', color: 'var(--ink-4)', fontFamily: 'var(--font-mono)' }}>{r.login}</td>
                <td className="px-4 py-2.5">
                  <select
                    value={r.role} disabled={r.tipoAcesso === 'comunidade'}
                    onChange={e => run(creds => atualizarUsuario({ data: { ...creds, alvoLogin: r.login, role: e.target.value as UserRole } }), 'Papel atualizado.')}
                    className="px-2 py-1 rounded-md text-[12px]"
                    style={{ border: '1px solid var(--border)', background: 'var(--surface-0)' }}
                  >
                    {ROLE_OPTIONS.map(o => <option key={o} value={o}>{ROLE_LABEL[o]}</option>)}
                  </select>
                </td>
                <td className="px-4 py-2.5">
                  <input
                    type="checkbox" checked={r.adminOverride} disabled={r.tipoAcesso === 'comunidade'}
                    onChange={e => run(creds => atualizarUsuario({ data: { ...creds, alvoLogin: r.login, adminOverride: e.target.checked } }), 'Atualizado.')}
                  />
                </td>
                <td className="px-4 py-2.5"><input type="checkbox" aria-label={`Identificar ${r.displayName} como CESUPA`} checked={!!r.tagCesupa} disabled={r.tipoAcesso === 'comunidade'} onChange={e => run(creds => atualizarUsuario({ data: { ...creds, alvoLogin: r.login, tagCesupa: e.target.checked } }), 'Identificação atualizada.')} />{r.tipoAcesso === 'comunidade' && <label className="mt-2 block text-xs">Comunidade<select className="w-full rounded border bg-card p-1" value={r.comunidadeAcessoId ?? ''} onChange={e => r.id && run(creds => vincularComunidadeUsuario({ data: { ...creds, usuarioId: r.id!, comunidadeId: e.target.value } }), 'Vínculo atualizado.')}><option value="" disabled>Selecione</option>{organizacoes.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}</select></label>}</td></>}
                {colunasUsuarios === 'contato' && <td className="px-4 py-2.5" style={{ fontSize: '0.75rem', color: 'var(--ink-4)' }}>{r.email ?? '—'}</td>}
                <td className="px-4 py-2.5 text-right">
                  {r.login.toLowerCase() !== unlock.login.toLowerCase() && (
                    confirmDelete === r.login ? (
                      <span className="flex items-center gap-1.5 justify-end">
                        <button
                          onClick={() => { run(creds => excluirUsuario({ data: { ...creds, alvoLogin: r.login } }), 'Usuário excluído.'); setConfirmDelete(null); }}
                          className="px-2 py-1 rounded text-[11px] font-medium text-white" style={{ background: 'var(--danger)' }}
                        >Confirmar</button>
                        <button onClick={() => setConfirmDelete(null)} className="px-2 py-1 rounded text-[11px]" style={{ color: 'var(--ink-4)' }}>Cancelar</button>
                      </span>
                    ) : (
                      <button onClick={() => setConfirmDelete(r.login)} className="p-1.5 rounded hover:bg-accent" title="Excluir">
                        <Trash2 size={13} color="var(--danger)" />
                      </button>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {showNew && (
        <NovoUsuarioModal
          onClose={() => setShowNew(false)}
          organizacoes={organizacoes}
          onCreate={async (data) => {
            try {
              await criarUsuario({ data: { actingLogin: unlock.login, actingSenha: unlock.senha, ...data } });
              toast.success('Usuário criado.');
              await load(unlock.login, unlock.senha);
              refreshPeople();
              setShowNew(false);
            } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível criar o usuário.'); }
          }}
        />
      )}
    </div>
  );
}

function NovoUsuarioModal({ onClose, onCreate, organizacoes }: {
  onClose: () => void;
  organizacoes: { id: string; nome: string }[];
  onCreate: (d: { login: string; senha: string; nomeExibicao: string; role: UserRole; adminOverride?: boolean; email?: string; tagCesupa?: boolean; comunidadeAcessoId?: string }) => Promise<void>;
}) {
  const [login, setLogin] = useState('');
  const [senha, setSenha] = useState('');
  const [nome, setNome] = useState('');
  const [role, setRole] = useState<UserRole>('estagiario');
  const [email, setEmail] = useState('');
  const [tagCesupa, setTagCesupa] = useState(false);
  const [saving, setSaving] = useState(false);
  const [comunitario, setComunitario] = useState(false);
  const [comunidadeId, setComunidadeId] = useState('');

  const submit = async () => {
    if (!login.trim() || !senha.trim() || !nome.trim()) { toast.error('Preencha login, senha e nome.'); return; }
    if (comunitario && !comunidadeId) { toast.error('Selecione a comunidade.'); return; }
    setSaving(true);
    try { await onCreate({ login, senha, nomeExibicao: nome, role: comunitario ? 'estagiario' : role, email: email || undefined, tagCesupa: comunitario ? false : tagCesupa, comunidadeAcessoId: comunitario ? comunidadeId : undefined }); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6" style={{ background: 'rgba(15, 23, 42, 0.5)' }} onClick={onClose}>
      <div className="w-full max-w-sm bg-card rounded-2xl border p-6 flex flex-col gap-3" style={{ borderColor: 'var(--border)' }} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <h3 style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '0.95rem', color: 'var(--ink-1)' }}>Novo usuário</h3>
          <button onClick={onClose}><X size={16} color="var(--ink-4)" /></button>
        </div>
        <Field label="Nome de exibição"><input className="ci2" value={nome} onChange={e => setNome(e.target.value)} /></Field>
        <Field label="Login"><input className="ci2" value={login} onChange={e => setLogin(e.target.value)} /></Field>
        <Field label="Senha"><input className="ci2" type="password" value={senha} onChange={e => setSenha(e.target.value)} /></Field>
        <Field label="E-mail (opcional, para notificações)"><input className="ci2" type="email" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={comunitario} onChange={e => setComunitario(e.target.checked)} /> Conta de comunidade</label>
        {comunitario && <Field label="Comunidade"><select className="ci2" value={comunidadeId} onChange={e => setComunidadeId(e.target.value)}><option value="">Selecione</option>{organizacoes.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}</select></Field>}
        {!comunitario && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={tagCesupa} onChange={e => setTagCesupa(e.target.checked)} /> Identificar como CESUPA</label>}
        <Field label="Papel">
          <select className="ci2" value={comunitario ? 'estagiario' : role} disabled={comunitario} onChange={e => setRole(e.target.value as UserRole)}>
            {ROLE_OPTIONS.map(o => <option key={o} value={o}>{ROLE_LABEL[o]}</option>)}
          </select>
        </Field>
        <button onClick={submit} disabled={saving} className="mt-2 px-4 py-2 rounded-lg text-[13px] font-medium text-white disabled:opacity-60" style={{ background: 'var(--primary)' }}>
          {saving ? 'Criando…' : 'Criar usuário'}
        </button>
        <style>{`.ci2{border:1px solid var(--border);border-radius:8px;padding:8px 12px;font-size:13px;outline:none;width:100%;background:var(--surface-1);color:var(--ink-1)}`}</style>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--ink-4)' }}>{label}</span>
      {children}
    </label>
  );
}

function Toggle({ label, desc, on, onChange, disabled }: {
  label: string; desc: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <div style={{ fontSize: '0.85rem', fontWeight: 500, color: disabled ? 'var(--ink-5)' : 'var(--ink-1)' }}>{label}</div>
        <div style={{ fontSize: '0.75rem', color: 'var(--ink-5)', marginTop: 2, lineHeight: 1.5 }}>{desc}</div>
      </div>
      <button
        disabled={disabled}
        onClick={() => onChange(!on)}
        style={{ background: on ? 'var(--brand)' : 'var(--line-2)', width: 40, height: 22, borderRadius: 999, padding: 2, opacity: disabled ? 0.5 : 1, flexShrink: 0 }}
      >
        <span className="block w-4 h-4 rounded-full bg-card transition-transform" style={{ transform: on ? 'translateX(18px)' : 'translateX(0)' }} />
      </button>
    </div>
  );
}

/* ============================================================
   REGISTROS
   ============================================================ */

type RegistrosView = 'menu' | 'projetos' | 'individual';

function RegistrosArea({ projects, entries }: {
  projects: ReturnType<typeof useStore>['projects'];
  entries: ReturnType<typeof useAudit>['entries'];
}) {
  const [view, setView] = useState<RegistrosView>('menu');
  const [projectId, setProjectId] = useState<number | null>(null);

  if (view === 'menu') {
    return (
      <div className="max-w-3xl flex flex-col gap-5">
        <div>
          <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.125rem', color: 'var(--ink-1)' }}>Registros</h2>
          <p style={{ fontSize: '0.78rem', color: 'var(--ink-4)', marginTop: 2 }}>
            Todo o histórico de alterações do sistema fica concentrado aqui. A cada 7 dias os registros são consolidados e enviados por e-mail aos administradores.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button onClick={() => setView('projetos')} className="bg-card rounded-xl border p-5 text-left hover:shadow-md transition-all" style={{ borderColor: 'var(--border)' }}>
            <FolderKanban size={20} color="var(--brand)" />
            <div className="mt-2" style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--ink-1)' }}>Registro de projetos</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--ink-4)' }}>Metas, financeiro, cronograma e contatos de cada um dos {projects.length} projetos.</div>
          </button>
          <button onClick={() => setView('individual')} className="bg-card rounded-xl border p-5 text-left hover:shadow-md transition-all" style={{ borderColor: 'var(--border)' }}>
            <UserSearch size={20} color="var(--info)" />
            <div className="mt-2" style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--ink-1)' }}>Acompanhamento individual</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--ink-4)' }}>O que cada estagiário ou visualizador fez em um dia específico.</div>
          </button>
        </div>
      </div>
    );
  }

  if (view === 'projetos') {
    if (projectId == null) {
      return (
        <div className="max-w-4xl flex flex-col gap-4">
          <Back onClick={() => setView('menu')} label="Registro de projetos" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {projects.map(p => (
              <button key={p.id} onClick={() => setProjectId(p.id)} className="bg-card rounded-xl border p-4 text-left hover:shadow-md transition-all" style={{ borderColor: 'var(--border)' }}>
                <div className="flex items-center gap-2 mb-1">
                  {p.org && <span className="px-2 py-0.5 rounded-md text-[10px] font-bold" style={{ background: 'var(--brand-soft)', color: 'var(--brand-text)' }}>{p.org}</span>}
                  <span style={{ fontSize: '0.68rem', color: 'var(--ink-5)', fontFamily: 'var(--font-mono)' }}>{p.code}</span>
                </div>
                <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--ink-1)' }}>{p.name}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--ink-4)' }}>
                  {(p.metaLog ?? []).length} alterações registradas
                </div>
              </button>
            ))}
          </div>
        </div>
      );
    }
    const p = projects.find(x => x.id === projectId);
    if (!p) return null;
    return <RegistroProjeto project={p} entries={entries} onBack={() => setProjectId(null)} />;
  }

  return <AcompanhamentoIndividual entries={entries} projects={projects} onBack={() => setView('menu')} />;
}

function Back({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <button onClick={onClick} className="flex items-center gap-1 text-[12px]" style={{ color: 'var(--ink-4)' }}>
        <ArrowLeft size={13} /> Voltar
      </button>
      <span style={{ color: 'var(--line-2)' }}>·</span>
      <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.05rem', color: 'var(--ink-1)' }}>{label}</h2>
    </div>
  );
}

function RegistroProjeto({ project, entries, onBack }: {
  project: ReturnType<typeof useStore>['projects'][number];
  entries: ReturnType<typeof useAudit>['entries'];
  onBack: () => void;
}) {
  const [q, setQ] = useState('');
  const [day, setDay] = useState('');

  const rows = useMemo(() => {
    const fromLog = (project.metaLog ?? []).map(l => ({
      id: `log-${l.id}`,
      date: l.date,
      author: l.author,
      area: l.entity,
      action: l.action,
      detail: `${l.targetPath}${l.field ? ` · ${l.field}` : ''}${l.from || l.to ? ` — ${l.from || '—'} → ${l.to || '—'}` : ''}`,
    }));
    const fromAudit = entries
      .filter(e => e.projectId === project.id && e.kind === 'alteracao')
      .map(e => ({ id: e.id, date: e.timestamp, author: e.userLogin, area: e.area, action: e.action, detail: e.detail ?? '—' }));
    return [...fromLog, ...fromAudit]
      .filter(r => !day || dayOf(r.date) === day)
      .filter(r => {
        const s = q.trim().toLowerCase();
        return !s || `${r.author} ${r.area} ${r.action} ${r.detail}`.toLowerCase().includes(s);
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [project, entries, q, day]);

  return (
    <div className="max-w-5xl flex flex-col gap-4">
      <Back onClick={onBack} label={`${project.org ? `${project.org} · ` : ''}${project.name}`} />

      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg border bg-card flex-1 min-w-[220px]" style={{ borderColor: 'var(--border)' }}>
          <Search size={14} color="var(--ink-5)" />
          <input className="flex-1 outline-none text-[13px] bg-transparent" placeholder="Buscar por responsável, área ou alteração…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <input type="date" value={day} onChange={e => setDay(e.target.value)} className="px-3 py-2 rounded-lg border text-[13px]" style={{ borderColor: 'var(--border)', background: 'var(--surface-0)' }} />
        {(q || day) && (
          <button onClick={() => { setQ(''); setDay(''); }} className="px-3 py-2 rounded-lg border text-[12px]" style={{ borderColor: 'var(--border)', color: 'var(--ink-3)' }}>Limpar</button>
        )}
      </div>

      <div className="bg-card rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <div className="overflow-x-auto">
        <table className="configuracoes-grade w-full table-fixed">
          <thead>
            <tr style={{ background: 'var(--surface-1)' }}>
              {['Data e hora', 'Login', 'Área', 'Ação', 'Alteração'].map(h => (
                <th key={h} className="px-4 py-2 text-left" style={{ fontSize: '0.67rem', fontWeight: 700, color: 'var(--ink-5)', textTransform: 'uppercase', letterSpacing: '0.04em', borderBottom: '1px solid var(--border)' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={5} className="py-10 text-center" style={{ fontSize: '0.8rem', color: 'var(--ink-5)' }}>Nenhum registro encontrado.</td></tr>
            ) : rows.map(r => (
              <tr key={r.id} style={{ borderBottom: '1px solid var(--border)' }}>
                <td className="px-4 py-2" style={{ fontSize: '0.73rem', fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>{formatTs(r.date)}</td>
                <td className="px-4 py-2" style={{ fontSize: '0.76rem', fontWeight: 500, color: 'var(--ink-1)' }}>{r.author}</td>
                <td className="px-4 py-2" style={{ fontSize: '0.75rem', color: 'var(--ink-3)' }}>{r.area}</td>
                <td className="px-4 py-2" style={{ fontSize: '0.75rem', color: 'var(--ink-3)' }}>{r.action}</td>
                <td className="px-4 py-2" style={{ fontSize: '0.74rem', color: 'var(--ink-4)' }}>{r.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}

function AcompanhamentoIndividual({ entries, projects, onBack }: {
  entries: ReturnType<typeof useAudit>['entries'];
  projects: ReturnType<typeof useStore>['projects'];
  onBack: () => void;
}) {
  const APP_PEOPLE = usePeople();
  const people = APP_PEOPLE.filter(p => p.role !== 'admin');
  const [login, setLogin] = useState(people[0]?.login ?? '');
  const [day, setDay] = useState(new Date().toISOString().slice(0, 10));

  const person = APP_PEOPLE.find(p => p.login === login);
  const mine = entries.filter(e => e.userLogin === login && dayOf(e.timestamp) === day);
  const acessos = mine.filter(e => (e.kind ?? 'acesso') === 'acesso');
  const alteracoes = mine.filter(e => e.kind === 'alteracao');
  const pendencias = projects.flatMap(p =>
    (p.approvals ?? [])
      .filter(a => a.status === 'Pendente' && (a.author === person?.name || a.author === login))
      .map(a => ({ id: `${p.id}-${a.id}`, date: a.date, project: p.name, detail: `${a.action} · ${a.targetPath}` })),
  );

  return (
    <div className="max-w-5xl flex flex-col gap-4">
      <Back onClick={onBack} label="Acompanhamento individual" />

      <div className="flex items-center gap-2 flex-wrap">
        <select value={login} onChange={e => setLogin(e.target.value)} className="px-3 py-2 rounded-lg border text-[13px]" style={{ borderColor: 'var(--border)', background: 'var(--surface-0)' }}>
          {people.map(p => <option key={p.login} value={p.login}>{p.name} — {ROLE_LABEL[p.role as UserRole]}</option>)}
        </select>
        <input type="date" value={day} onChange={e => setDay(e.target.value)} className="px-3 py-2 rounded-lg border text-[13px]" style={{ borderColor: 'var(--border)', background: 'var(--surface-0)' }} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Panel title="Campos acessados" count={acessos.length} color="var(--brand)">
          {acessos.map(e => (
            <Row key={e.id} left={formatTs(e.timestamp)} main={e.area} sub={e.detail ?? e.action} />
          ))}
        </Panel>
        <Panel title="Alterações realizadas" count={alteracoes.length} color="var(--success)">
          {alteracoes.map(e => (
            <Row key={e.id} left={formatTs(e.timestamp)} main={`${e.area} · ${e.action}`} sub={`${e.projectName ? `${e.projectName} — ` : ''}${e.detail ?? ''}`} />
          ))}
        </Panel>
        <Panel title="Pendências" count={pendencias.length} color="var(--warning)">
          {pendencias.map(p => (
            <Row key={p.id} left={formatTs(p.date)} main={p.project} sub={p.detail} />
          ))}
        </Panel>
      </div>

      <p style={{ fontSize: '0.72rem', color: 'var(--ink-5)' }}>
        A cada 7 dias este acompanhamento é consolidado em planilha e enviado aos administradores com o título
        “Acompanhamento individual - (nome do membro)” seguido da data inicial e final da semana, junto com o registro de projetos.
      </p>
    </div>
  );
}

function Panel({ title, count, color, children }: { title: string; count: number; color: string; children: React.ReactNode }) {
  return (
    <div className="bg-card rounded-xl border overflow-hidden flex flex-col" style={{ borderColor: 'var(--border)' }}>
      <div className="px-4 py-2.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border)', background: 'var(--surface-1)' }}>
        <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-1)' }}>{title}</span>
        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold" style={{ background: `${color}1A`, color }}>{count}</span>
      </div>
      <div style={{ maxHeight: 420, overflowY: 'auto' }}>
        {count === 0
          ? <div className="py-8 text-center" style={{ fontSize: '0.76rem', color: 'var(--ink-5)' }}>Nada neste dia.</div>
          : children}
      </div>
    </div>
  );
}

function Row({ left, main, sub }: { left: string; main: string; sub?: string }) {
  return (
    <div className="px-4 py-2" style={{ borderBottom: '1px solid var(--border)' }}>
      <div style={{ fontSize: '0.68rem', fontFamily: 'var(--font-mono)', color: 'var(--ink-5)' }}>{left}</div>
      <div style={{ fontSize: '0.78rem', color: 'var(--ink-1)' }}>{main}</div>
      {sub && <div style={{ fontSize: '0.72rem', color: 'var(--ink-4)' }}>{sub}</div>}
    </div>
  );
}
