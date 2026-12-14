-- Contas existentes permanecem internas. Contas comunitárias exigem vínculo
-- explícito e nunca herdam poderes administrativos.
ALTER TABLE public.usuarios ADD COLUMN IF NOT EXISTS tipo_acesso text NOT NULL DEFAULT 'interno';
ALTER TABLE public.usuarios ADD COLUMN IF NOT EXISTS comunidade_acesso_id uuid REFERENCES public.comunidades(id) ON DELETE RESTRICT;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'usuarios' AND column_name = 'tipo_acesso' AND data_type = 'text' AND is_nullable = 'NO' AND column_default = '''interno''::text')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'usuarios' AND column_name = 'comunidade_acesso_id' AND data_type = 'uuid' AND is_nullable = 'YES') THEN
    RAISE EXCEPTION 'Colunas de acesso comunitário preexistentes são incompatíveis.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.usuarios'::regclass AND c.contype = 'f' AND a.attname = 'comunidade_acesso_id'
      AND c.confrelid = 'public.comunidades'::regclass AND c.confdeltype = 'r'
  ) THEN
    ALTER TABLE public.usuarios ADD CONSTRAINT usuarios_comunidade_acesso_restrita_fk FOREIGN KEY (comunidade_acesso_id) REFERENCES public.comunidades(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.usuarios'::regclass AND conname = 'usuarios_escopo_acesso_check') THEN
    ALTER TABLE public.usuarios ADD CONSTRAINT usuarios_escopo_acesso_check CHECK (
      (tipo_acesso = 'interno' AND comunidade_acesso_id IS NULL)
      OR (tipo_acesso = 'comunidade' AND comunidade_acesso_id IS NOT NULL AND papel = 'estagiario' AND NOT admin_override AND NOT tag_cesupa)
    );
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_usuarios_comunidade_acesso ON public.usuarios(comunidade_acesso_id) WHERE comunidade_acesso_id IS NOT NULL;
COMMENT ON COLUMN public.usuarios.tipo_acesso IS 'Escopo interno ou restrito a uma comunidade.';
COMMENT ON COLUMN public.usuarios.comunidade_acesso_id IS 'Organização vinculada a uma conta comunitária.';
