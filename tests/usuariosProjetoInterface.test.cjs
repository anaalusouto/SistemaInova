const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), ts = require('typescript'), React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

test('projeto exibe tag e apenas perfis de escrita podem gerenciar membros', () => {
  for (const readOnly of [true, false]) {
    const mod = { exports:{} };
    const js = ts.transpileModule(fs.readFileSync('src/app/components/project-tabs/UsuariosDoProjeto.tsx','utf8'), { compilerOptions: { module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2022 } }).outputText;
    new Function('require','module','exports',js)(r => {
      if (r === '@tanstack/react-query') return { useQuery:() => ({data:['u1']}), useQueryClient:() => ({invalidateQueries:async()=>{}}) };
      if (r === '../../auth/authStore') return { useAuth:() => ({readOnly,people:[{id:'u1',displayName:'Pessoa',tagCesupa:true},{id:'u2',displayName:'Outra',tagCesupa:false}]}) };
      if (r === '../../projetoUsuarios.server') return {};
      return require(r);
    },mod,mod.exports);
    const html=renderToStaticMarkup(React.createElement(mod.exports.UsuariosDoProjeto,{projetoId:1}));
    assert.match(html,/Pessoa/); assert.match(html,/CESUPA/);
    if(readOnly) assert.doesNotMatch(html,/Vincular usuário|Desvincular/);
    else { assert.match(html,/Vincular usuário/); assert.match(html,/Desvincular/); }
  }
});
