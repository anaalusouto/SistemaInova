const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(require.resolve('@electric-sql/pglite', { paths: [path.resolve('node_modules/.cache/reordenacao-test')] }));
const sql = fs.readFileSync('supabase/migrations/20261201162644_lacunas_etapas_organizacao.sql', 'utf8');

test('migração preserva organizações, aceita reaplicação e rejeita coluna incompatível', async () => {
  const db = new PGlite();
  try {
    await db.exec("CREATE TABLE public.comunidades(id integer primary key, nome text); INSERT INTO public.comunidades VALUES (1, 'Exemplo');");
    await db.exec(sql);
    assert.deepEqual((await db.query('SELECT * FROM public.comunidades')).rows, [{ id: 1, nome: 'Exemplo', lacunas_etapas: null }]);
    await db.exec('UPDATE public.comunidades SET lacunas_etapas = true WHERE id = 1');
    await db.exec(sql);
    assert.equal((await db.query('SELECT lacunas_etapas FROM public.comunidades')).rows[0].lacunas_etapas, true);
    await db.exec('ALTER TABLE public.comunidades DROP COLUMN lacunas_etapas; ALTER TABLE public.comunidades ADD COLUMN lacunas_etapas text;');
    await assert.rejects(db.exec(sql), /incompatível/);
    assert.equal((await db.query('SELECT nome FROM public.comunidades')).rows[0].nome, 'Exemplo');
  } finally { await db.close(); }
});
