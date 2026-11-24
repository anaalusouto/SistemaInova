const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(require.resolve('@electric-sql/pglite', { paths: [path.resolve('node_modules/.cache/reordenacao-test')] }));

test('importaÃ§Ã£o do resumo Ã© atÃ´mica, detecta conflitos e preserva outros campos', async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      CREATE SCHEMA realtime; CREATE FUNCTION realtime.send(jsonb,text,text,boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;`);
    for (const name of fs.readdirSync('supabase/migrations').filter(x => x.endsWith('.sql') && x !== '20261124222005_resumo_markdown.sql').sort()) await db.exec(fs.readFileSync(path.join('supabase/migrations', name), 'utf8'));
    await db.exec(`INSERT INTO public.comunidades(id,code,nome) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','teste-resumo','Teste');
      INSERT INTO public.diagnosticos(id,comunidade_id,data_aplicacao) VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','2026-11-24');
      INSERT INTO public.diagnostico_parecer(diagnostico_id,sintese,capacidades,respostas_complementares) VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Anterior','Preservada','{"outro":"manter"}');`);
    await db.exec(fs.readFileSync('supabase/migrations/20261124222005_resumo_markdown.sql','utf8'));
    const org='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', diag='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const alterar = lote => db.query('SELECT public.importar_mapeamento_markdown($1,$2,$3,$4::jsonb) AS total',[org,diag,'autor',JSON.stringify(lote)]);
    const sintese={tipo:'parecer',id:'sintese',original:'Anterior',proposto:'Atualizada'};
    const vazio={valor:null,selecoes:[],relato:'',fonte:'',respondentes:''};
    const pergunta={tipo:'caderno',codigo:'Q01',contexto:'',original:vazio,proposto:{...vazio,valor:'3'}};
    await assert.rejects(alterar([pergunta,sintese,{tipo:'parecer',id:'capacidades',original:'desatualizada',proposto:'Outra'}]), /alterado apos/);
    assert.equal((await db.query('SELECT count(*)::int AS total FROM public.diagnostico_caderno_respostas WHERE diagnostico_id=$1',[diag])).rows[0].total,0);
    let row=(await db.query('SELECT sintese,capacidades,respostas_complementares FROM public.diagnostico_parecer WHERE diagnostico_id=$1',[diag])).rows[0];
    assert.deepEqual(row,{sintese:'Anterior',capacidades:'Preservada',respostas_complementares:{outro:'manter'}});
    assert.equal((await alterar([sintese])).rows[0].total,1);
    row=(await db.query('SELECT sintese,capacidades,respostas_complementares FROM public.diagnostico_parecer WHERE diagnostico_id=$1',[diag])).rows[0];
    assert.deepEqual(row,{sintese:'Atualizada',capacidades:'Preservada',respostas_complementares:{outro:'manter'}});
    assert.equal((await alterar([{tipo:'parecer_campo',id:'1.1.2',original:null,proposto:'Registro da pergunta'}])).rows[0].total,1);
    await assert.rejects(alterar([{tipo:'parecer_campo',id:'1.1.2',original:null,proposto:'Sobrescrita'}]), /alterada apos/);
    assert.deepEqual((await db.query('SELECT respostas_complementares FROM public.diagnostico_parecer WHERE diagnostico_id=$1',[diag])).rows[0].respostas_complementares,{outro:'manter','1.1.2':'Registro da pergunta'});
    await db.exec(fs.readFileSync('supabase/migrations/20261124222005_resumo_markdown.sql','utf8'));
    assert.equal((await db.query('SELECT sintese FROM public.diagnostico_parecer WHERE diagnostico_id=$1',[diag])).rows[0].sintese,'Atualizada');
  } finally { await db.close(); }
});
