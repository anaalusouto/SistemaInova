-- Null significa que a equipe ainda não avaliou o detalhamento.
ALTER TABLE public.comunidades ADD COLUMN IF NOT EXISTS lacunas_etapas boolean;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'comunidades'
      AND column_name = 'lacunas_etapas' AND data_type = 'boolean'
      AND is_nullable = 'YES' AND column_default IS NULL
  ) THEN
    RAISE EXCEPTION 'A coluna comunidades.lacunas_etapas existente é incompatível';
  END IF;
END $$;
COMMENT ON COLUMN public.comunidades.lacunas_etapas IS 'Sinalização manual de lacunas no detalhamento das etapas; NULL indica não avaliado.';
