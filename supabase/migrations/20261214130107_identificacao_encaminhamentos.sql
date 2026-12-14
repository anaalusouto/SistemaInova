-- Identificação opcional; registros antigos permanecem sem valor.
ALTER TABLE public.encaminhamentos ADD COLUMN IF NOT EXISTS executor text;
ALTER TABLE public.encaminhamentos ADD COLUMN IF NOT EXISTS suporte text;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='encaminhamentos' AND column_name IN ('executor','suporte') AND (data_type <> 'text' OR is_nullable <> 'YES')) THEN
    RAISE EXCEPTION 'Colunas de identificação preexistentes são incompatíveis.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.encaminhamentos'::regclass AND conname='encaminhamentos_executor_check') THEN
    ALTER TABLE public.encaminhamentos ADD CONSTRAINT encaminhamentos_executor_check CHECK (executor IS NULL OR executor IN ('FAS','CESUPA','FUNBIO','SEMAS'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.encaminhamentos'::regclass AND conname='encaminhamentos_suporte_check') THEN
    ALTER TABLE public.encaminhamentos ADD CONSTRAINT encaminhamentos_suporte_check CHECK (suporte IS NULL OR suporte IN ('FAS','CESUPA','FUNBIO','SEMAS'));
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.encaminhamentos'::regclass AND conname='encaminhamentos_executor_check' AND (contype <> 'c' OR NOT convalidated OR pg_get_constraintdef(oid) <> $def$CHECK (((executor IS NULL) OR (executor = ANY (ARRAY['FAS'::text, 'CESUPA'::text, 'FUNBIO'::text, 'SEMAS'::text]))))$def$))
     OR EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.encaminhamentos'::regclass AND conname='encaminhamentos_suporte_check' AND (contype <> 'c' OR NOT convalidated OR pg_get_constraintdef(oid) <> $def$CHECK (((suporte IS NULL) OR (suporte = ANY (ARRAY['FAS'::text, 'CESUPA'::text, 'FUNBIO'::text, 'SEMAS'::text]))))$def$)) THEN
    RAISE EXCEPTION 'Restrições de identificação preexistentes são incompatíveis.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.criar_contato_acompanhamento(
  p_chave uuid, p_comunidade uuid, p_projeto bigint, p_tipo text, p_item uuid,
  p_contato jsonb, p_acoes jsonb, p_autor text
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_id uuid;
  v_anterior public.acompanhamento_envios%ROWTYPE;
  v_conteudo jsonb;
  v_acao jsonb;
BEGIN
  IF p_chave IS NULL OR p_comunidade IS NULL OR jsonb_typeof(p_contato) <> 'object'
     OR jsonb_typeof(p_acoes) <> 'array' THEN RAISE EXCEPTION 'Dados inválidos'; END IF;
  v_conteudo := jsonb_build_object('projeto',p_projeto,'tipo',p_tipo,'item',p_item,'contato',p_contato,'acoes',p_acoes);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_chave::text, 0));
  SELECT * INTO v_anterior FROM public.acompanhamento_envios WHERE chave=p_chave;
  IF FOUND THEN
    IF v_anterior.comunidade_id <> p_comunidade OR v_anterior.conteudo <> v_conteudo THEN
      RAISE EXCEPTION 'Chave de envio já utilizada com outros dados';
    END IF;
    RETURN v_anterior.contato_id;
  END IF;
  IF p_tipo IS NOT NULL OR p_item IS NOT NULL OR p_projeto IS NOT NULL THEN
    IF p_tipo NOT IN ('meta','etapa','atividade') OR p_item IS NULL OR p_projeto IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.projetos WHERE id=p_projeto AND comunidade_id=p_comunidade
    ) THEN RAISE EXCEPTION 'Contexto inválido'; END IF;
    IF NOT (CASE p_tipo
      WHEN 'meta' THEN EXISTS (SELECT 1 FROM public.metas WHERE id=p_item AND projeto_id=p_projeto)
      WHEN 'etapa' THEN EXISTS (SELECT 1 FROM public.etapas e JOIN public.metas m ON m.id=e.meta_id WHERE e.id=p_item AND m.projeto_id=p_projeto)
      WHEN 'atividade' THEN EXISTS (SELECT 1 FROM public.atividades a JOIN public.etapas e ON e.id=a.etapa_id JOIN public.metas m ON m.id=e.meta_id WHERE a.id=p_item AND m.projeto_id=p_projeto AND a.excluido_em IS NULL)
      ELSE false END) THEN RAISE EXCEPTION 'Item não pertence ao projeto'; END IF;
  END IF;
  INSERT INTO public.logs_comunicacao(comunidade_id,acompanhamento_projeto_id,acompanhamento_tipo,acompanhamento_item_id,data,hora,participantes,assunto,resumo,meio,executor,suporte)
  VALUES(p_comunidade,p_projeto,p_tipo,p_item,p_contato->>'data',NULLIF(p_contato->>'hora',''),
    ARRAY(SELECT jsonb_array_elements_text(p_contato->'participantes')),
    p_contato->>'assunto',p_contato->>'resumo',NULLIF(p_contato->>'meio',''),NULLIF(p_contato->>'executor',''),NULLIF(p_contato->>'suporte','')) RETURNING id INTO v_id;
  FOR v_acao IN SELECT * FROM jsonb_array_elements(p_acoes) LOOP
    INSERT INTO public.encaminhamentos(comunidade_id,descricao,responsavel,responsavel_usuario_id,data_inicio,data_fim,status,log_comunicacao_id,classificacao_origem,criado_por,atualizado_por,executor,suporte)
    VALUES(p_comunidade, v_acao->>'descricao',NULLIF(v_acao->>'responsavel',''),NULLIF(v_acao->>'responsavelUsuarioId','')::uuid,
      NULLIF(v_acao->>'dataInicio','')::date,NULLIF(v_acao->>'dataFim','')::date,
      (v_acao->>'status')::public.status_plano_enum,v_id,CASE WHEN p_tipo IS NULL THEN 'Outros' ELSE 'Plano de trabalho' END,p_autor,p_autor,NULLIF(v_acao->>'executor',''),NULLIF(v_acao->>'suporte',''));
  END LOOP;
  INSERT INTO public.acompanhamento_envios(chave,comunidade_id,contato_id,conteudo) VALUES(p_chave,p_comunidade,v_id,v_conteudo);
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.criar_contato_acompanhamento(uuid,uuid,bigint,text,uuid,jsonb,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.criar_contato_acompanhamento(uuid,uuid,bigint,text,uuid,jsonb,jsonb,text) TO service_role;
