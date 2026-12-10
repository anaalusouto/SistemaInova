const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function carregar(arquivo, mocks = {}, cache = new Map()) {
  arquivo = path.resolve(arquivo);
  if (!path.extname(arquivo)) arquivo += '.tsx';
  if (cache.has(arquivo)) return cache.get(arquivo).exports;
  const modulo = { exports: {} };
  cache.set(arquivo, modulo);
  const codigo = ts.transpileModule(fs.readFileSync(arquivo, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function('require', 'module', 'exports', codigo)(
    nome => nome in mocks ? mocks[nome] : nome.startsWith('.') ? carregar(path.resolve(path.dirname(arquivo), nome), mocks, cache) : require(nome),
    modulo,
    modulo.exports,
  );
  return modulo.exports;
}

const graficos = carregar('src/app/components/portfolio/GraficosAcompanhamento.tsx', {
  react: { useMemo: fn => fn() },
  recharts: Object.fromEntries(['Area','AreaChart','Bar','BarChart','CartesianGrid','Cell','LabelList','Legend','Pie','PieChart','ResponsiveContainer','Tooltip','XAxis','YAxis'].map(k => [k, () => null])),
  '../../lib/planoTrabalho': { faixaRisco: () => 'Baixo', riscoEmAberto: () => true, prazoDaMeta: meta => ({ fim: meta.plannedEnd ?? meta.deliverables?.[0]?.plannedEnd ?? null }) },
  '../../lib/resumoPlanoPortfolio': { conclusaoEtapas: p => p.testEtapas },
  '../../lib/conclusaoPlano': { resumirConclusao: atividades => ({ total: atividades.length, concluidas: atividades.filter(a => a.status === 'Concluído').length, concluido: atividades.length > 0 && atividades.every(a => a.status === 'Concluído') }) },
});

function projeto(id, { approved = 100, executed = 50, steps = { concluidas: 1, total: 2 }, approvedKnown = true, executedKnown = true } = {}) {
  return {
    id: `p-${id}`, code: `P-${id}`, org: `Org ${id}`, organizacao: { id: `org-${id}`, nome: `Organização ${id}` },
    budgetApproved: approved, budgetExecuted: executed, budgetApprovedInformado: approvedKnown, budgetExecutedInformado: executedKnown,
    financialItems: [], orcamentoNotas: [], risks: [], goals: [{ deliverables: [{ activities: Array.from({ length: steps.total }, (_, i) => ({ status: i < steps.concluidas ? 'Concluído' : 'A iniciar' })) }] }],
  };
}

test('controle de atividades classifica vencidas, hoje, concluídas e sem prazo sem duplicar', () => {
  const p = projeto('controle');
  p.goals[0].deliverables[0].activities = [
    { status: 'Concluído', plannedEnd: null },
    { status: 'Concluído', plannedEnd: '2026-10-01' },
    { status: 'Em andamento', plannedEnd: '2026-11-02', actualEnd: null },
    { status: 'A iniciar', plannedEnd: '2026-11-03' },
    { status: 'Em andamento', plannedEnd: '2026-11-04' },
    { status: 'A iniciar', plannedEnd: null },
    { status: 'A iniciar', plannedEnd: 'inválida' },
    { status: 'Em andamento', plannedEnd: '2026-11-01', actualEnd: '2026-11-02' },
  ];
  const resultado = graficos.dadosControleAtividades([p], new Date(2026, 10, 3));
  assert.deepEqual(resultado.totais.map(x => [x.faixa, x.quantidade]), [['Vencido', 2], ['No prazo', 2], ['Concluído', 2], ['Sem prazo', 2]]);
  assert.equal(resultado.conflitos.length, 1);
  assert.equal(resultado.linhas[0].total, 8);
});

test('datas antigas são exibidas separadamente e não impedem classificação por prazo', () => {
  const p = projeto('datas');
  p.goals[0].deliverables[0].activities = [
    { id: 'a', name: 'Data antiga', status: 'Em andamento', plannedEnd: '2026-11-01', actualEnd: null, conclusionDate: '13/12/2026' },
    { id: 'b', name: 'Data atual e antiga', status: 'A iniciar', plannedEnd: '2026-11-01', actualEnd: '2026-10-01', conclusionDate: '01/10/2026' },
    { id: 'c', name: 'Concluída', status: 'Concluído', plannedEnd: '2026-11-01', conclusionDate: '01/10/2026' },
    { id: 'd', name: 'Hoje', status: 'A iniciar', plannedEnd: '2026-11-03', conclusionDate: '03/11/2026' },
  ];
  const resultado = graficos.dadosControleAtividades([p], new Date(2026, 10, 3));
  assert.deepEqual(resultado.totais.map(x => [x.faixa, x.quantidade]), [['Vencido', 2], ['No prazo', 1], ['Concluído', 1], ['Sem prazo', 0]]);
  assert.equal(resultado.conflitos.length, 1);
  assert.deepEqual(resultado.datasAntigas.map(x => [x.atividade, x.data, x.fimRealizado]), [
    ['Data antiga', '13/12/2026', null], ['Data atual e antiga', '01/10/2026', '2026-10-01'], ['Hoje', '03/11/2026', null],
  ]);
});

test('alerta todos os conflitos sem retirar atividades da categoria pelo prazo', () => {
  const p = projeto('conflitos');
  p.goals[0].deliverables[0].activities = [
    { id: '1', name: 'Vencida', status: 'Em andamento', plannedEnd: '2026-11-01', actualEnd: '2026-10-01' },
    { id: '2', name: 'Hoje', status: 'A iniciar', plannedEnd: '2026-11-03', actualEnd: '2026-11-02' },
    { id: '3', name: 'Sem prazo', status: 'A iniciar', plannedEnd: null, actualEnd: '2026-12-01' },
    { id: '4', name: 'Concluída', status: 'Concluído', plannedEnd: '2026-11-01', actualEnd: '2026-10-01' },
    { id: '5', name: 'Apenas legado', status: 'A iniciar', plannedEnd: '2026-11-01', conclusionDate: '01/10/2026' },
  ];
  const r = graficos.dadosControleAtividades([p], new Date(2026, 10, 3));
  assert.deepEqual(r.totais.map(x => [x.faixa, x.quantidade]), [['Vencido', 2], ['No prazo', 1], ['Concluído', 1], ['Sem prazo', 1]]);
  assert.equal(r.linhas[0].total, 5);
  assert.deepEqual(r.conflitos.map(x => x.atividade), ['Vencida', 'Hoje', 'Sem prazo']);
  assert.equal(r.conflitos[2].fimPrevisto, null);
  assert.equal(r.datasAntigas.length, 1);
});

test('avanço inclui todas as organizações com ao menos uma medida, sem zeros fictícios ou limite de oito', () => {
  const projetos = Array.from({ length: 10 }, (_, i) => projeto(i + 1));
  projetos.push(
    projeto('etapas', { steps: { concluidas: 3, total: 4 }, approvedKnown: false, executedKnown: false }),
    projeto('financeiro', { steps: { concluidas: 0, total: 0 } }),
  );
  const linhas = graficos.dadosAvanco(projetos);
  assert.equal(linhas.length, 12);
  assert.equal(linhas.find(l => l.id === 'org-etapas').percentualAtividades, 75);
  assert.equal(linhas.find(l => l.id === 'org-etapas').percentualFinanceiro, null);
  assert.equal(linhas.find(l => l.id === 'org-financeiro').percentualAtividades, null);
  assert.equal(linhas.find(l => l.id === 'org-financeiro').percentualFinanceiro, 50);
});

test('mostra execução indisponível quando faltam dados em algum projeto', () => {
  const estimado = projeto('estimado', { approved: 200, executed: 0, executedKnown: false });
  const real = projeto('real', { approved: 100, executed: 0, executedKnown: true });
  real.organizacao = estimado.organizacao;
  const linha = graficos.dadosAvanco([estimado, real])[0];
  assert.equal(linha.projetosEstimados, 1);
  assert.equal(linha.percentualFinanceiro, null);
  assert.equal(linha.percentualAtividades, 50);
});

test('orçamento inclui todas as dotações não nulas e distingue parcial, zero e não informado', () => {
  const projetos = Array.from({ length: 10 }, (_, i) => projeto(i + 1));
  const parcialA = projeto('parcial-a', { approved: 25, executed: 0, executedKnown: false });
  const parcialB = projeto('parcial-b', { approved: 0, executed: 0, approvedKnown: false, executedKnown: false });
  parcialB.organizacao = parcialA.organizacao;
  projetos.push(parcialA, parcialB,
    projeto('sem-orcamento', { approved: 0, executed: 0, approvedKnown: false, executedKnown: false }),
    projeto('zero', { approved: 0, executed: 0 }),
  );
  const resumo = graficos.dadosOrcamentoOrganizacao(projetos);
  assert.equal(resumo.linhas.length, 11);
  const parcial = resumo.linhas.find(l => l.id === 'org-parcial-a');
  assert.equal(parcial.aprovados, 25);
  assert.equal(parcial.aprovadoCompleto, false);
  assert.equal(parcial.executados, null);
  assert.equal(resumo.semOrcamento, 1);
  assert.equal(resumo.orcamentoZero, 1);
});

test('previsto distribui o orçamento pelo período do projeto e executado vem das notas', () => {
  const projeto = {
    id: 'p-real', startDate: '2026-03-01', endDate: '2026-04-30', budgetApproved: 1000, budgetApprovedInformado: true, goals: [{ id: 'meta-1', plannedEnd: '2026-04-30', deliverables: [] }],
    orcamentoItens: [
      { id: 'i1', metaId: 'meta-1', valorPlanejado: 1000, valorProposto: 1300, situacao: 'Ativo', vigente: true, dataCompra: '2026-01-15' },
      { id: 'i2', metaId: null, valorPlanejado: 9000, valorProposto: 9000, situacao: 'Ativo', vigente: true },
      { id: 'i3', metaId: 'meta-2', valorPlanejado: 8000, valorProposto: 8000, situacao: 'Ativo', vigente: true },
    ],
    // Data/valor do orçamento legado não devem substituir o cronograma de metas nem as notas.
    financialItems: [{ date: '01/2026', plannedValue: 9000, executedValue: 9000 }],
    orcamentoNotas: [{ dataEmissao: '2026-02-10', valor: 250 }],
  };
  const serie = graficos.dadosMensais([projeto], false);
  assert.deepEqual(serie.anos, [2026]);
  assert.equal(serie.acumulados[0].previsto, null);
  assert.equal(serie.acumulados[1].executado, 250);
  assert.equal(serie.acumulados[2].previsto, 500);
  assert.equal(serie.acumulados[3].previsto, 1000);
  assert.equal(serie.acumulados[11].previsto, 1000);
  assert.equal(serie.previstosAlocados, 1);
  assert.equal(serie.previstosSemPrazo, 0);
});

test('acumula valores em ordem cronológica entre anos', () => {
  const serie = graficos.dadosMensais([{ goals: [], orcamentoItens: [], orcamentoNotas: [
    { dataEmissao: '2025-12-01', valor: 100 },
    { dataEmissao: '2026-01-01', valor: 50 },
  ] }], false);
  assert.equal(serie.acumulados[11].executado, 100);
  assert.equal(serie.acumulados[12].executado, 150);
  assert.match(serie.acumulados[12].mes, /2026/);
});

test('prazos incluem nomes das etapas apenas no recorte de um projeto', () => {
  const p = { goals: [{ deliverables: [
    { name: 'Compra de equipamentos', plannedEnd: '2026-11-10', activities: [] },
    { name: 'Capacitação', plannedEnd: null, activities: [] },
  ] }] };
  const data = new Date(2026, 10, 3);
  const unico = graficos.dadosPrazos([p], data);
  assert.deepEqual(unico.data.find(f => f.faixa === 'Até 30 dias').etapas, ['Compra de equipamentos']);
  assert.deepEqual(unico.data.find(f => f.faixa === 'Sem prazo').etapas, ['Capacitação']);
  const varios = graficos.dadosPrazos([p, p], data);
  assert.equal(varios.data.find(f => f.faixa === 'Até 30 dias').quantidade, 2);
  assert.deepEqual(varios.data.find(f => f.faixa === 'Até 30 dias').etapas, []);
});

test('distribuição de prazos agrupa projetos e separa organizações inteiramente sem prazo', () => {
  const a = projeto('a');
  a.goals[0].deliverables = [
    { name: 'Vencida', plannedEnd: '2026-10-01', activities: [{ status: 'A iniciar' }] },
    { name: 'Sem data', plannedEnd: null, activities: [{ status: 'A iniciar' }] },
    { name: 'Concluída', plannedEnd: '2026-10-01', activities: [{ status: 'Concluído' }] },
  ];
  const b = projeto('b');
  b.goals[0].deliverables = [{ name: 'Sem prazo', plannedEnd: null, activities: [] }];
  const c = projeto('c');
  c.organizacao = a.organizacao;
  c.goals[0].deliverables = [{ name: 'Futura', plannedEnd: '2026-11-20', activities: [] }];
  const resultado = graficos.prazosPorOrganizacao([a, b, c], new Date(2026, 10, 3));
  assert.equal(resultado.comPrazo.length, 1);
  assert.equal(resultado.comPrazo[0].total, 3);
  assert.equal(resultado.comPrazo[0].Vencidas, 1);
  assert.equal(resultado.comPrazo[0]['Até 30 dias'], 1);
  assert.equal(resultado.comPrazo[0]['Sem prazo'], 1);
  assert.equal(resultado.semPrazo[0].nome, 'Organização b');
});

test('sinaliza apenas organizações que foram marcadas com lacunas pela equipe', () => {
  const comLacunas = projeto('lacunas');
  comLacunas.organizacao.lacunasEtapas = true;
  comLacunas.risks = [{ severity: 1, category: 'Operacional' }];
  const naoAvaliada = projeto('pendente');
  naoAvaliada.risks = [{ severity: 1, category: 'Operacional' }];
  const semLacunas = projeto('sem');
  semLacunas.organizacao.lacunasEtapas = false;
  semLacunas.risks = [{ severity: 1, category: 'Operacional' }];
  const linhas = graficos.dadosRiscos([comLacunas, naoAvaliada, semLacunas]).porOrganizacao;
  assert.match(linhas.find(l => l.id === 'org-lacunas').label, /^⚠/);
  assert.equal(linhas.find(l => l.id === 'org-pendente').lacunas, 'Não avaliado');
  assert.equal(linhas.find(l => l.id === 'org-sem').lacunas, 'Sem lacunas identificadas');
});
