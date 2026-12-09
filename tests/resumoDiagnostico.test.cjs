const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function carregar(arquivo, mocks = {}, cache = new Map()) {
  arquivo = path.resolve(arquivo);
  if (!path.extname(arquivo)) arquivo += fs.existsSync(arquivo + ".tsx") ? ".tsx" : ".ts";
  if (cache.has(arquivo)) return cache.get(arquivo).exports;
  const m = { exports: {} };
  cache.set(arquivo, m);
  const code = ts.transpileModule(fs.readFileSync(arquivo, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  new Function("require", "module", "exports", code)(
    (r) =>
      r in mocks
        ? mocks[r]
        : r.startsWith(".")
          ? carregar(path.resolve(path.dirname(arquivo), r), mocks, cache)
          : require(r),
    m,
    m.exports,
  );
  return m.exports;
}
const helpers = carregar("src/app/diagnostic/resumoDiagnostico.ts");
test('editor usa os mesmos textos históricos mostrados no Resumo e preserva dados não editados', () => {
  const { analiseExibida, valorAnaliseParaSalvar, REFERENCIA_AGROMEL } = carregar('src/app/diagnostic/resumoReferencias.ts');
  const { AGROMEL_ID_REAVALIACAO_IEO } = carregar('src/app/diagnostic/validadeIeoCaderno.ts');
  const original = analiseExibida(AGROMEL_ID_REAVALIACAO_IEO, {}, []);
  assert.equal(original.sintese, REFERENCIA_AGROMEL.sintese);
  assert.match(original.consideracoesTecnicas, /O diagnóstico da AGROMEL revela/);
  const componente = fs.readFileSync('src/app/components/diagnostic/ResumoDiagnostico.tsx', 'utf8');
  const texto = componente.split('<div ref={conclusaoOriginal}')[1].split('</div> : <details')[0];
  const paragrafos = [...texto.matchAll(/<p>(.*?)<\/p>/g)].map(m => m[1].replace(/<[^>]+>/g, ''));
  assert.equal(original.consideracoesTecnicas, paragrafos.join('\n\n'));
  assert.equal(valorAnaliseParaSalvar(original.sintese, original.sintese, null), null);
  assert.equal(valorAnaliseParaSalvar('Texto revisado', original.sintese, null), 'Texto revisado');
  const registros = [{ codigo: 'E02', contexto: '', resposta: { valor: 'Destaque do caderno' } }];
  assert.equal(analiseExibida('outra', {}, registros).capacidades, 'Destaque do caderno');
  assert.equal(analiseExibida('outra', { capacidades: 'Parecer atual' }, registros).capacidades, 'Parecer atual');
});
test("IEO distribui as 25 questões nas cinco dimensões oficiais", () => {
  const { DIMENSOES_IEO_CADERNO, calcularIeoCaderno } = carregar("src/app/diagnostic/ieoCaderno.ts");
  assert.deepEqual(DIMENSOES_IEO_CADERNO.map(d => d.codigos), [
    ['Q01','Q02','Q03','Q04','Q05'], ['Q06','Q07','Q08','Q09','Q10'],
    ['Q11','Q12','Q13','Q14','Q15'], ['Q16','Q17','Q18','Q19','Q20'],
    ['Q21','Q22','Q23','Q24','Q25'],
  ]);
  const resultado = calcularIeoCaderno([{ codigo: 'Q22', contexto: '', resposta: { valor: '4' } }]);
  assert.deepEqual(resultado.porDimensao.map(d => d.media), [null, null, null, null, 4]);
});
const registro = (codigo, valor, relato = "", contexto = "") => ({
  codigo,
  contexto,
  resposta: { valor, relato, fonte: "", respondentes: "", selecoes: [] },
});

function resumo({ registros = [], historico = [], parecer = {}, matriz = [], chaves = [], falha = false, reactMock = React } = {}) {
  const consultas = {
    "diagnostico-matriz": matriz,
    "diagnostico-ieo": historico,
    "diagnostico-parecer": parecer,
  };
  const { ResumoDiagnostico } = carregar("src/app/components/diagnostic/ResumoDiagnostico.tsx", {
    react: reactMock,
    "../../diagnosticos.server": {},
    "@tanstack/react-query": {
      useQueryClient: () => ({ invalidateQueries() {} }),
      useMutation: () => ({}),
      useQuery: ({ queryKey }) => (chaves.push(queryKey), {
        data: consultas[queryKey[0]],
        error: falha && queryKey[0] === "diagnostico-parecer",
        refetch() {},
      }),
    },
    "./CadernoItens": { useCaderno: () => ({ data: registros, refetch() {} }) },
    "../organizacoes/useOrganizacoes": {
      useFichaOrganizacao: () => ({
        data: { nome: "Organização de teste", notas: [], registros: [], projetos: [] },
        refetch() {},
      }),
    },
    "../DocumentosRegistro": { DocumentosRegistro: () => null },
  });
  return renderToStaticMarkup(
    React.createElement(ResumoDiagnostico, { diagnosticoId: "d1", organizacaoId: "o1" }),
  );
}

test("resumo acompanha respostas salvas da matriz e distingue avaliações incompletas", () => {
  const chaves = [];
  const resposta = { funcaoId: "F01", experiencia: "Inicial", criticidade: "4" };
  const antes = resumo({ matriz: [resposta, { funcaoId: "F02", experiencia: null, criticidade: null }], chaves });
  assert.match(antes, /2 de 21 funções com resposta salva/);
  assert.match(antes, /Lacuna crítica: 1/);
  assert.match(antes, /Completar avaliação: 1/);
  assert.deepEqual(chaves.find(c => c[0] === "diagnostico-matriz"), ["diagnostico-matriz", "d1", "o1"]);
  const depois = resumo({ matriz: [{ ...resposta, experiencia: "Recorrente" }] });
  assert.match(depois, /Lacuna crítica: 0/);
  assert.match(depois, /Acompanhar: 1/);
  assert.match(depois, /1 de 21 funções com resposta salva/);
});

test("prioridades estratégicas aparecem em cartões e detalhes dimensionais começam recolhidos", () => {
  const html = resumo({ registros: [
    registro('PRIO1', 'Participação', 'Resultado desejado: Ampliar participação'),
    registro('PRIO2', 'Mercado', 'Resultado desejado: Diversificar canais'),
    registro('PRIO3', 'Gestão', 'Resultado desejado: Melhorar controles'),
  ] });
  assert.match(html, /Participação/);
  assert.match(html, /Ampliar participação/);
  assert.equal((html.match(/Ver detalhes/g) || []).length, 3);
  assert.match(html, /<details class="resumo-expansivel"><summary>Ver prioridades dimensionais<\/summary>/);
});

test("Resumo apresenta conclusão, gráfico/tabela de prioridades, prioridades estratégicas, metodologia e conclusão técnica nessa ordem", () => {
  const html = resumo();
  const secoes = [
    'aria-label="Conclusão geral do mapeamento"',
    'aria-label="Prioridades por dimensão"',
    'aria-label="Prioridades estratégicas"',
    'Prioridades dimensionais',
    'aria-label="Metodologia, vínculos e pendências"',
    'aria-label="Conclusão técnica completa"',
  ].map(texto => html.indexOf(texto));
  assert.ok(secoes.every((indice) => indice >= 0));
  assert.deepEqual(secoes, [...secoes].sort((a, b) => a - b));
});

test("IEO anterior com nota não é apresentado como resultado atual", () => {
  const html = resumo({ historico: [{ perguntaId: "1.1.1", nivel: 4 }] });
  assert.match(html, /Diagnóstico em revisão/);
  assert.match(html, /IEO atual está sem nota calculável/);
  assert.doesNotMatch(html, /Histórico — instrumento anterior/);
  const atual = html.split("Consultar IEO histórico")[0];
  assert.doesNotMatch(atual, /4,0/);
  assert.match(atual, /Sem nota calculável/);
  assert.doesNotMatch(atual, /0,0/);
});

test("pendência de remapeamento sai das prioridades e acompanha resultados históricos", () => {
  const html = resumo({
    registros: [
      registro("PRIO1", "Remapeamento dimensional pendente — referência R93bb0b3b"),
      registro("PRIO2", "Capital de giro"),
    ],
    historico: [{ perguntaId: "1.1.1", nivel: 2 }],
  });
  const prioridades = html
    .split('aria-label="Prioridades estratégicas"')[1]
    .split('</section>')[0];
  assert.match(prioridades, /Capital de giro/);
  assert.doesNotMatch(prioridades, /R93bb0b3b/);
  assert.match(prioridades, /Aguardando confirmação/);
  assert.match(html, /código:PRIO1/);
  assert.match(html, /R93bb0b3b/);
});

test("nota parcial mantém cobertura explícita e não cria faixas de classificação", () => {
  const html = resumo({ registros: [registro("Q01", "3"), registro("Q02", "NC")] });
  assert.match(html, /3,0/);
  assert.match(html, /Parcial/);
  assert.match(html, /não certificam a validação técnica/);
  assert.doesNotMatch(html, /Diagnóstico em revisão|Histórico — instrumento anterior/);
});

test("síntese abreviada mantém todos os parágrafos na conclusão completa", () => {
  const texto = "Potencial documentado. ".repeat(25) + "\n\nSegundo parágrafo integral.";
  const html = resumo({
    parecer: {
      sintese: texto,
      capacidades: "Capacidade registrada",
      fragilidades: "Fragilidade registrada",
    },
  });
  assert.match(html, /Ler conclusão completa/);
  assert.ok(html.includes(texto));
  assert.ok(
    html.indexOf("Prioridades estratégicas identificadas") < html.indexOf("Ler conclusão completa"),
  );
  assert.ok(html.includes(helpers.trechoExecutivo(texto)));
});

test("empates compartilham ordem e dimensões sem nota não recebem posição", () => {
  const origem = [{ media: null }, { media: 3 }, { media: 1 }, { media: 1 }];
  assert.deepEqual(
    helpers.ordenarDimensoes(origem).map((d) => [d.media, d.ordem]),
    [
      [1, 1],
      [1, 1],
      [3, 3],
      [null, null],
    ],
  );
  assert.equal(origem[0].media, null);
});

test("campos da prioridade exigem rótulos explícitos e preservam texto multilinha", () => {
  assert.deepEqual(
    helpers.camposDaPrioridade("Capital de giro para atender público e superar obstáculo."),
    {},
  );
  assert.deepEqual(
    helpers.camposDaPrioridade(
      "Mudança desejada: Ampliar vendas\ncom regularidade\nObstáculo: Caixa\nApoio necessário: Crédito\nPúblico beneficiado: Cooperados",
    ),
    {
      resultado: "Ampliar vendas\ncom regularidade",
      obstaculo: "Caixa",
      apoio: "Crédito",
      publico: "Cooperados",
    },
  );
  assert.equal(
    helpers.pendenciaDeRemapeamento("Tratar remapeamento dimensional pendente junto com crédito"),
    false,
  );
  assert.deepEqual(
    helpers
      .prioridadesDoCaderno([
        registro("PRIO1", "Crédito"),
        registro("PRIO2", null),
        registro("PRIO3", "Produto", "", "produto-1"),
        registro("Q01", "2"),
      ])
      .map((r) => r.codigo),
    ["PRIO1"],
  );
});

test("falha ao buscar parecer não é exibida como ausência de análise", () => {
  const html = resumo({ falha: true });
  assert.match(html, /role="alert"/);
  assert.match(html, /Tentar novamente/);
  assert.doesNotMatch(html, /Síntese executiva/);
});

test("impressão abre detalhes fechados e depois restaura o estado escolhido", () => {
  const eventos = new Map();
  const detalhes = [{ open: false }, { open: true }];
  const janelaAnterior = global.window;
  let limpar;
  global.window = {
    addEventListener: (nome, fn) => eventos.set(nome, fn),
    removeEventListener: nome => eventos.delete(nome),
  };
  try {
    resumo({ reactMock: { ...React,
      useEffect: fn => { limpar = fn(); },
      useRef: () => ({ current: { querySelectorAll: () => detalhes.filter(d => !d.open) } }),
    } });
    eventos.get('beforeprint')();
    assert.deepEqual(detalhes.map(d => d.open), [true, true]);
    eventos.get('beforeprint')();
    eventos.get('afterprint')();
    assert.deepEqual(detalhes.map(d => d.open), [false, true]);
    limpar();
    assert.equal(eventos.size, 0);
  } finally {
    if (janelaAnterior === undefined) delete global.window;
    else global.window = janelaAnterior;
  }
});
