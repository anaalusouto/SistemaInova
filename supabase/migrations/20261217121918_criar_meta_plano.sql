-- Criação e histórico são gravados na mesma transação.
CREATE OR REPLACE FUNCTION public.criar_meta_plano(p_projeto bigint, p_nome text, p_autor text, p_papel text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_ordem numeric;
BEGIN
  IF p_nome IS NULL OR btrim(p_nome) = '' OR length(p_nome) > 500 THEN RAISE EXCEPTION 'Informe o título da meta (até 500 caracteres).'; END IF;
  IF p_autor IS NULL OR btrim(p_autor) = '' OR p_papel IS NULL OR btrim(p_papel) = '' THEN RAISE EXCEPTION 'Autoria inválida.'; END IF;
  PERFORM 1 FROM public.projetos WHERE id=p_projeto FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Projeto não encontrado.'; END IF;
  SELECT coalesce(max(ordem), 0)+1 INTO v_ordem FROM public.metas WHERE projeto_id=p_projeto;
  INSERT INTO public.metas(projeto_id,nome,ordem) VALUES(p_projeto,btrim(p_nome),v_ordem) RETURNING id INTO v_id;
  INSERT INTO public.log_alteracoes_meta(projeto_id,entidade,acao,target_id,target_path,para_valor,autor,autor_papel,aprovado_por)
    VALUES(p_projeto,'meta','criar',v_id,'Meta '||btrim(p_nome),btrim(p_nome),p_autor,p_papel,p_autor);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.criar_meta_plano(bigint,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.criar_meta_plano(bigint,text,text,text) TO service_role;
