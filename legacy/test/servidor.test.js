// Configuração do servidor: segredo do JWT e arquivos servidos.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { temBanco, subirServidor } = require('./helpers');

// Valor que ficava fixo no código quando JWT_SECRET não estava definido.
const SEGREDO_ANTIGO = 'mude-isso-em-producao-defina-JWT_SECRET';

describe('servidor', { skip: !temBanco && 'defina TEST_DATABASE_URL' }, () => {
  let t, admin;

  before(async () => {
    t = await subirServidor({ semJwtSecret: true });
    admin = await t.criarUsuario('admin');
  });
  after(async () => { if (t) await t.fechar(); });

  test('sem JWT_SECRET, um token forjado com o segredo do código-fonte é recusado', async () => {
    const forjado = jwt.sign({ sub: admin.id, perfil: 'admin' }, SEGREDO_ANTIGO);
    const r = await t.api('GET', '/api/auth/usuarios', forjado);
    assert.equal(r.status, 401);
  });

  test('sem JWT_SECRET, tokens emitidos pelo próprio servidor continuam valendo', async () => {
    const r = await t.api('GET', '/api/auth/me', admin.token);
    assert.equal(r.status, 200);
  });

  test('código do servidor, dependências e testes não são servidos', async () => {
    for (const caminho of ['/server.js', '/regras.js', '/package.json', '/package-lock.json',
                           '/test/helpers.js', '/server%2Ejs', '/SERVER.JS', '/vendor/../server.js']) {
      const r = await fetch(t.base + caminho);
      assert.equal(r.status, 404, caminho);
    }
  });

  test('páginas e arquivos públicos continuam sendo servidos', async () => {
    for (const caminho of ['/', '/index.html', '/login.html', '/dashboard.html', '/usuarios.html',
                           '/auditoria.html', '/bairros-jp.js', '/vendor/leaflet.js', '/vendor/leaflet.css']) {
      const r = await fetch(t.base + caminho);
      assert.equal(r.status, 200, caminho);
    }
  });
});
