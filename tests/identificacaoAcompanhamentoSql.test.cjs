const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(require.resolve('@electric-sql/pglite', { paths: [path.resolve('node_modules/.cache/reordenacao-test')] }));
const sql = fs.readFileSync('supabase/migrations/20261214122525_identificacao_acompanhamento.sql', 'utf8');

test('migração preserva histórico, aceita reaplicação e grava identificação na transação', async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TYPE public.status_plano_enum AS ENUM ('A iniciar');
      CREATE TABLE public.logs_comunicacao(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), comunidade_id uuid, acompanhamento_projeto_id bigint, acompanhamento_tipo text, acompanhamento_item_id uuid, data text, hora text, participantes text[], assunto text, resumo text, meio text);
      CREATE TABLE public.acompanhamento_envios(chave uuid PRIMARY KEY, comunidade_id uuid, contato_id uuid, conteudo jsonb);
      CREATE TABLE public.encaminhamentos(comunidade_id uuid, descricao text, responsavel text, responsavel_usuario_id uuid, data_inicio date, data_fim date, status public.status_plano_enum, log_comunicacao_id uuid, classificacao_origem text, criado_por text, atualizado_por text);
      INSERT INTO public.logs_comunicacao(id, assunto) VALUES ('11111111-1111-4111-8111-111111111111','Antigo');`);
    await db.exec(sql);
    await db.exec(sql);
    assert.deepEqual((await db.query("SELECT assunto,executor,suporte FROM public.logs_comunicacao WHERE assunto='Antigo'")).rows[0], { assunto: 'Antigo', executor: null, suporte: null });
    const call = `SELECT public.criar_contato_acompanhamento('22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',NULL,NULL,NULL,
      '{"data":"2026-12-14","participantes":["Pessoa"],"assunto":"Novo","resumo":"Resumo","executor":"FAS","suporte":"CESUPA"}'::jsonb,'[]'::jsonb,'Pessoa') AS id`;
    const first = (await db.query(call)).rows[0].id;
    assert.equal((await db.query(call)).rows[0].id, first);
    assert.deepEqual((await db.query('SELECT executor,suporte FROM public.logs_comunicacao WHERE id=$1', [first])).rows[0], { executor: 'FAS', suporte: 'CESUPA' });
    await assert.rejects(db.exec("UPDATE public.logs_comunicacao SET suporte='Inexistente' WHERE assunto='Novo'"));
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.logs_comunicacao')).rows[0].n, 2);
  } finally { await db.close(); }
});

test('aplicação parcial preserva campos e rejeita coluna incompatível', async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TABLE public.logs_comunicacao(id uuid PRIMARY KEY, executor text);
      CREATE TABLE public.acompanhamento_envios(chave uuid, comunidade_id uuid, contato_id uuid, conteudo jsonb);
      INSERT INTO public.logs_comunicacao VALUES ('11111111-1111-4111-8111-111111111111','FAS');`);
    await db.exec(sql);
    assert.deepEqual((await db.query('SELECT executor,suporte FROM public.logs_comunicacao')).rows[0], { executor: 'FAS', suporte: null });
    await db.exec('ALTER TABLE public.logs_comunicacao DROP CONSTRAINT logs_comunicacao_suporte_check; ALTER TABLE public.logs_comunicacao DROP COLUMN suporte; ALTER TABLE public.logs_comunicacao ADD COLUMN suporte integer;');
    await assert.rejects(db.exec(sql), /incompatíveis/);
    assert.equal((await db.query('SELECT executor FROM public.logs_comunicacao')).rows[0].executor, 'FAS');
  } finally { await db.close(); }
});

test('migração recusa restrição preexistente incompatível', async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TABLE public.logs_comunicacao(id uuid PRIMARY KEY, executor text, CONSTRAINT logs_comunicacao_executor_check CHECK (executor IS NULL));
      CREATE TABLE public.acompanhamento_envios(chave uuid, comunidade_id uuid, contato_id uuid, conteudo jsonb);
      INSERT INTO public.logs_comunicacao(id) VALUES ('11111111-1111-4111-8111-111111111111');`);
    await assert.rejects(db.exec(sql), /Restrições de identificação preexistentes são incompatíveis/);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.logs_comunicacao')).rows[0].n, 1);
  } finally { await db.close(); }
});
