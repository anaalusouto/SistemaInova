const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const XLSX = require('xlsx');

function ambiente({ metas = [], itens = [], consulta = false, semMigracao = false, falhaRpc = null } = {}) {
  const tabelas = { metas: structuredClone(metas), orcamento_itens: structuredClone(itens).map(i => ({ vigente: true, ...i })), orcamento_importacoes: [], orcamento_item_historico: [] };
  const escritas = [];
  const cache = new Map(); let sequencia = 0;
  const db = { from(tabela) {
    const filtros = []; let operacao; let payload; let limite; let singular = false;
    const resposta = () => {
      if (tabela === 'orcamento_itens' && semMigracao) return { data: null, error: { message: 'meta_id não existe' } };
      const rows = tabelas[tabela] ?? [];
      let encontrados = rows.filter(r => filtros.every(([k, v]) => r[k] === v));
      if (operacao === 'insert') {
        encontrados = (Array.isArray(payload) ? payload : [payload]).map(p => ({ id: `id-${++sequencia}`, ...structuredClone(p) }));
        rows.push(...encontrados); escritas.push({ tabela, operacao, payload: structuredClone(payload) });
      } else if (operacao === 'update') {
        encontrados.forEach(r => Object.assign(r, structuredClone(payload))); escritas.push({ tabela, operacao, payload: structuredClone(payload) });
      }
      if (limite) encontrados = encontrados.slice(-limite);
      return { data: singular ? encontrados[0] : structuredClone(encontrados), error: null };
    };
    const builder = {
      select() { return this; }, eq(k, v) { filtros.push([k, v]); return this; }, order() { return this; },
      limit(n) { limite = n; return this; }, insert(p) { operacao = 'insert'; payload = p; return this; },
      update(p) { operacao = 'update'; payload = p; return this; }, single() { singular = true; return Promise.resolve(resposta()); },
      then(resolve, reject) { return Promise.resolve(resposta()).then(resolve, reject); },
    }; return builder;
  }, async rpc(nome, args) {
    assert.equal(nome, 'salvar_versao_orcamento');
    if (falhaRpc) return { data:null, error:falhaRpc };
    // O SQL real é exercitado em scripts/testarOrcamentoSql.mjs. Aqui
    // verificamos parsing XLSX, resolução de metas e payload da transação.
    escritas.push({ rpc: nome, payload: structuredClone(args) });
    const versao = tabelas.orcamento_importacoes.length + 1;
    tabelas.orcamento_importacoes.push({ id: `imp-${versao}`, projeto_id: args.p_projeto, versao });
    let incluidos = 0; let alterados = 0;
    const ids = new Set();
    for (const i of args.p_itens) {
      if (i.meta_nova) {
        let meta = tabelas.metas.find(m => m.nome === i.meta_nova && m.projeto_id === args.p_projeto);
        if (!meta) { meta = { id: `meta-${++sequencia}`, projeto_id: args.p_projeto, nome: i.meta_nova, ordem: tabelas.metas.length + 1 }; tabelas.metas.push(meta); }
        i.meta_id = meta.id;
      }
      let existente = tabelas.orcamento_itens.find(r => r.id === i.id);
      if (!existente) { existente = { id: `item-${++sequencia}`, projeto_id: args.p_projeto, vigente: true, valor_executado: null }; tabelas.orcamento_itens.push(existente); incluidos++; }
      else if (Number(existente.valor_proposto) !== i.valor_proposto || existente.meta_id !== i.meta_id) alterados++;
      const { id: ignorado, ...campos } = i;
      Object.assign(existente, campos); ids.add(existente.id);
    }
    const ausentes = tabelas.orcamento_itens.filter(i => i.vigente && !ids.has(i.id));
    ausentes.forEach(i => { i.vigente = false; });
    return { data: { incluidos, alterados, ausentes: ausentes.length, versao }, error: null };
  } };
  function carregar(arquivo) {
    const absoluto = path.resolve(__dirname, '..', arquivo.endsWith('.ts') ? arquivo : `${arquivo}.ts`);
    if (cache.has(absoluto)) return cache.get(absoluto).exports;
    const mod = { exports: {} }; cache.set(absoluto, mod);
    const code = ts.transpileModule(fs.readFileSync(absoluto, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    new Function('require', 'module', 'exports', code)(request => {
      if (request === 'xlsx') return XLSX;
      if (request === '@tanstack/react-start') return { createServerFn: () => {
        const fn = { validator() { return fn; }, handler(h) { return args => h(args); } }; return fn;
      } };
      if (request.endsWith('/client.server')) return { supabaseAdmin: db };
      if (request === './sessao.server') return { exigirEscrita: async () => { if (consulta) throw new Error('Sem permissão'); return { displayName: 'Teste' }; } };
      return carregar(path.resolve(path.dirname(absoluto), request));
    }, mod, mod.exports); return mod.exports;
  }
  return { api: carregar('src/app/orcamentoImportacao.server'), carregar, tabelas, escritas };
}
function arquivo(linhas) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Meta', 'Grupo', 'Categoria', 'Descrição', 'Qtd.', 'Unidade', 'Qtd. de unidades', 'Valor unitário', 'Total'], ...linhas]), 'Orçamento');
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
}
const linha = (meta, descricao) => [meta, 'Materiais', 'Consumo', descricao, 1, 'un', 1, 10, 10];
async function importar(a, dataUrl, metasPorLinha) {
  const previa = await a.api.lerPlanilha({ data: { projetoId: 7, dataUrl, metasPorLinha } });
  const resultado = await a.api.aplicarImportacao({ data: { projetoId: 7, dataUrl, nomeArquivo: 'teste.xlsx', aba: previa.aba, mapeamento: previa.mapeamento, linhaCabecalho: previa.linhaCabecalho, antes: previa.antes, decisaoJustificada: '', metasPorLinha } });
  return resultado;
}

test('leitura XLSX liga meta existente e anuncia nova meta sem escrever; confirmação cria uma vez e vincula todos os itens', async () => {
  const a = ambiente({ metas: [{ id: 'meta-a', projeto_id: 7, nome: 'Estruturação', ordem: 1 }] });
  const dataUrl = arquivo([linha('Meta 1', 'Computador'), linha('Meta 2 — Capacitação', 'Curso'), linha('', 'Material do curso')]);
  const previa = await a.api.lerPlanilha({ data: { projetoId: 7, dataUrl } });
  assert.equal(previa.vinculosMetas[0].metaId, 'meta-a');
  assert.equal(previa.vinculosMetas[1].criarMeta, 'Meta 2 — Capacitação');
  assert.equal(previa.vinculosMetas[2].criarMeta, 'Meta 2 — Capacitação');
  assert.deepEqual(a.escritas, []);
  await importar(a, dataUrl);
  assert.equal(a.tabelas.metas.length, 2);
  assert.equal(a.tabelas.orcamento_itens[0].meta_id, 'meta-a');
  assert.equal(a.tabelas.orcamento_itens[1].meta_id, a.tabelas.metas[1].id);
  assert.equal(a.tabelas.orcamento_itens[2].meta_id, a.tabelas.metas[1].id);
  const repetida = await importar(a, dataUrl);
  assert.equal(repetida.incluidos, 0); assert.equal(repetida.alterados, 0);
  assert.equal(a.tabelas.metas.length, 2); assert.equal(a.tabelas.orcamento_itens.length, 3);
});

test('reconhece títulos de seção e prioriza o nome da meta após reordenação', async () => {
  const a = ambiente({ metas: [
    { id: 'infra', projeto_id: 7, nome: 'Infraestrutura', ordem: 1 },
    { id: 'curso', projeto_id: 7, nome: 'Capacitação', ordem: 2 },
  ] });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Grupo', 'Categoria', 'Descrição', 'Qtd.', 'Unidade', 'Qtd. de unidades', 'Valor unitário', 'Total'],
    ['Meta 1 — Capacitação'],
    ['Materiais', 'Consumo', 'Apostilas', 1, 'un', 1, 10, 10],
    ['Materiais', 'Consumo', 'Livros', 1, 'un', 1, 10, 10],
    ['Meta 1 — Infraestrutura'],
    ['Obras', 'Consumo', 'Tinta', 1, 'un', 1, 10, 10],
  ]), 'Orçamento');
  const dataUrl = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const previa = await a.api.lerPlanilha({ data: { projetoId: 7, dataUrl } });
  assert.deepEqual(previa.previa.rejeitadas, []);
  assert.deepEqual(previa.vinculosMetas.map(v => v.metaId), ['curso', 'curso', 'infra']);
  assert.deepEqual(a.escritas, []);
  await importar(a, dataUrl);
  assert.deepEqual(a.tabelas.orcamento_itens.map(i => i.meta_id), ['curso', 'curso', 'infra']);
});

test('reconhece coluna sem cabeçalho e bloco de meta delimitado por subtotal', async () => {
  const a = ambiente({ metas: [{ id: 'm1', projeto_id: 7, nome: 'Primeira', ordem: 1 }, { id: 'm2', projeto_id: 7, nome: 'Segunda', ordem: 2 }] });
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['', 'Categoria', 'Descrição', 'Qtd.', 'Unidade', 'Qtd. de unidades', 'Valor unitário', 'Total'],
    ['META 1', 'Consumo', 'Item A', 1, 'un', 1, 10, 10],
    ['', '', '', '', '', '', '', 0],
    ['Subtotal da Etapa 1', '', '', '', '', '', '', 10],
    ['', 'Consumo', 'Item B', 1, 'un', 1, 10, 10],
    ['META 2', 'Consumo', 'Item C', 1, 'un', 1, 10, 10],
    ['Subtotal da Etapa 2', '', '', '', '', '', '', 20],
  ]);
  ws.H3 = { t: 'n', v: 0, f: 'D3*F3*G3' };
  XLSX.utils.book_append_sheet(wb, ws, 'Orçamento');
  const dataUrl = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const previa = await a.api.lerPlanilha({ data: { projetoId: 7, dataUrl } });
  assert.deepEqual(previa.previa.rejeitadas, []);
  assert.deepEqual(previa.vinculosMetas.map(v => v.metaId), ['m1', 'm2', 'm2']);
  assert.deepEqual(a.escritas, []);
  await importar(a, dataUrl);
  assert.deepEqual(a.tabelas.orcamento_itens.map(i => i.meta_id), ['m1', 'm2', 'm2']);
});

test('zero digitado em linha sem descrição não é descartado como fórmula vazia', async () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Meta', 'Categoria', 'Descrição', 'Qtd.', 'Unidade', 'Qtd. de unidades', 'Valor unitário', 'Total'],
    ['', '', '', '', '', '', '', 0],
  ]), 'Orçamento');
  const a = ambiente();
  const previa = await a.api.lerPlanilha({ data: { projetoId: 7, dataUrl: XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) } });
  assert.deepEqual(previa.previa.rejeitadas.map(r => r.linhaPlanilha), [2]);
  assert.deepEqual(a.escritas, []);
});

test('somente linhas rejeitadas explicitamente revisadas podem ser ignoradas, com registro na importação', async () => {
  const a = ambiente({ metas: [{ id: 'm1', projeto_id: 7, nome: 'Meta 1', ordem: 1 }] });
  const dataUrl = arquivo([linha('Meta 1', 'Item válido'), ['Meta 1', '', '', '5.4', '', '', '', '', 0]]);
  const previa = await a.api.lerPlanilha({ data: { projetoId: 7, dataUrl } });
  const input = { projetoId: 7, dataUrl, nomeArquivo: 'teste.xlsx', aba: previa.aba, mapeamento: previa.mapeamento, linhaCabecalho: previa.linhaCabecalho, antes: previa.antes, decisaoJustificada: '' };
  assert.deepEqual(previa.previa.rejeitadas.map(r => r.linhaPlanilha), [3]);
  for (const linhasRejeitadasIgnoradas of [undefined, [], [2], [3, 3], [3, 999]]) {
    await assert.rejects(a.api.aplicarImportacao({ data: { ...input, linhasRejeitadasIgnoradas } }), /linha rejeitada/i);
    assert.deepEqual(a.escritas, []);
  }
  await a.api.aplicarImportacao({ data: { ...input, linhasRejeitadasIgnoradas: [3] } });
  assert.equal(a.tabelas.orcamento_itens.length, 1);
  assert.equal(a.tabelas.orcamento_itens[0].item, 'Item válido');
  const resumo = a.escritas[0].payload.p_importacao.resumo;
  assert.equal(resumo.linhasRejeitadasIgnoradas[0].linhaPlanilha, 3);
  assert.match(resumo.linhasRejeitadasIgnoradas[0].motivo, /numeração/);
});

test('planilha real de Nova Betel: prévia e confirmação simulada sem gravar dados reais', { skip: !process.env.PLANILHA_ORCAMENTO_REAL }, async () => {
  // O projeto tem quatro metas cadastradas; a quinta só existe no arquivo.
  const a = ambiente({ metas: Array.from({ length: 4 }, (_, i) => ({ id: `meta-${i + 1}`, projeto_id: 7, nome: `Meta ${i + 1}`, ordem: i + 1 })) });
  const dataUrl = fs.readFileSync(process.env.PLANILHA_ORCAMENTO_REAL).toString('base64');
  const previa = await a.api.lerPlanilha({ data: { projetoId: 7, dataUrl } });
  assert.equal(previa.previa.itens.length, 28);
  assert.equal(previa.previa.somaDosItens, 200000);
  assert.deepEqual(previa.previa.rejeitadas.map(r => r.linhaPlanilha), [49]);
  for (const v of previa.vinculosMetas) {
    const esperada = v.linhaPlanilha <= 11 ? 1 : v.linhaPlanilha <= 24 ? 2 : v.linhaPlanilha <= 29 ? 3 : v.linhaPlanilha <= 43 ? 4 : 5;
    if (esperada === 5) {
      assert.equal(v.metaId, null, `Linha ${v.linhaPlanilha}`);
      assert.equal(v.criarMeta, 'META 5', `Linha ${v.linhaPlanilha}`);
    } else assert.equal(v.metaId, `meta-${esperada}`, `Linha ${v.linhaPlanilha}`);
  }
  assert.deepEqual(previa.previa.itens.filter(i => i.divergencias.length).map(i => i.linhaPlanilha), []);
  assert.deepEqual(a.escritas, []);
  await a.api.aplicarImportacao({ data: { projetoId: 7, dataUrl, nomeArquivo: 'teste.xlsx', aba: previa.aba,
    mapeamento: previa.mapeamento, linhaCabecalho: previa.linhaCabecalho, antes: previa.antes,
    decisaoJustificada: '', linhasRejeitadasIgnoradas: [49] } });
  assert.equal(a.tabelas.orcamento_itens.length, 28);
  assert.equal(a.tabelas.metas.length, 5);
  assert.equal(a.escritas[0].payload.p_importacao.resumo.linhasRejeitadasIgnoradas[0].linhaPlanilha, 49);
});

test('nova planilha substitui itens ausentes, inclusive executados, sem somar versões e sem apagar registros', async () => {
  const a = ambiente({ metas: [{ id: 'meta-a', projeto_id: 7, nome: 'Meta 1', ordem: 1 }] });
  await importar(a, arquivo([linha('Meta 1','Antigo')]));
  const antigo = a.tabelas.orcamento_itens[0]; antigo.valor_executado = 5;
  await importar(a, arquivo([linha('Meta 1','Novo')]));
  assert.equal(a.tabelas.orcamento_itens.length,2);
  assert.equal(antigo.vigente,false); assert.equal(antigo.valor_executado,5);
  const totais = a.carregar('src/app/lib/orcamento').totaisDoOrcamento(a.tabelas.orcamento_itens.map(i => ({ vigente:i.vigente, valorProposto:i.valor_proposto, situacao:'Ativo', valorExecutado:i.valor_executado })));
  assert.equal(totais.proposto,10); assert.equal(totais.ativo,10);
});

test('edição manual altera o item existente e preserva execução; inclusão repetida e edição obsoleta são recusadas', async () => {
  const a = ambiente({ metas: [{ id:'meta-a', projeto_id:7, nome:'Meta 1', ordem:1 }] });
  await importar(a, arquivo([linha('Meta 1','Computador')]));
  const row = a.tabelas.orcamento_itens[0]; row.valor_executado = 5;
  const anterior = { metaId:row.meta_id, grupo:row.grupo, categoria:row.categoria, descricao:row.item,
    qtd:row.qtd, unidade:row.unidade, qtdUnidades:row.qtd_unidades, valorUnitario:row.valor_unitario, valorProposto:row.valor_proposto };
  const api = a.carregar('src/app/orcamentoRevisao.server');
  const item = { ...anterior, valorUnitario:20, valorProposto:20 };
  await api.salvarPlanejado({data:{projetoId:7,itemId:row.id,item,anterior}});
  assert.equal(row.valor_proposto,20); assert.equal(row.valor_executado,5);
  assert.equal(a.tabelas.orcamento_itens.length,1);
  await assert.rejects(api.salvarPlanejado({data:{projetoId:7,itemId:row.id,item,anterior}}),/alterado/);
  await assert.rejects(api.salvarPlanejado({data:{projetoId:7,itemId:null,item,anterior:null}}),/Já existe/);
  await api.salvarPlanejado({data:{projetoId:7,itemId:null,item:{...item,descricao:'Material adicional'},anterior:null}});
  assert.equal(a.tabelas.orcamento_itens.filter(i=>i.vigente).length,2);
});

test('edição mantém itens legados repetidos por ID e recusa criar novas repetições mesmo sem chave armazenada', async () => {
  const input={metaId:'meta-a',grupo:'Grupo',categoria:'Consumo',descricao:'Item repetido',qtd:1,unidade:'un',qtdUnidades:1,valorUnitario:10,valorProposto:10};
  const row = { projeto_id:7,meta_id:'meta-a',grupo:'Grupo',categoria:'Consumo',item:'Item repetido',qtd:1,unidade:'un',qtd_unidades:1,valor_unitario:10,valor_proposto:10,valor_executado:3,chave_origem:null };
  const a=ambiente({itens:[{...row,id:'a'},{...row,id:'b'}]});
  const salvar=a.carregar('src/app/orcamentoRevisao.server').salvarPlanejado;
  await salvar({data:{projetoId:7,itemId:'a',item:{...input,valorProposto:25},anterior:input}});
  assert.equal(a.tabelas.orcamento_itens.find(i=>i.id==='a').valor_proposto,25);
  assert.equal(a.tabelas.orcamento_itens.find(i=>i.id==='b').valor_proposto,10);
  assert.equal(a.tabelas.orcamento_itens.find(i=>i.id==='a').valor_executado,3);
  await salvar({data:{projetoId:7,itemId:null,item:{...input,descricao:'Outro item'},anterior:null}});
  await assert.rejects(salvar({data:{projetoId:7,itemId:null,item:input,anterior:null}}),/Já existe/);
  const outro=a.tabelas.orcamento_itens.find(i=>i.item==='Outro item');
  await assert.rejects(salvar({data:{projetoId:7,itemId:outro.id,item:input,anterior:{...input,descricao:'Outro item'}}}),/Já existe/);
});

test('erro de duplicidade não orienta reinstalar migração; falta de estrutura recebe orientação específica', async () => {
  for (const code of ['P0001','PGRST202']) {
    const a = ambiente({metas:[{id:'meta-a',projeto_id:7,nome:'Meta 1',ordem:1}],falhaRpc:{code,message:code==='P0001'?'Há itens repetidos.':'Função ausente.'}});
    const input={metaId:'meta-a',grupo:'Grupo',categoria:'Consumo',descricao:'Item',qtd:1,unidade:'un',qtdUnidades:1,valorUnitario:10,valorProposto:10};
    for (const salvar of [
      () => a.carregar('src/app/orcamentoRevisao.server').salvarPlanejado({data:{projetoId:7,itemId:null,item:input,anterior:null}}),
      () => importar(a,arquivo([linha('Meta 1','Item')])),
    ]) {
      await assert.rejects(salvar(), e => {
        assert.doesNotMatch(e.message,/0022/);
        assert.equal(e.message.includes('estrutura do banco'),code==='PGRST202');
        return true;
      });
    }
  }
});

test('edição manual recusa números inválidos, IDs fora do projeto e perfil de consulta antes de gravar', async () => {
  const input={metaId:'meta-a',grupo:'Grupo',categoria:'Consumo',descricao:'Item',qtd:1,unidade:'un',qtdUnidades:1,valorUnitario:10,valorProposto:10};
  for (const valor of [NaN,Infinity,-1,'10']) {
    const a=ambiente();
    await assert.rejects(a.carregar('src/app/orcamentoRevisao.server').salvarPlanejado({data:{projetoId:7,itemId:null,item:{...input,valorProposto:valor},anterior:null}}),/número/);
    assert.deepEqual(a.escritas,[]);
  }
  const a=ambiente();
  await assert.rejects(a.carregar('src/app/orcamentoRevisao.server').salvarPlanejado({data:{projetoId:7,itemId:'outro',item:input,anterior:input}}),/não pertence/);
  const consulta=ambiente({consulta:true});
  await assert.rejects(consulta.carregar('src/app/orcamentoRevisao.server').salvarPlanejado({data:{projetoId:7,itemId:null,item:input,anterior:null}}),/permissão/);
  assert.deepEqual(consulta.escritas,[]);
});

test('reimportação vincula item legado mesmo sem mudança de valor e preserva execução e notas', async () => {
  const a = ambiente({ metas: [{ id: 'meta-a', projeto_id: 7, nome: 'Estruturação', ordem: 1 }], itens: [{ id: 'item-a', projeto_id: 7, chave_origem: 'materiais|consumo|computador', item: 'Computador', valor_proposto: 10, valor_executado: 5, situacao: 'Ativo', data_compra: '2026-10-01', justificativa_diferenca: 'Compra parcial', risco_id: 'risco-a', meta_id: null }] });
  const resultado = await importar(a, arquivo([linha('Meta 1', 'Computador')]));
  assert.equal(resultado.alterados, 1);
  const item = a.tabelas.orcamento_itens[0];
  assert.equal(item.meta_id, 'meta-a'); assert.equal(item.valor_executado, 5);
  assert.equal(item.data_compra, '2026-10-01'); assert.equal(item.justificativa_diferenca, 'Compra parcial'); assert.equal(item.risco_id, 'risco-a');
});

test('ID de meta de outro projeto, referência ausente e falta da migração recusam antes de qualquer escrita', async () => {
  for (const caso of ['outro-projeto', 'sem-referencia', 'sem-migracao']) {
    const a = ambiente({ metas: [], semMigracao: caso === 'sem-migracao' });
    const dataUrl = arquivo([linha(caso === 'sem-referencia' ? '' : 'Meta 1', 'Computador')]);
    const executar = caso === 'outro-projeto' ? () => importar(a, dataUrl, { 2: 'meta-de-outro-projeto' }) : () => importar(a, dataUrl);
    await assert.rejects(executar(), /meta|migração/i); assert.deepEqual(a.escritas, []);
  }
});

test('nomes ambíguos não escolhem a primeira meta e perfil de consulta não importa', async () => {
  const a = ambiente({ metas: [{ id: 'a', projeto_id: 7, nome: 'Capacitação', ordem: 1 }, { id: 'b', projeto_id: 7, nome: 'Capacitação', ordem: 2 }] });
  await assert.rejects(() => importar(a, arquivo([linha('Capacitação', 'Curso')])), /Mais de uma meta/);
  assert.deepEqual(a.escritas, []);
  const conflitante = ambiente();
  await assert.rejects(() => importar(conflitante, arquivo([linha('Meta 2 — Curso', 'Curso'), linha('Meta 2 — Infraestrutura', 'Material')])), /nomes diferentes/);
  assert.deepEqual(conflitante.escritas, []);
  const consulta = ambiente({ consulta: true });
  await assert.rejects(() => importar(consulta, arquivo([linha('Meta 1', 'Curso')])), /Sem permissão/);
  assert.deepEqual(consulta.escritas, []);
});
