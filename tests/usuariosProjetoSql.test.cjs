const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { PGlite } = require(require.resolve('@electric-sql/pglite', { paths: [path.resolve('node_modules/.cache/reordenacao-test')] }));

test('tag não altera papel e vínculos preservam equipe legada e resistem à reaplicação', async () => {
  const db = new PGlite(), migration = '20261130132517_usuarios_projetos_cesupa.sql';
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      CREATE SCHEMA realtime; CREATE FUNCTION realtime.send(jsonb,text,text,boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;`);
    for (const file of fs.readdirSync('supabase/migrations').filter(f => f.endsWith('.sql') && f !== migration).sort()) await db.exec(fs.readFileSync(path.join('supabase/migrations', file), 'utf8'));
    await db.exec(`INSERT INTO comunidades(id,code,nome) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','orgteste','Org');
      INSERT INTO projetos(id,code,nome,comunidade_id) OVERRIDING SYSTEM VALUE VALUES (9292,'teste-9292','Projeto','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
      INSERT INTO usuarios(id,login,senha_hash,nome_exibicao,papel) VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','conta-teste','hash','Pessoa','visualizador');
      INSERT INTO projeto_equipe(projeto_id,nome) VALUES (9292,'Nome histórico');
      ALTER TABLE usuarios ADD COLUMN tag_cesupa boolean NOT NULL DEFAULT false;`);
    const sql = fs.readFileSync(path.join('supabase/migrations', migration), 'utf8');
    await db.exec(sql);
    await db.exec("UPDATE usuarios SET tag_cesupa=true WHERE login='conta-teste'; INSERT INTO projeto_usuarios(projeto_id,usuario_id) VALUES (9292,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');");
    await assert.rejects(db.exec("INSERT INTO projeto_usuarios(projeto_id,usuario_id) VALUES (9292,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')"), /duplicate key/);
    await db.exec(sql);
    assert.deepEqual((await db.query("SELECT papel::text,tag_cesupa FROM usuarios WHERE login='conta-teste'")).rows[0], { papel:'visualizador', tag_cesupa:true });
    assert.equal((await db.query('SELECT nome FROM projeto_equipe WHERE projeto_id=9292')).rows[0].nome, 'Nome histórico');
    assert.equal((await db.query('SELECT count(*)::int n FROM projeto_usuarios WHERE projeto_id=9292')).rows[0].n, 1);
    assert.equal((await db.query("SELECT has_table_privilege('anon','public.projeto_usuarios','SELECT') AS permitido")).rows[0].permitido, false);
  } finally { await db.close(); }
});
