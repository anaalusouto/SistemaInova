-- Solicitações são registros de consulta, sem alterar plano ou orçamento.
CREATE TABLE IF NOT EXISTS public.solicitacoes_mudanca (
  id uuid PRIMARY KEY,
  projeto_id bigint NOT NULL REFERENCES public.projetos(id) ON DELETE CASCADE,
  escopo text NOT NULL CHECK (escopo IN ('meta','rubrica','ambas')),
  meta_id uuid,
  meta_nome text,
  rubrica_id uuid,
  rubrica_nome text,
  descricao text NOT NULL CHECK (btrim(descricao) <> ''),
  justificativa text NOT NULL CHECK (btrim(justificativa) <> ''),
  documento_id uuid REFERENCES public.documentos_registro(id) ON DELETE SET NULL,
  criado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  autor_nome text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  CHECK ((escopo IN ('meta','ambas')) = (meta_id IS NOT NULL)),
  CHECK ((escopo IN ('rubrica','ambas')) = (rubrica_id IS NOT NULL))
);
DO $$
DECLARE v_faltando text;
BEGIN
  SELECT string_agg(e.nome, ', ' ORDER BY e.nome) INTO v_faltando
  FROM (VALUES ('id','uuid'),('projeto_id','int8'),('escopo','text'),('meta_id','uuid'),('meta_nome','text'),('rubrica_id','uuid'),('rubrica_nome','text'),('descricao','text'),('justificativa','text'),('documento_id','uuid'),('criado_por','uuid'),('autor_nome','text'),('criado_em','timestamptz')) AS e(nome,tipo)
  LEFT JOIN information_schema.columns c ON c.table_schema='public' AND c.table_name='solicitacoes_mudanca' AND c.column_name=e.nome
  WHERE c.column_name IS NULL OR c.udt_name <> e.tipo;
  IF v_faltando IS NOT NULL THEN RAISE EXCEPTION 'Estrutura incompatível em solicitacoes_mudanca: %', v_faltando; END IF;
END $$;
ALTER TABLE public.solicitacoes_mudanca ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_solicitacoes_mudanca_projeto ON public.solicitacoes_mudanca(projeto_id, criado_em DESC);
REVOKE ALL ON public.solicitacoes_mudanca FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.solicitacoes_mudanca TO service_role;

CREATE OR REPLACE FUNCTION public.registrar_solicitacao_mudanca(
  p_id uuid, p_projeto bigint, p_escopo text, p_meta uuid, p_rubrica uuid,
  p_descricao text, p_justificativa text, p_documento uuid, p_usuario uuid, p_autor text
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_meta text; v_rubrica text; v_antiga public.solicitacoes_mudanca%ROWTYPE;
BEGIN
  IF p_id IS NULL OR p_projeto IS NULL OR p_escopo IS NULL OR p_escopo NOT IN ('meta','rubrica','ambas')
    OR (p_escopo IN ('meta','ambas')) <> (p_meta IS NOT NULL)
    OR (p_escopo IN ('rubrica','ambas')) <> (p_rubrica IS NOT NULL)
    OR coalesce(btrim(p_descricao),'') = '' OR coalesce(btrim(p_justificativa),'') = '' THEN
    RAISE EXCEPTION 'Dados da solicitação incompletos';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  SELECT * INTO v_antiga FROM public.solicitacoes_mudanca WHERE id = p_id;
  IF FOUND THEN
    IF v_antiga.projeto_id <> p_projeto OR v_antiga.escopo <> p_escopo OR v_antiga.meta_id IS DISTINCT FROM p_meta
      OR v_antiga.rubrica_id IS DISTINCT FROM p_rubrica OR v_antiga.documento_id IS DISTINCT FROM p_documento
      OR v_antiga.descricao <> btrim(p_descricao) OR v_antiga.justificativa <> btrim(p_justificativa)
      OR v_antiga.criado_por IS DISTINCT FROM p_usuario THEN RAISE EXCEPTION 'Solicitação já enviada com outros dados'; END IF;
    RETURN p_id;
  END IF;
  IF p_meta IS NOT NULL THEN
    SELECT nome INTO v_meta FROM public.metas WHERE id=p_meta AND projeto_id=p_projeto;
    IF NOT FOUND THEN RAISE EXCEPTION 'Meta não pertence ao projeto'; END IF;
  END IF;
  IF p_rubrica IS NOT NULL THEN
    SELECT item INTO v_rubrica FROM public.orcamento_itens WHERE id=p_rubrica AND projeto_id=p_projeto AND situacao='Ativo' AND vigente=true;
    IF NOT FOUND THEN RAISE EXCEPTION 'Rubrica não está disponível neste projeto'; END IF;
  END IF;
  IF p_documento IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.documentos_registro WHERE id=p_documento AND area='projeto' AND projeto_id=p_projeto) THEN
    RAISE EXCEPTION 'Documento não pertence ao projeto';
  END IF;
  INSERT INTO public.solicitacoes_mudanca(id,projeto_id,escopo,meta_id,meta_nome,rubrica_id,rubrica_nome,descricao,justificativa,documento_id,criado_por,autor_nome)
  VALUES(p_id,p_projeto,p_escopo,p_meta,v_meta,p_rubrica,v_rubrica,btrim(p_descricao),btrim(p_justificativa),p_documento,p_usuario,p_autor);
  RETURN p_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.registrar_solicitacao_mudanca(uuid,bigint,text,uuid,uuid,text,text,uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_solicitacao_mudanca(uuid,bigint,text,uuid,uuid,text,text,uuid,uuid,text) TO service_role;
