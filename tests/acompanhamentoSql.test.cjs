const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { PGlite } = require(require.resolve('@electric-sql/pglite', { paths: [path.resolve('node_modules/.cache/reordenacao-test')] }));

test('contato e ações são atômicos, idempotentes e vinculados ao projeto correto', async () => {
  const db = new PGlite();
  const migration = '20261130132500_acompanhamento_plano.sql';
  const org = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', outra = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const meta = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', chave = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', etapa = '11111111-1111-4111-8111-111111111111', atividade = '22222222-2222-4222-8222-222222222222';
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      CREATE SCHEMA realtime; CREATE FUNCTION realtime.send(jsonb,text,text,boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;`);
    // A migração de identificação depende da função criada abaixo e tem sua
    // sequência completa e reaplicação verificadas nos testes próprios.
    for (const file of fs.readdirSync('supabase/migrations').filter(f => f.endsWith('.sql') && f !== migration && !f.endsWith('_identificacao_acompanhamento.sql') && !f.endsWith('_identificacao_encaminhamentos.sql') && !f.endsWith('_comunidade_executor.sql')).sort()) await db.exec(fs.readFileSync(path.join('supabase/migrations', file), 'utf8'));
    await db.exec(`INSERT INTO comunidades(id,code,nome) VALUES ('${org}','a','A'),('${outra}','b','B');
      INSERT INTO projetos(id,code,nome,comunidade_id) OVERRIDING SYSTEM VALUE VALUES (9191,'teste-9191','Projeto','${org}');
      INSERT INTO metas(id,projeto_id,nome) VALUES ('${meta}',9191,'Meta');
      INSERT INTO etapas(id,meta_id,nome) VALUES ('${etapa}','${meta}','Etapa');
      INSERT INTO atividades(id,etapa_id,nome) VALUES ('${atividade}','${etapa}','Atividade');
      INSERT INTO logs_comunicacao(id,comunidade_id,data,participantes,assunto,resumo) VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','${org}','2026-01-01',ARRAY['Equipe'],'Legado','Preservado');
      ALTER TABLE logs_comunicacao ADD COLUMN acompanhamento_tipo text;`);
    await db.exec(fs.readFileSync(path.join('supabase/migrations', migration), 'utf8'));
    const privileges = await db.query("SELECT has_function_privilege('anon','public.criar_contato_acompanhamento(uuid,uuid,bigint,text,uuid,jsonb,jsonb,text)','EXECUTE') AS anon, has_function_privilege('authenticated','public.criar_contato_acompanhamento(uuid,uuid,bigint,text,uuid,jsonb,jsonb,text)','EXECUTE') AS autenticado, has_function_privilege('service_role','public.criar_contato_acompanhamento(uuid,uuid,bigint,text,uuid,jsonb,jsonb,text)','EXECUTE') AS servidor");
    assert.deepEqual(privileges.rows[0], { anon: false, autenticado: false, servidor: true });
    const contato = { data: '2026-11-30', hora: '', participantes: ['Equipe'], assunto: 'Contato', resumo: 'Resumo', meio: '' };
    const a = descricao => ({ descricao, responsavel: '', dataInicio: null, dataFim: null, status: 'A iniciar' });
    const run = (id, comunidade, itens) => db.query('SELECT public.criar_contato_acompanhamento($1,$2,9191,$3,$4,$5::jsonb,$6::jsonb,$7) AS id', [id, comunidade, 'meta', meta, JSON.stringify(contato), JSON.stringify(itens), 'Pessoa']);
    await assert.rejects(run(chave, outra, []), /Contexto inválido/);
    await assert.rejects(run(chave, org, [a('Primeira'), a('')]), /encaminhamentos_descricao_ck/);
    assert.equal((await db.query('SELECT count(*)::int n FROM logs_comunicacao')).rows[0].n, 1);
    const id = (await run(chave, org, [a('Primeira'), a('Segunda')])).rows[0].id;
    assert.equal((await run(chave, org, [a('Primeira'), a('Segunda')])).rows[0].id, id);
    await assert.rejects(run(chave, org, [a('Alterada')]), /outros dados/);
    assert.equal((await db.query('SELECT count(*)::int n FROM encaminhamentos WHERE log_comunicacao_id=$1', [id])).rows[0].n, 2);
    for (const [tipo, item, envio, lista] of [
      ['etapa',etapa,'33333333-3333-4333-8333-333333333333',[]],
      ['atividade',atividade,'44444444-4444-4444-8444-444444444444',[a('Uma ação')]],
    ]) {
      const criado = (await db.query('SELECT public.criar_contato_acompanhamento($1,$2,9191,$3,$4,$5::jsonb,$6::jsonb,$7) AS id', [envio,org,tipo,item,JSON.stringify(contato),JSON.stringify(lista),'Pessoa'])).rows[0].id;
      assert.equal((await db.query('SELECT count(*)::int n FROM encaminhamentos WHERE log_comunicacao_id=$1', [criado])).rows[0].n, lista.length);
    }
    await db.exec(fs.readFileSync(path.join('supabase/migrations', migration), 'utf8'));
    assert.equal((await db.query('SELECT count(*)::int n FROM encaminhamentos WHERE log_comunicacao_id=$1', [id])).rows[0].n, 2);
    assert.equal((await db.query("SELECT resumo FROM logs_comunicacao WHERE id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'")).rows[0].resumo, 'Preservado');
    await db.query('DELETE FROM projetos WHERE id=9191');
    assert.equal((await db.query('SELECT acompanhamento_projeto_id FROM logs_comunicacao WHERE id=$1', [id])).rows[0].acompanhamento_projeto_id, null);
    assert.equal((await db.query('SELECT count(*)::int n FROM encaminhamentos WHERE log_comunicacao_id=$1', [id])).rows[0].n, 2);
  } finally { await db.close(); }
});
