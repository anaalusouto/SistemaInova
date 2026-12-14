-- Amplia somente o executor; suporte permanece com as quatro instituições.
DO $$
DECLARE
  r record;
  definicao text;
  anterior constant text := $def$CHECK (((executor IS NULL) OR (executor = ANY (ARRAY['FAS'::text, 'CESUPA'::text, 'FUNBIO'::text, 'SEMAS'::text]))))$def$;
  ampliada constant text := $def$CHECK (((executor IS NULL) OR (executor = ANY (ARRAY['FAS'::text, 'CESUPA'::text, 'FUNBIO'::text, 'SEMAS'::text, 'Comunidade'::text]))))$def$;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('logs_comunicacao', 'logs_comunicacao_executor_check'), ('encaminhamentos', 'encaminhamentos_executor_check')) AS t(tabela, restricao) LOOP
    SELECT pg_get_constraintdef(c.oid) INTO definicao FROM pg_constraint c
      WHERE c.conrelid = format('public.%I', r.tabela)::regclass AND c.conname = r.restricao AND c.contype = 'c' AND c.convalidated;
    IF definicao IS NULL OR definicao NOT IN (anterior, ampliada) THEN
      RAISE EXCEPTION 'Restrição de executor incompatível em %', r.tabela;
    END IF;
    IF definicao = anterior THEN
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', r.tabela, r.restricao);
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (executor IS NULL OR executor IN (''FAS'',''CESUPA'',''FUNBIO'',''SEMAS'',''Comunidade''))', r.tabela, r.restricao);
    END IF;
  END LOOP;
END $$;
