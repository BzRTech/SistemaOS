// Auditoria: registros imutáveis, eventos de segurança e consulta.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { temBanco, subirServidor } = require('./helpers');

describe('auditoria', { skip: !temBanco && 'defina TEST_DATABASE_URL' }, () => {
  let t, admin, seinfra, equipe;

  before(async () => {
    t = await subirServidor();
    admin = await t.criarUsuario('admin');
    seinfra = await t.criarUsuario('seinfra');
    equipe = await t.criarUsuario('equipe', { empresa: 'Empresa A', equipe_nome: 'Equipe 1' });
  });
  after(async () => { if (t) await t.fechar(); });

  // A auditoria é gravada sem bloquear a resposta: espera a linha aparecer.
  async function esperarRegistros(filtro, minimo = 1) {
    for (let i = 0; i < 40; i++) {
      const { rows } = await t.pool.query('SELECT * FROM auditoria ORDER BY criado_em');
      const achados = rows.filter(filtro);
      if (achados.length >= minimo) return achados;
      await new Promise(r => setTimeout(r, 50));
    }
    return [];
  }
  const contar = async (acao) =>
    (await t.pool.query('SELECT COUNT(*)::int AS n FROM auditoria WHERE acao = $1', [acao])).rows[0].n;

  describe('registros imutáveis', () => {
    let id;
    before(async () => {
      await t.api('POST', '/api/auth/logout', admin.token);
      const [r] = await esperarRegistros(a => a.acao === 'logout' && a.usuario_id === admin.id);
      id = r.id;
    });

    test('UPDATE na auditoria é recusado pelo banco', async () => {
      await assert.rejects(
        t.pool.query(`UPDATE auditoria SET descricao = 'adulterado' WHERE id = $1`, [id]),
        /somente inserção/);
    });

    test('DELETE na auditoria é recusado pelo banco', async () => {
      await assert.rejects(t.pool.query('DELETE FROM auditoria WHERE id = $1', [id]), /somente inserção/);
    });

    test('TRUNCATE na auditoria é recusado pelo banco', async () => {
      await assert.rejects(t.pool.query('TRUNCATE auditoria'), /somente inserção/);
    });

    test('vários servidores subindo ao mesmo tempo não derrubam a migração', async () => {
      const { iniciarBanco } = require('../server.js');
      for (let rodada = 0; rodada < 5; rodada++)
        await Promise.all([iniciarBanco(), iniciarBanco(), iniciarBanco()]);
    });

    test('reiniciar o servidor (iniciarBanco de novo) mantém a proteção', async () => {
      const { iniciarBanco } = require('../server.js');
      await iniciarBanco();
      await assert.rejects(t.pool.query('DELETE FROM auditoria WHERE id = $1', [id]), /somente inserção/);
    });
  });

  describe('eventos de segurança', () => {
    test('perfil sem permissão numa rota registra acesso_negado', async () => {
      const r = await t.api('GET', '/api/auth/usuarios', equipe.token);
      assert.equal(r.status, 403);
      const [reg] = await esperarRegistros(a => a.acao === 'acesso_negado' && a.usuario_id === equipe.id
        && a.entidade_ref === 'GET /api/auth/usuarios');
      assert.ok(reg, 'registrou o acesso negado');
      assert.equal(reg.categoria, 'acesso');
      assert.equal(reg.perfil, 'equipe');
    });

    test('O.S. de outra empresa registra acesso_negado', async () => {
      const os = await t.criarOS({ status: 'direcionada', empresa: 'Empresa B', equipe: 'Equipe 1' });
      const r = await t.api('GET', `/api/ordens/${os}`, equipe.token);
      assert.equal(r.status, 403);
      const regs = await esperarRegistros(a => a.acao === 'acesso_negado' && a.usuario_id === equipe.id
        && a.entidade_ref === `GET /api/ordens/${os}`);
      assert.equal(regs.length, 1);
    });

    test('token com assinatura forjada registra token_invalido', async () => {
      const forjado = jwt.sign({ sub: admin.id, perfil: 'admin' }, 'segredo-adivinhado');
      const r = await t.api('GET', '/api/auth/usuarios', forjado);
      assert.equal(r.status, 401);
      const [reg] = await esperarRegistros(a => a.acao === 'token_invalido');
      assert.ok(reg);
      assert.equal(reg.categoria, 'acesso');
      assert.equal(reg.usuario_id, null, 'não confia no sub de um token forjado');
      assert.equal(reg.detalhe.subAlegado, admin.id);
    });

    test('token "null" (aba deslogada) e token malformado não viram alarme de falsificação', async () => {
      await new Promise(r => setTimeout(r, 100));
      const antes = await contar('token_invalido');
      for (const tk of ['null', 'undefined', 'abc.def'])
        assert.equal((await t.api('GET', '/api/auth/me', tk)).status, 401);
      await new Promise(r => setTimeout(r, 200));
      assert.equal(await contar('token_invalido'), antes);
    });

    test('token apenas expirado não polui a auditoria', async () => {
      const antes = await contar('token_invalido');
      const { JWT_SECRET } = require('../server.js');
      const expirado = jwt.sign({ sub: admin.id, perfil: 'admin', exp: Math.floor(Date.now() / 1000) - 60 }, JWT_SECRET);
      assert.equal((await t.api('GET', '/api/auth/me', expirado)).status, 401);
      await new Promise(r => setTimeout(r, 200));
      assert.equal(await contar('token_invalido'), antes);
    });

    test('rajada de tokens forjados gera poucos registros (sem inundar a auditoria)', async () => {
      const antes = await contar('token_invalido');
      const forjado = jwt.sign({ sub: 'x' }, 'outro-segredo');
      await Promise.all(Array.from({ length: 30 }, () => t.api('GET', '/api/auth/me', forjado)));
      await new Promise(r => setTimeout(r, 300));
      assert.ok(await contar('token_invalido') - antes <= 5);
    });

    test('girar o X-Forwarded-For não contorna o limite de registros de token forjado', async () => {
      await new Promise(r => setTimeout(r, 100));
      const antes = await contar('token_invalido');
      const forjado = jwt.sign({ sub: 'y'.repeat(5000) }, 'outro-segredo');
      await Promise.all(Array.from({ length: 30 }, (_, i) => fetch(t.base + '/api/auth/me', {
        headers: { Authorization: 'Bearer ' + forjado, 'X-Forwarded-For': `198.51.100.${i}` },
      })));
      await new Promise(r => setTimeout(r, 300));
      assert.ok(await contar('token_invalido') - antes <= 5);
      const { rows } = await t.pool.query(
        `SELECT detalhe FROM auditoria WHERE acao = 'token_invalido' ORDER BY criado_em DESC LIMIT 1`);
      if (rows.length) assert.ok(String(rows[0].detalhe.subAlegado || '').length <= 64);
    });

    test('a cadeia X-Forwarded-For completa fica registrada', async () => {
      const email = `${randomUUID()}@teste.local`;
      await fetch(t.base + '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.9, 10.0.0.1' },
        body: JSON.stringify({ email, senha: 'qualquer' }),
      });
      const [reg] = await esperarRegistros(a => a.acao === 'login_falhou' && a.entidade_ref === email);
      assert.equal(reg.ip_cadeia, '203.0.113.9, 10.0.0.1');
      assert.ok(reg.ip, 'IP preenchido');
    });
  });

  describe('consulta', () => {
    test('consultar a auditoria fica registrado (quem vigia o vigia)', async () => {
      const r = await t.api('GET', '/api/auditoria?categoria=acesso', seinfra.token);
      assert.equal(r.status, 200);
      const [reg] = await esperarRegistros(a => a.acao === 'auditoria_consultada' && a.usuario_id === seinfra.id);
      assert.ok(reg);
      assert.equal(reg.categoria, 'sistema');
      assert.equal(reg.detalhe.categoria, 'acesso');
    });

    test('paginar a mesma consulta não gera um registro por página', async () => {
      await new Promise(r => setTimeout(r, 100));
      const antes = await contar('auditoria_consultada');
      await t.api('GET', '/api/auditoria?offset=100', seinfra.token);
      await new Promise(r => setTimeout(r, 200));
      assert.equal(await contar('auditoria_consultada'), antes);
    });

    test('data inválida no filtro responde 400, não 500', async () => {
      for (const q of ['de=abc', 'ate=2026-13-45', 'de=2026-01-01T00:00']) {
        const r = await t.api('GET', '/api/auditoria?' + q, admin.token);
        assert.equal(r.status, 400, q);
      }
      assert.equal((await t.api('GET', '/api/auditoria?de=2026-01-01&ate=2026-12-31', admin.token)).status, 200);
    });

    test('abrir o diagnóstico do banco fica registrado', async () => {
      assert.equal((await t.api('GET', '/api/diagnostico', admin.token)).status, 200);
      const [reg] = await esperarRegistros(a => a.acao === 'diagnostico_consultado' && a.usuario_id === admin.id);
      assert.ok(reg);
    });
  });
});
