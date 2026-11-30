const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript'), React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
function carregar(file, mocks, cache = new Map()) {
  file = path.resolve(file); if (file.endsWith('.css')) return {};
  if (!path.extname(file)) file += fs.existsSync(file + '.tsx') ? '.tsx' : '.ts';
  if (cache.has(file)) return cache.get(file).exports;
  const mod = { exports: {} }; cache.set(file, mod);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', code)(r => r in mocks ? mocks[r] : r.startsWith('.') ? carregar(path.resolve(path.dirname(file), r), mocks, cache) : require(r), mod, mod.exports);
  return mod.exports;
}
test('novo contato contextual mostra o item e permite incluir ações; consulta não abre cadastro', () => {
  for (const readOnly of [false, true]) {
    const mocks = {
      '../../auth/authStore': { useAuth: () => ({ user: { displayName: 'Equipe' }, readOnly }), usePeople: () => [] },
      '../../audit/auditStore': { useAudit: () => ({ log() {} }) },
      '../../store': { useStore: () => ({ projects: [] }) },
      './useOrganizacoes': { useEscritaOrganizacao: () => ({}) },
      './useDestaque': { useDestaque: () => ({ ref: () => undefined, ativo: () => false }) },
      '../plano/CampoAnexo': { CampoAnexo: () => null, abrirAnexo() {} },
    };
    const { AbaRegistrosContato } = carregar('src/app/components/organizacoes/AbaRegistrosContato.tsx', mocks);
    const html = renderToStaticMarkup(React.createElement(AbaRegistrosContato, { org: { id: 'org', nome: 'Teste', registros: [], encaminhamentos: [] }, foco: null, aoVerEncaminhamentos() {}, iniciarNovo: true, contexto: { projetoId: 1, tipo: 'atividade', itemId: 'item', titulo: 'Oficina' } }));
    if (readOnly) assert.doesNotMatch(html, /Adicionar encaminhamento|Novo registro de contato/);
    else { assert.match(html, /atividade · Oficina/); assert.match(html, /Adicionar encaminhamento/); assert.match(html, /Participantes/); assert.match(html, /Assunto/); }
  }
});
