const {test}=require('node:test'); const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[path.resolve('node_modules/.cache/reordenacao-test')]}));
test('decisão concorrente não altera plano e intervenções preservam prazo e status do apoio',async()=>{
 const db=new PGlite(), nome='20261130141128_decisoes_e_apoio_institucional.sql';
 const org='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',meta='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',usuario='cccccccc-cccc-4ccc-8ccc-cccccccccccc',sol='dddddddd-dddd-4ddd-8ddd-dddddddddddd',apoio='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 try{
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]); CREATE SCHEMA realtime; CREATE FUNCTION realtime.send(jsonb,text,text,boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;`);
  for(const f of fs.readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql')&&f<nome).sort())await db.exec(fs.readFileSync(path.join('supabase/migrations',f),'utf8'));
  await db.exec(`INSERT INTO comunidades(id,code,nome) VALUES ('${org}','org-parecer','Org'); INSERT INTO projetos(id,code,nome,comunidade_id) OVERRIDING SYSTEM VALUE VALUES (9595,'teste-9595','Projeto','${org}'); INSERT INTO metas(id,projeto_id,nome) VALUES ('${meta}',9595,'Meta original'); INSERT INTO usuarios(id,login,senha_hash,nome_exibicao,papel) VALUES ('${usuario}','admin-teste','hash','Admin','admin'); INSERT INTO solicitacoes_mudanca(id,projeto_id,escopo,meta_id,meta_nome,descricao,justificativa,criado_por,autor_nome) VALUES ('${sol}',9595,'meta','${meta}','Meta original','Proposta','Justificativa','${usuario}','Admin'); ALTER TABLE solicitacoes_mudanca ADD COLUMN decisao text;`);
  await db.exec(fs.readFileSync(path.join('supabase/migrations',nome),'utf8'));
  const decisao=(d)=>db.query('SELECT public.decidir_solicitacao_mudanca(9595,$1,$2,$3,$4,$5)',[sol,d,'Parecer',usuario,'Admin']);
  await decisao('Aprovada');await assert.rejects(decisao('Recusada'),/já decidida/);
  assert.equal((await db.query('SELECT nome FROM metas WHERE id=$1',[meta])).rows[0].nome,'Meta original');
  const dados={titulo:'Apoio',classificacao:'Condicionante',status:'A iniciar',executor:'Executor',suporte:'Equipe',dataIdentificacao:'2026-11-30',prazoOriginal:'2027-03-31',resultadoEsperado:'Resultado',documentoId:null};
  await db.query('SELECT public.registrar_apoio_institucional($1,9595,$2,$3,$4::jsonb,$5,$6)',[apoio,'meta',meta,JSON.stringify(dados),usuario,'Admin']);
  await db.query('SELECT public.registrar_apoio_institucional($1,9595,$2,$3,$4::jsonb,$5,$6)',[apoio,'meta',meta,JSON.stringify(dados),usuario,'Admin']);
  for(const [id,resultado] of [['11111111-1111-4111-8111-111111111111','Primeiro'],['22222222-2222-4222-8222-222222222222','Segundo']])await db.query('SELECT public.registrar_intervencao_apoio($1,9595,$2,$3::jsonb,$4,$5)',[id,apoio,JSON.stringify({data:'2026-11-30',instituicao:'Instituição',descricao:'Descrição',resultado,documentoId:null}),usuario,'Admin']);
  await db.query('SELECT public.registrar_intervencao_apoio($1,9595,$2,$3::jsonb,$4,$5)',['11111111-1111-4111-8111-111111111111',apoio,JSON.stringify({data:'2026-11-30',instituicao:'Instituição',descricao:'Descrição',resultado:'Primeiro',documentoId:null}),usuario,'Admin']);
  const linha=(await db.query('SELECT status,prazo_original::text FROM apoios_institucionais WHERE id=$1',[apoio])).rows[0];assert.deepEqual(linha,{status:'A iniciar',prazo_original:'2027-03-31'});
  assert.equal((await db.query('SELECT count(*)::int n FROM apoio_intervencoes WHERE apoio_id=$1',[apoio])).rows[0].n,2);
  await db.exec(fs.readFileSync(path.join('supabase/migrations',nome),'utf8'));assert.equal((await db.query('SELECT count(*)::int n FROM apoio_intervencoes')).rows[0].n,2);
 }finally{await db.close()}
});
