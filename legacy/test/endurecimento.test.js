// Cabeçalhos de segurança e respostas de erro sem detalhes internos.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { temBanco, subirServidor } = require('./helpers');

describe('endurecimento', { skip: !temBanco && 'defina TEST_DATABASE_URL' }, () => {
  let t, gestor;

  before(async () => {
    delete process.env.TRUST_PROXY; // estes testes conferem o comportamento padrão
    t = await subirServidor();
    gestor = await t.criarUsuario('gestor', { empresa: 'Empresa A' });
  });
  after(async () => { if (t) await t.fechar(); });

  test('páginas e API saem com os cabeçalhos de segurança', async () => {
    for (const caminho of ['/', '/login.html', '/api/ping']) {
      const r = await fetch(t.base + caminho);
      const h = r.headers;
      assert.equal(h.get('x-content-type-options'), 'nosniff', caminho);
      assert.equal(h.get('x-frame-options'), 'SAMEORIGIN', caminho);
      assert.equal(h.get('referrer-policy'), 'same-origin', caminho);
      assert.match(h.get('content-security-policy') || '', /frame-ancestors 'self'/, caminho);
      assert.match(h.get('content-security-policy') || '', /object-src 'none'/, caminho);
      // a equipe usa GPS e câmera pela própria página
      assert.match(h.get('permissions-policy') || '', /geolocation=\(self\)/, caminho);
      assert.match(h.get('permissions-policy') || '', /camera=\(self\)/, caminho);
      assert.equal(h.get('x-powered-by'), null, caminho);
    }
  });

  test('HSTS só é enviado em HTTPS', async () => {
    const http = await fetch(t.base + '/api/ping');
    assert.equal(http.headers.get('strict-transport-security'), null);
    const https = await fetch(t.base + '/api/ping', { headers: { 'X-Forwarded-Proto': 'https' } });
    assert.match(https.headers.get('strict-transport-security') || '', /max-age=\d+/);
  });

  test('respostas da API não ficam em cache', async () => {
    const r = await fetch(t.base + '/api/auth/me', { headers: { Authorization: 'Bearer ' + gestor.token } });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('cache-control') || '', /no-store/);
  });

  test('erro 500 não expõe a mensagem do banco e traz um código de referência', async () => {
    const id = await t.criarOS({ status: 'aguardando_gestor', empresa: 'Empresa A', equipe: 'Equipe 1' });
    // o Postgres recusa \u0000 em texto: força um erro interno
    const r = await t.api('POST', `/api/ordens/${id}/validar`, gestor.token, { aceitar: false, motivo: 'a\u0000b' });
    assert.equal(r.status, 500);
    assert.doesNotMatch(r.json.erro, /byte|0x00|sequence|UTF8|syntax/i);
    assert.match(r.json.ref, /^[0-9a-f]{8}$/);
    assert.ok(r.json.erro.includes(r.json.ref), 'a mensagem cita o código para o suporte');
  });

  test('erros 4xx continuam com a mensagem para o usuário', async () => {
    const r = await t.api('POST', '/api/auth/login', null, { email: 'x@y.z' });
    assert.equal(r.status, 400);
    assert.equal(r.json.erro, 'Email e senha obrigatórios');
  });

  test('JSON malformado responde 400 em JSON, sem stack trace', async () => {
    const r = await fetch(t.base + '/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"email": ',
    });
    assert.equal(r.status, 400);
    const corpo = await r.text();
    assert.doesNotMatch(corpo, /at .*\.js|node_modules|SyntaxError/);
    assert.ok(JSON.parse(corpo).erro);
  });

  test('sem TRUST_PROXY, um X-Forwarded-For forjado não bloqueia o IP de ninguém', async () => {
    require('../server.js').redefinirLimitesLogin();
    for (let i = 0; i < 25; i++) {
      await fetch(t.base + '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.7' },
        body: JSON.stringify({ email: `x${i}@teste.local`, senha: 'errada' }),
      });
    }
    // outra pessoa "no mesmo IP" (o forjado) ainda consegue tentar
    const r = await fetch(t.base + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.7' },
      body: JSON.stringify({ email: 'outra@teste.local', senha: 'qualquer' }),
    });
    assert.equal(r.status, 401);
  });

  test('PDF ilegível responde 422 com a mensagem para o usuário', async () => {
    const seinfra = await t.criarUsuario('seinfra');
    const r = await t.api('POST', '/api/protocolos/importar-pdf', seinfra.token,
      { pdf: Buffer.from('isto não é um pdf').toString('base64') });
    assert.equal(r.status, 422);
    assert.match(r.json.erro, /PDF/);
  });

  test('o módulo de segurança não é servido como arquivo', async () => {
    assert.equal((await fetch(t.base + '/seguranca.js')).status, 404);
  });
});
