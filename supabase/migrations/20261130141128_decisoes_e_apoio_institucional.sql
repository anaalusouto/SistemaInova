-- As solicitações antigas permanecem sem decisão até uma ação explícita.
ALTER TABLE public.solicitacoes_mudanca ADD COLUMN IF NOT EXISTS decisao text;
ALTER TABLE public.solicitacoes_mudanca ADD COLUMN IF NOT EXISTS decisao_parecer text;
ALTER TABLE public.solicitacoes_mudanca ADD COLUMN IF NOT EXISTS decisao_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL;
ALTER TABLE public.solicitacoes_mudanca ADD COLUMN IF NOT EXISTS decisao_autor text;
ALTER TABLE public.solicitacoes_mudanca ADD COLUMN IF NOT EXISTS decisao_em timestamptz;
DO $$
DECLARE v_incompativeis text;
BEGIN
  SELECT string_agg(e.nome, ', ' ORDER BY e.nome) INTO v_incompativeis
  FROM (VALUES ('decisao','text'),('decisao_parecer','text'),('decisao_por','uuid'),('decisao_autor','text'),('decisao_em','timestamptz')) AS e(nome,tipo)
  LEFT JOIN information_schema.columns c ON c.table_schema='public' AND c.table_name='solicitacoes_mudanca' AND c.column_name=e.nome
  WHERE c.column_name IS NULL OR c.udt_name<>e.tipo;
  IF v_incompativeis IS NOT NULL THEN RAISE EXCEPTION 'Estrutura de decisão incompatível: %',v_incompativeis; END IF;
END $$;
GRANT UPDATE ON public.solicitacoes_mudanca TO service_role;

CREATE OR REPLACE FUNCTION public.decidir_solicitacao_mudanca(p_projeto bigint,p_id uuid,p_decisao text,p_parecer text,p_usuario uuid,p_autor text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $fn$
BEGIN
  IF p_decisao IS NULL OR p_decisao NOT IN ('Aprovada','Recusada') OR coalesce(btrim(p_parecer),'')='' THEN RAISE EXCEPTION 'Informe a decisão e o parecer'; END IF;
  UPDATE public.solicitacoes_mudanca SET decisao=p_decisao,decisao_parecer=btrim(p_parecer),decisao_por=p_usuario,decisao_autor=p_autor,decisao_em=now()
  WHERE id=p_id AND projeto_id=p_projeto AND decisao IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Solicitação inexistente ou já decidida; atualize a tela'; END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.decidir_solicitacao_mudanca(bigint,uuid,text,text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.decidir_solicitacao_mudanca(bigint,uuid,text,text,uuid,text) TO service_role;

CREATE TABLE IF NOT EXISTS public.apoios_institucionais (
  id uuid PRIMARY KEY, projeto_id bigint NOT NULL REFERENCES public.projetos(id) ON DELETE CASCADE,
  item_tipo text NOT NULL CHECK (item_tipo IN ('meta','etapa','atividade')), item_id uuid NOT NULL,
  titulo text NOT NULL CHECK (btrim(titulo)<>''), classificacao text NOT NULL CHECK (classificacao IN ('Condicionante','Complementar')),
  status text NOT NULL, executor text NOT NULL, suporte text NOT NULL, data_identificacao date NOT NULL,
  prazo_original date, resultado_esperado text NOT NULL, documento_id uuid REFERENCES public.documentos_registro(id) ON DELETE SET NULL,
  criado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL, autor_nome text NOT NULL, criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.apoio_intervencoes (
  id uuid PRIMARY KEY, apoio_id uuid NOT NULL REFERENCES public.apoios_institucionais(id) ON DELETE CASCADE,
  data date NOT NULL, instituicao text NOT NULL CHECK (btrim(instituicao)<>''), descricao text NOT NULL CHECK (btrim(descricao)<>''),
  resultado text NOT NULL, documento_id uuid REFERENCES public.documentos_registro(id) ON DELETE SET NULL,
  criado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL, autor_nome text NOT NULL, criado_em timestamptz NOT NULL DEFAULT now()
);
DO $$
DECLARE v_incompativeis text;
BEGIN
  SELECT string_agg(e.tabela||'.'||e.nome, ', ' ORDER BY e.tabela,e.nome) INTO v_incompativeis
  FROM (VALUES
    ('apoios_institucionais','id','uuid'),('apoios_institucionais','projeto_id','int8'),('apoios_institucionais','item_tipo','text'),('apoios_institucionais','item_id','uuid'),('apoios_institucionais','titulo','text'),('apoios_institucionais','classificacao','text'),('apoios_institucionais','status','text'),('apoios_institucionais','executor','text'),('apoios_institucionais','suporte','text'),('apoios_institucionais','data_identificacao','date'),('apoios_institucionais','prazo_original','date'),('apoios_institucionais','resultado_esperado','text'),('apoios_institucionais','documento_id','uuid'),('apoios_institucionais','criado_por','uuid'),('apoios_institucionais','autor_nome','text'),('apoios_institucionais','criado_em','timestamptz'),
    ('apoio_intervencoes','id','uuid'),('apoio_intervencoes','apoio_id','uuid'),('apoio_intervencoes','data','date'),('apoio_intervencoes','instituicao','text'),('apoio_intervencoes','descricao','text'),('apoio_intervencoes','resultado','text'),('apoio_intervencoes','documento_id','uuid'),('apoio_intervencoes','criado_por','uuid'),('apoio_intervencoes','autor_nome','text'),('apoio_intervencoes','criado_em','timestamptz')
  ) AS e(tabela,nome,tipo)
  LEFT JOIN information_schema.columns c ON c.table_schema='public' AND c.table_name=e.tabela AND c.column_name=e.nome
  WHERE c.column_name IS NULL OR c.udt_name<>e.tipo;
  IF v_incompativeis IS NOT NULL THEN RAISE EXCEPTION 'Estrutura de apoio incompatível: %',v_incompativeis; END IF;
END $$;
ALTER TABLE public.apoios_institucionais ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apoio_intervencoes ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_apoios_contexto ON public.apoios_institucionais(projeto_id,item_tipo,item_id);
CREATE INDEX IF NOT EXISTS idx_apoio_intervencoes ON public.apoio_intervencoes(apoio_id,data,criado_em);
REVOKE ALL ON public.apoios_institucionais,public.apoio_intervencoes FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.apoios_institucionais,public.apoio_intervencoes TO service_role;

CREATE OR REPLACE FUNCTION public.registrar_apoio_institucional(p_id uuid,p_projeto bigint,p_tipo text,p_item uuid,p_dados jsonb,p_usuario uuid,p_autor text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $fn$
DECLARE v_existe boolean; v_doc uuid; v_anterior public.apoios_institucionais%ROWTYPE;
BEGIN
  IF p_id IS NULL OR p_projeto IS NULL OR p_item IS NULL OR p_tipo IS NULL THEN RAISE EXCEPTION 'Contexto inválido'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  SELECT * INTO v_anterior FROM public.apoios_institucionais WHERE id=p_id;
  IF FOUND THEN
    IF v_anterior.projeto_id<>p_projeto OR v_anterior.item_tipo<>p_tipo OR v_anterior.item_id<>p_item OR v_anterior.criado_por IS DISTINCT FROM p_usuario OR v_anterior.titulo<>btrim(p_dados->>'titulo') OR v_anterior.classificacao<>p_dados->>'classificacao' OR v_anterior.status<>p_dados->>'status' OR v_anterior.executor<>p_dados->>'executor' OR v_anterior.suporte<>p_dados->>'suporte' OR v_anterior.data_identificacao<>(p_dados->>'dataIdentificacao')::date OR v_anterior.prazo_original IS DISTINCT FROM nullif(p_dados->>'prazoOriginal','')::date OR v_anterior.resultado_esperado<>p_dados->>'resultadoEsperado' OR v_anterior.documento_id IS DISTINCT FROM nullif(p_dados->>'documentoId','')::uuid THEN RAISE EXCEPTION 'Envio já registrado com outros dados'; END IF;
    RETURN p_id;
  END IF;
  v_existe := CASE p_tipo
    WHEN 'meta' THEN EXISTS(SELECT 1 FROM public.metas WHERE id=p_item AND projeto_id=p_projeto)
    WHEN 'etapa' THEN EXISTS(SELECT 1 FROM public.etapas e JOIN public.metas m ON m.id=e.meta_id WHERE e.id=p_item AND m.projeto_id=p_projeto)
    WHEN 'atividade' THEN EXISTS(SELECT 1 FROM public.atividades a JOIN public.etapas e ON e.id=a.etapa_id JOIN public.metas m ON m.id=e.meta_id WHERE a.id=p_item AND m.projeto_id=p_projeto AND a.excluido_em IS NULL)
    ELSE false END;
  IF NOT v_existe THEN RAISE EXCEPTION 'Item não pertence ao projeto'; END IF;
  v_doc := nullif(p_dados->>'documentoId','')::uuid;
  IF v_doc IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.documentos_registro WHERE id=v_doc AND projeto_id=p_projeto AND area='projeto') THEN RAISE EXCEPTION 'Documento não pertence ao projeto'; END IF;
  INSERT INTO public.apoios_institucionais(id,projeto_id,item_tipo,item_id,titulo,classificacao,status,executor,suporte,data_identificacao,prazo_original,resultado_esperado,documento_id,criado_por,autor_nome)
  VALUES(p_id,p_projeto,p_tipo,p_item,btrim(p_dados->>'titulo'),p_dados->>'classificacao',p_dados->>'status',p_dados->>'executor',p_dados->>'suporte',(p_dados->>'dataIdentificacao')::date,nullif(p_dados->>'prazoOriginal','')::date,p_dados->>'resultadoEsperado',v_doc,p_usuario,p_autor);
  RETURN p_id;
END;
$fn$;
CREATE OR REPLACE FUNCTION public.registrar_intervencao_apoio(p_id uuid,p_projeto bigint,p_apoio uuid,p_dados jsonb,p_usuario uuid,p_autor text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $fn$
DECLARE v_doc uuid; v_anterior public.apoio_intervencoes%ROWTYPE;
BEGIN
  IF p_id IS NULL THEN RAISE EXCEPTION 'Identificador inválido'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  SELECT * INTO v_anterior FROM public.apoio_intervencoes WHERE id=p_id;
  IF FOUND THEN
    IF v_anterior.apoio_id<>p_apoio OR v_anterior.criado_por IS DISTINCT FROM p_usuario OR v_anterior.data<>(p_dados->>'data')::date OR v_anterior.instituicao<>btrim(p_dados->>'instituicao') OR v_anterior.descricao<>btrim(p_dados->>'descricao') OR v_anterior.resultado<>p_dados->>'resultado' OR v_anterior.documento_id IS DISTINCT FROM nullif(p_dados->>'documentoId','')::uuid OR NOT EXISTS(SELECT 1 FROM public.apoios_institucionais WHERE id=p_apoio AND projeto_id=p_projeto) THEN RAISE EXCEPTION 'Envio já registrado com outros dados'; END IF;
    RETURN p_id;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.apoios_institucionais WHERE id=p_apoio AND projeto_id=p_projeto) THEN RAISE EXCEPTION 'Apoio não pertence ao projeto'; END IF;
  v_doc := nullif(p_dados->>'documentoId','')::uuid;
  IF v_doc IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.documentos_registro WHERE id=v_doc AND projeto_id=p_projeto AND area='projeto') THEN RAISE EXCEPTION 'Documento não pertence ao projeto'; END IF;
  INSERT INTO public.apoio_intervencoes(id,apoio_id,data,instituicao,descricao,resultado,documento_id,criado_por,autor_nome)
  VALUES(p_id,p_apoio,(p_dados->>'data')::date,btrim(p_dados->>'instituicao'),btrim(p_dados->>'descricao'),p_dados->>'resultado',v_doc,p_usuario,p_autor);
  RETURN p_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.registrar_apoio_institucional(uuid,bigint,text,uuid,jsonb,uuid,text),public.registrar_intervencao_apoio(uuid,bigint,uuid,jsonb,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_apoio_institucional(uuid,bigint,text,uuid,jsonb,uuid,text),public.registrar_intervencao_apoio(uuid,bigint,uuid,jsonb,uuid,text) TO service_role;
