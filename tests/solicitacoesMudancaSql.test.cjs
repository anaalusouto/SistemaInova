const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { PGlite } = require(require.resolve('@electric-sql/pglite', { paths: [path.resolve('node_modules/.cache/reordenacao-test')] }));

test('solicitações validam vínculos, preservam plano e orçamento e não duplicam reenvio', async () => {
  const db = new PGlite(), arquivo = '20261130132527_solicitacoes_mudanca.sql';
  const org='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', meta='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', rubrica='cccccccc-cccc-4ccc-8ccc-cccccccccccc', outraMeta='dddddddd-dddd-4ddd-8ddd-dddddddddddd', usuario='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      CREATE SCHEMA realtime; CREATE FUNCTION realtime.send(jsonb,text,text,boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;`);
    for (const f of fs.readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql') && f!==arquivo).sort()) await db.exec(fs.readFileSync(path.join('supabase/migrations',f),'utf8'));
    await db.exec(`INSERT INTO comunidades(id,code,nome) VALUES ('${org}','org-solicitacao','Org'),('ffffffff-ffff-4fff-8fff-ffffffffffff','org-solicitacao-b','Org B');
      INSERT INTO projetos(id,code,nome,comunidade_id) OVERRIDING SYSTEM VALUE VALUES (9393,'sol-a','Projeto A','${org}'),(9494,'sol-b','Projeto B','ffffffff-ffff-4fff-8fff-ffffffffffff');
      INSERT INTO metas(id,projeto_id,nome) VALUES ('${meta}',9393,'Meta original'),('${outraMeta}',9494,'Outra meta');
      INSERT INTO orcamento_itens(id,projeto_id,item) VALUES ('${rubrica}',9393,'Rubrica original');
      INSERT INTO usuarios(id,login,senha_hash,nome_exibicao) VALUES ('${usuario}','autor-solicitacao','hash','Autor');
      INSERT INTO documentos_registro(id,area,projeto_id,storage_path,nome_arquivo,tipo_mime,tamanho_bytes,enviado_por) VALUES ('44444444-4444-4444-8444-444444444444','projeto',9494,'teste/privado','arquivo.txt','text/plain',1,'Autor');`);
    await db.exec(fs.readFileSync(path.join('supabase/migrations',arquivo),'utf8'));
    const enviar = (id,escopo,m,r,descricao='Mudar')=>db.query('SELECT public.registrar_solicitacao_mudanca($1,9393,$2,$3,$4,$5,$6,NULL,$7,$8) AS id',[id,escopo,m,r,descricao,'Justificativa',usuario,'Autor']);
    const id='11111111-1111-4111-8111-111111111111';
    await assert.rejects(enviar(id,'ambas',meta,null),/incompletos/);
    await assert.rejects(enviar(id,'meta',outraMeta,null),/Meta não pertence/);
    await assert.rejects(db.query('SELECT public.registrar_solicitacao_mudanca($1,9494,$2,$3,$4,$5,$6,NULL,$7,$8)',[id,'rubrica',null,rubrica,'Mudar','Motivo',usuario,'Autor']),/Rubrica não está disponível/);
    await assert.rejects(db.query('SELECT public.registrar_solicitacao_mudanca($1,9393,$2,$3,$4,$5,$6,$7,$8,$9)',[id,'meta',meta,null,'Mudar','Motivo','44444444-4444-4444-8444-444444444444',usuario,'Autor']),/Documento não pertence/);
    await enviar(id,'meta',meta,null);
    await enviar(id,'meta',meta,null);
    await assert.rejects(enviar(id,'meta',meta,null,'Texto diferente'),/outros dados/);
    await enviar('22222222-2222-4222-8222-222222222222','rubrica',null,rubrica);
    await enviar('33333333-3333-4333-8333-333333333333','ambas',meta,rubrica);
    assert.equal((await db.query('SELECT count(*)::int n FROM solicitacoes_mudanca')).rows[0].n,3);
    assert.equal((await db.query('SELECT nome FROM metas WHERE id=$1',[meta])).rows[0].nome,'Meta original');
    assert.equal((await db.query('SELECT item FROM orcamento_itens WHERE id=$1',[rubrica])).rows[0].item,'Rubrica original');
    await db.exec(fs.readFileSync(path.join('supabase/migrations',arquivo),'utf8'));
    assert.equal((await db.query('SELECT count(*)::int n FROM solicitacoes_mudanca')).rows[0].n,3);
  } finally { await db.close(); }
});
