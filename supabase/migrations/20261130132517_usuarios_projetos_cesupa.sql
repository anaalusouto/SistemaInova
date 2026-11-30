-- Identificação opcional, sem efeitos nos papéis ou permissões existentes.
ALTER TABLE public.usuarios ADD COLUMN IF NOT EXISTS tag_cesupa boolean NOT NULL DEFAULT false;

-- Vínculos explícitos preservam os nomes livres históricos de projeto_equipe.
CREATE TABLE IF NOT EXISTS public.projeto_usuarios (
  projeto_id bigint NOT NULL REFERENCES public.projetos(id) ON DELETE CASCADE,
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  criado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (projeto_id, usuario_id)
);
ALTER TABLE public.projeto_usuarios ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_projeto_usuarios_usuario ON public.projeto_usuarios(usuario_id);
REVOKE ALL ON public.projeto_usuarios FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.projeto_usuarios TO service_role;
