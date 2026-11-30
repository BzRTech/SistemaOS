// Isolamento por empresa nas ações do fluxo. As checagens antigas eram
// "fail-open": um goldman/gestor cujo cadastro ficou sem empresa passava
// direto e podia encaminhar/validar O.S. de qualquer empresa.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { temBanco, subirServidor } = require('./helpers');

describe('isolamento nas ações do fluxo', { skip: !temBanco && 'defina TEST_DATABASE_URL' }, () => {
  let t, goldmanSemEmpresa, gestorSemEmpresa, goldmanB, gestorB, goldmanA;

  before(async () => {
    t = await subirServidor();
    goldmanA = await t.criarUsuario('goldman', { empresa: 'Empresa A' });
    goldmanB = await t.criarUsuario('goldman', { empresa: 'Empresa B' });
    gestorB = await t.criarUsuario('gestor', { empresa: 'Empresa B' });
    goldmanSemEmpresa = await t.criarUsuario('goldman');
    gestorSemEmpresa = await t.criarUsuario('gestor');
    await t.criarUsuario('equipe', { empresa: 'Empresa A', equipe_nome: 'Equipe 1' });
  });
  after(async () => { if (t) await t.fechar(); });

  test('goldman sem empresa não encaminha O.S. de outra empresa', async () => {
    const id = await t.criarOS({ status: 'encaminhada', empresa: 'Empresa A' });
    const r = await t.api('POST', `/api/ordens/${id}/encaminhar`, goldmanSemEmpresa.token, { equipe: 'Equipe 1' });
    assert.equal(r.status, 403);
    assert.equal((await t.lerOS(id)).status, 'encaminhada');
  });

  test('goldman de outra empresa não encaminha', async () => {
    const id = await t.criarOS({ status: 'encaminhada', empresa: 'Empresa A' });
    const r = await t.api('POST', `/api/ordens/${id}/encaminhar`, goldmanB.token, { equipe: 'Equipe 1' });
    assert.equal(r.status, 403);
  });

  test('goldman da própria empresa encaminha', async () => {
    const id = await t.criarOS({ status: 'encaminhada', empresa: 'Empresa A' });
    const r = await t.api('POST', `/api/ordens/${id}/encaminhar`, goldmanA.token, { equipe: 'Equipe 1' });
    assert.equal(r.status, 200);
    assert.equal((await t.lerOS(id)).status, 'direcionada');
  });

  test('gestor sem empresa não valida O.S. de outra empresa', async () => {
    const id = await t.criarOS({ status: 'aguardando_gestor', empresa: 'Empresa A', equipe: 'Equipe 1' });
    const r = await t.api('POST', `/api/ordens/${id}/validar`, gestorSemEmpresa.token, { aceitar: true });
    assert.equal(r.status, 403);
    assert.equal((await t.lerOS(id)).status, 'aguardando_gestor');
  });

  test('gestor de outra empresa não valida', async () => {
    const id = await t.criarOS({ status: 'aguardando_gestor', empresa: 'Empresa A', equipe: 'Equipe 1' });
    const r = await t.api('POST', `/api/ordens/${id}/validar`, gestorB.token, { aceitar: true });
    assert.equal(r.status, 403);
  });

  test('perfil de empresa sem empresa não lê a O.S.', async () => {
    const id = await t.criarOS({ status: 'encaminhada', empresa: 'Empresa A' });
    const r = await t.api('GET', `/api/ordens/${id}`, goldmanSemEmpresa.token);
    assert.equal(r.status, 403);
  });
});
