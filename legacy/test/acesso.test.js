// Login, sessões e contas: força bruta, revogação de sessão, troca de senha
// e proteção contra o admin se trancar para fora.
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { temBanco, subirServidor } = require('./helpers');

const SENHA = 'senha-correta-1';

describe('acesso', { skip: !temBanco && 'defina TEST_DATABASE_URL' }, () => {
  let t, admin, hash;

  before(async () => {
    // com TRUST_PROXY configurado o IP é confiável e o limite por IP fica ligado
    process.env.TRUST_PROXY = 'loopback';
    t = await subirServidor();
    admin = await t.criarUsuario('admin');
    hash = await bcrypt.hash(SENHA, 4);
  });
  after(async () => { if (t) await t.fechar(); });
  beforeEach(() => require('../server.js').redefinirLimitesLogin());

  // usuário com senha real, para testar o login
  async function usuarioComSenha(perfil = 'seinfra') {
    const id = randomUUID();
    const email = `${id}@teste.local`;
    await t.pool.query(
      `INSERT INTO usuarios (id, nome, email, senha_hash, perfil) VALUES ($1,$2,$3,$4,$5)`,
      [id, 'Pessoa ' + id.slice(0, 4), email, hash, perfil]
    );
    return { id, email };
  }
  const login = (email, senha) => t.api('POST', '/api/auth/login', null, { email, senha });
  const acoes = async (acao) => (await t.pool.query(
    'SELECT * FROM auditoria WHERE acao = $1 ORDER BY criado_em', [acao])).rows;

  describe('força bruta no login', () => {
    test('após 5 senhas erradas o e-mail fica bloqueado, mesmo com a senha certa', async () => {
      const u = await usuarioComSenha();
      for (let i = 0; i < 5; i++) assert.equal((await login(u.email, 'errada-' + i)).status, 401);
      const r = await login(u.email, SENHA);
      assert.equal(r.status, 429);
      assert.match(r.json.erro, /tentativas/i);
      const bloqueios = (await acoes('login_bloqueado')).filter(a => a.entidade_ref === u.email);
      assert.equal(bloqueios.length, 1);
      assert.equal(bloqueios[0].categoria, 'acesso');
    });

    test('o bloqueio vale para o e-mail em qualquer grafia (maiúsculas/espaços)', async () => {
      const u = await usuarioComSenha();
      for (let i = 0; i < 5; i++) await login(u.email, 'errada');
      assert.equal((await login('  ' + u.email.toUpperCase() + ' ', SENHA)).status, 429);
    });

    test('login certo zera a contagem de falhas do e-mail', async () => {
      const u = await usuarioComSenha();
      for (let i = 0; i < 4; i++) await login(u.email, 'errada');
      assert.equal((await login(u.email, SENHA)).status, 200);
      for (let i = 0; i < 4; i++) await login(u.email, 'errada');
      assert.equal((await login(u.email, SENHA)).status, 200);
    });

    test('muitas falhas do mesmo IP com e-mails diferentes bloqueiam o IP', async () => {
      for (let i = 0; i < 30; i++)
        assert.equal((await login(`naoexiste${i}@teste.local`, 'x')).status, 401);
      const u = await usuarioComSenha();
      assert.equal((await login(u.email, SENHA)).status, 429);
    });

    test('rajada simultânea de senhas erradas não passa do limite', async () => {
      const u = await usuarioComSenha();
      const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => login(u.email, 'errada' + i)));
      assert.ok(rs.filter(r => r.status === 401).length <= 5, rs.map(r => r.status).join(','));
      assert.equal((await login(u.email, SENHA)).status, 429);
    });

    test('logins certos seguidos não contam como falha do IP', async () => {
      const u = await usuarioComSenha();
      for (let i = 0; i < 25; i++) assert.equal((await login(u.email, SENHA)).status, 200);
    });

    test('e-mail ou senha enormes (ou que não são texto) são recusados antes de tudo', async () => {
      assert.equal((await login('a'.repeat(300) + '@teste.local', 'x')).status, 400);
      assert.equal((await login({ $ne: 1 }, 'x')).status, 400);
      assert.equal((await login('x@teste.local', 'a'.repeat(2000))).status, 400);
    });

    test('e-mail não cadastrado e senha errada dão a mesma resposta', async () => {
      const u = await usuarioComSenha();
      const a = await login('ninguem@teste.local', 'x');
      const b = await login(u.email, 'x');
      assert.deepEqual([a.status, a.json], [b.status, b.json]);
    });
  });

  describe('política de senha', () => {
    test('cadastro recusa senha com menos de 8 caracteres', async () => {
      const r = await t.api('POST', '/api/auth/usuarios', admin.token, {
        nome: 'Nova', email: `${randomUUID()}@teste.local`, senha: '1234567', perfil: 'seinfra',
      });
      assert.equal(r.status, 400);
      assert.match(r.json.erro, /8 caracteres/);
    });

    test('cadastro aceita senha de 8 caracteres', async () => {
      const r = await t.api('POST', '/api/auth/usuarios', admin.token, {
        nome: 'Nova', email: `${randomUUID()}@teste.local`, senha: '12345678', perfil: 'seinfra',
      });
      assert.equal(r.status, 200);
    });

    test('edição recusa nova senha fraca', async () => {
      const u = await usuarioComSenha();
      const r = await t.api('PUT', `/api/auth/usuarios/${u.id}`, admin.token, { senha: 'curta' });
      assert.equal(r.status, 400);
      assert.match(r.json.erro, /8 caracteres/);
    });
  });

  describe('sessões', () => {
    test('redefinir a senha derruba as sessões abertas da pessoa', async () => {
      const u = await usuarioComSenha();
      const antigo = (await login(u.email, SENHA)).json.token;
      assert.equal((await t.api('GET', '/api/auth/me', antigo)).status, 200);
      const r = await t.api('PUT', `/api/auth/usuarios/${u.id}`, admin.token, { senha: 'nova-senha-123' });
      assert.equal(r.status, 200);
      assert.equal((await t.api('GET', '/api/auth/me', antigo)).status, 401);
      // a senha nova funciona
      const novo = (await login(u.email, 'nova-senha-123')).json.token;
      assert.equal((await t.api('GET', '/api/auth/me', novo)).status, 200);
    });

    test('quem troca a própria senha recebe um token novo e continua logado', async () => {
      const u = await usuarioComSenha();
      const antigo = (await login(u.email, SENHA)).json.token;
      const r = await t.api('PUT', `/api/auth/usuarios/${u.id}`, antigo,
        { senha: 'minha-nova-123', senhaAtual: SENHA });
      assert.equal(r.status, 200);
      assert.ok(r.json.token, 'devolve token novo');
      assert.equal((await t.api('GET', '/api/auth/me', antigo)).status, 401);
      assert.equal((await t.api('GET', '/api/auth/me', r.json.token)).status, 200);
    });

    test('desativar a conta derruba as sessões (reativar não ressuscita tokens antigos)', async () => {
      const u = await usuarioComSenha();
      const tk = (await login(u.email, SENHA)).json.token;
      assert.equal((await t.api('PUT', `/api/auth/usuarios/${u.id}`, admin.token, { ativo: false })).status, 200);
      assert.equal((await t.api('PUT', `/api/auth/usuarios/${u.id}`, admin.token, { ativo: true })).status, 200);
      assert.equal((await t.api('GET', '/api/auth/me', tk)).status, 401);
    });

    test('desativar e trocar a senha na mesma edição funciona', async () => {
      const u = await usuarioComSenha();
      const r = await t.api('PUT', `/api/auth/usuarios/${u.id}`, admin.token, { ativo: false, senha: 'outra-senha-9' });
      assert.equal(r.status, 200);
    });

    test('admin encerra todas as sessões de um usuário', async () => {
      const u = await usuarioComSenha();
      const tk = (await login(u.email, SENHA)).json.token;
      const r = await t.api('POST', `/api/auth/usuarios/${u.id}/encerrar-sessoes`, admin.token);
      assert.equal(r.status, 200);
      assert.equal((await t.api('GET', '/api/auth/me', tk)).status, 401);
      const reg = (await acoes('sessoes_encerradas')).filter(a => a.entidade_id === u.id);
      assert.equal(reg.length, 1);
      assert.equal(reg[0].usuario_id, admin.id);
    });

    test('só o admin encerra sessões', async () => {
      const u = await usuarioComSenha();
      const outro = await t.criarUsuario('seinfra');
      const r = await t.api('POST', `/api/auth/usuarios/${u.id}/encerrar-sessoes`, outro.token);
      assert.equal(r.status, 403);
    });

    test('encerrar sessões de usuário inexistente dá 404', async () => {
      const r = await t.api('POST', `/api/auth/usuarios/${randomUUID()}/encerrar-sessoes`, admin.token);
      assert.equal(r.status, 404);
    });

    test('/api/auth/me não expõe a versão da sessão', async () => {
      const r = await t.api('GET', '/api/auth/me', admin.token);
      assert.equal(r.status, 200);
      assert.equal(r.json.usuario.sessao_versao, undefined);
    });
  });

  describe('troca da própria senha', () => {
    test('exige a senha atual', async () => {
      const u = await usuarioComSenha();
      const tk = (await login(u.email, SENHA)).json.token;
      const sem = await t.api('PUT', `/api/auth/usuarios/${u.id}`, tk, { senha: 'outra-senha-1' });
      assert.equal(sem.status, 400);
      assert.match(sem.json.erro, /senha atual/i);
      const errada = await t.api('PUT', `/api/auth/usuarios/${u.id}`, tk,
        { senha: 'outra-senha-1', senhaAtual: 'nao-e-essa' });
      // 400, e não 403: senha errada não é falta de permissão (nem vira acesso_negado)
      assert.equal(errada.status, 400);
      assert.match(errada.json.erro, /senha atual incorreta/i);
      // a senha não mudou
      assert.equal((await login(u.email, SENHA)).status, 200);
    });

    test('senha atual errada conta como tentativa de força bruta', async () => {
      const u = await usuarioComSenha();
      const tk = (await login(u.email, SENHA)).json.token;
      for (let i = 0; i < 5; i++)
        await t.api('PUT', `/api/auth/usuarios/${u.id}`, tk, { senha: 'outra-senha-1', senhaAtual: 'x' + i });
      const r = await t.api('PUT', `/api/auth/usuarios/${u.id}`, tk,
        { senha: 'outra-senha-1', senhaAtual: SENHA });
      assert.equal(r.status, 429);
    });

    test('o admin também confirma a senha atual ao trocar a própria', async () => {
      const a = await usuarioComSenha('admin');
      const tk = (await login(a.email, SENHA)).json.token;
      const r = await t.api('PUT', `/api/auth/usuarios/${a.id}`, tk, { senha: 'outra-senha-1' });
      assert.equal(r.status, 400);
    });

    test('o admin redefine a senha de outra pessoa sem precisar da senha dela', async () => {
      const u = await usuarioComSenha();
      const r = await t.api('PUT', `/api/auth/usuarios/${u.id}`, admin.token, { senha: 'redefinida-1' });
      assert.equal(r.status, 200);
      assert.equal(r.json.token, undefined, 'não devolve token de outra pessoa');
    });
  });

  describe('o admin não se tranca para fora', () => {
    test('não desativa a própria conta', async () => {
      const r = await t.api('PUT', `/api/auth/usuarios/${admin.id}`, admin.token, { ativo: false });
      assert.equal(r.status, 400);
      assert.equal((await t.api('GET', '/api/auth/me', admin.token)).status, 200);
    });

    test('não tira de si o perfil de admin', async () => {
      const r = await t.api('PUT', `/api/auth/usuarios/${admin.id}`, admin.token, { perfil: 'seinfra' });
      assert.equal(r.status, 400);
      const { rows } = await t.pool.query('SELECT perfil FROM usuarios WHERE id = $1', [admin.id]);
      assert.equal(rows[0].perfil, 'admin');
    });

    test('pode reenviar o próprio perfil admin sem alterá-lo (tela de usuários)', async () => {
      const r = await t.api('PUT', `/api/auth/usuarios/${admin.id}`, admin.token,
        { nome: 'Admin Renomeado', perfil: 'admin' });
      assert.equal(r.status, 200);
    });
  });
});
