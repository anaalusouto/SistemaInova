const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(require.resolve('@electric-sql/pglite', { paths: [path.resolve('node_modules/.cache/reordenacao-test')] }));
const sql = fs.readFileSync('supabase/migrations/20261202022712_acesso_conta_comunidade.sql', 'utf8');

test('vínculo preserva usuários existentes e recusa contas comunitárias sem comunidade ou com privilégio', async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE public.comunidades(id uuid PRIMARY KEY);
      CREATE TABLE public.usuarios(id uuid PRIMARY KEY, papel text NOT NULL, admin_override boolean NOT NULL DEFAULT false, tag_cesupa boolean NOT NULL DEFAULT false);
      INSERT INTO public.comunidades VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
      INSERT INTO public.usuarios(id,papel) VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','admin');`);
    await db.exec(sql);
    const anterior = (await db.query('SELECT tipo_acesso, comunidade_acesso_id FROM public.usuarios')).rows[0];
    assert.deepEqual(anterior, { tipo_acesso: 'interno', comunidade_acesso_id: null });
    await db.exec(sql);
    const base = "INSERT INTO public.usuarios(id,papel,admin_override,tag_cesupa,tipo_acesso,comunidade_acesso_id) VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc',";
    const org = "'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'";
    await assert.rejects(db.exec(`${base}'estagiario',false,false,'comunidade',NULL)`));
    await assert.rejects(db.exec(`${base}'admin',false,false,'comunidade',${org})`));
    await assert.rejects(db.exec(`${base}'estagiario',true,false,'comunidade',${org})`));
    await assert.rejects(db.exec(`${base}'estagiario',false,true,'comunidade',${org})`));
    await db.exec(`${base}'estagiario',false,false,'comunidade',${org})`);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.usuarios')).rows[0].n, 2);
  } finally { await db.close(); }
});

test('aplicação parcial acrescenta vínculo ausente e rejeita coluna incompatível sem remover dados', async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE public.comunidades(id uuid PRIMARY KEY);
      CREATE TABLE public.usuarios(id uuid PRIMARY KEY, papel text NOT NULL, admin_override boolean NOT NULL DEFAULT false, tag_cesupa boolean NOT NULL DEFAULT false, tipo_acesso text NOT NULL DEFAULT 'interno', comunidade_acesso_id uuid);
      INSERT INTO public.usuarios(id,papel) VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','admin');`);
    await db.exec(sql);
    const chaves = await db.query("SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid='public.usuarios'::regclass AND confrelid='public.comunidades'::regclass AND contype='f'");
    assert.equal(chaves.rows[0].n, 1);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.usuarios')).rows[0].n, 1);
    await db.exec('ALTER TABLE public.usuarios DROP CONSTRAINT usuarios_escopo_acesso_check; ALTER TABLE public.usuarios DROP COLUMN tipo_acesso; ALTER TABLE public.usuarios ADD COLUMN tipo_acesso integer;');
    await assert.rejects(db.exec(sql), /incompatíveis/);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.usuarios')).rows[0].n, 1);
  } finally { await db.close(); }
});
