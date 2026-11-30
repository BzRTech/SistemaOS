// PUT /api/ordens/:id — edição genérica da O.S.
// Antes aceitava qualquer usuário autenticado, sem isolamento por empresa e
// sem restrição de campos: a equipe podia fechar a O.S. ou reescrever o
// histórico. As transições de fluxo têm endpoints próprios; aqui só cabem
// dados cadastrais, observações e fotos — e o cancelamento pela SEINFRA.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { temBanco, subirServidor } = require('./helpers');

describe('PUT /api/ordens/:id', { skip: !temBanco && 'defina TEST_DATABASE_URL' }, () => {
  let t, admin, seinfra, assistente, outroAssistente, goldmanA, goldmanB, gestorA, equipeA, equipeB;

  before(async () => {
    t = await subirServidor();
    admin = await t.criarUsuario('admin');
    seinfra = await t.criarUsuario('seinfra');
    assistente = await t.criarUsuario('assistente');
    outroAssistente = await t.criarUsuario('assistente');
    goldmanA = await t.criarUsuario('goldman', { empresa: 'Empresa A' });
    goldmanB = await t.criarUsuario('goldman', { empresa: 'Empresa B' });
    gestorA = await t.criarUsuario('gestor', { empresa: 'Empresa A' });
    equipeA = await t.criarUsuario('equipe', { empresa: 'Empresa A', equipe_nome: 'Equipe 1' });
    equipeB = await t.criarUsuario('equipe', { empresa: 'Empresa B', equipe_nome: 'Equipe 1' });
  });
  after(async () => { if (t) await t.fechar(); });

  test('empresa de fora não edita O.S. de outra empresa', async () => {
    const id = await t.criarOS({ status: 'encaminhada', empresa: 'Empresa A' });
    const r = await t.api('PUT', `/api/ordens/${id}`, goldmanB.token, { descricao: 'invadido' });
    assert.equal(r.status, 403);
    assert.equal((await t.lerOS(id)).descricao, 'desc');
  });

  test('equipe de mesmo nome de outra empresa não edita a O.S.', async () => {
    const id = await t.criarOS({ status: 'em_execucao', empresa: 'Empresa A', equipe: 'Equipe 1' });
    const r = await t.api('PUT', `/api/ordens/${id}`, equipeB.token, { bairro: 'X' });
    assert.equal(r.status, 403);
  });

  test('equipe não pode mudar o status pela edição genérica', async () => {
    const id = await t.criarOS({ status: 'em_execucao', empresa: 'Empresa A', equipe: 'Equipe 1' });
    const r = await t.api('PUT', `/api/ordens/${id}`, equipeA.token, { status: 'fechada' });
    assert.equal(r.status, 403);
    assert.equal((await t.lerOS(id)).status, 'em_execucao');
  });

  test('gestor não fecha a O.S. pela edição genérica', async () => {
    const id = await t.criarOS({ status: 'aguardando_gestor', empresa: 'Empresa A', equipe: 'Equipe 1' });
    const r = await t.api('PUT', `/api/ordens/${id}`, gestorA.token, { status: 'fechada' });
    assert.equal(r.status, 403);
  });

  test('empresa não cancela a O.S.', async () => {
    const id = await t.criarOS({ status: 'encaminhada', empresa: 'Empresa A' });
    const r = await t.api('PUT', `/api/ordens/${id}`, goldmanA.token, { status: 'cancelada' });
    assert.equal(r.status, 403);
  });

  test('SEINFRA cancela a O.S.', async () => {
    const id = await t.criarOS({ status: 'encaminhada', empresa: 'Empresa A' });
    const r = await t.api('PUT', `/api/ordens/${id}`, seinfra.token, { status: 'cancelada' });
    assert.equal(r.status, 200);
    assert.equal((await t.lerOS(id)).status, 'cancelada');
  });

  test('SEINFRA não pula etapas do fluxo pela edição genérica', async () => {
    const id = await t.criarOS({ status: 'aberta' });
    const r = await t.api('PUT', `/api/ordens/${id}`, seinfra.token, { status: 'fechada' });
    assert.equal(r.status, 403);
  });

  test('assistente cancela a própria O.S., mas não a de outro', async () => {
    const minha = await t.criarOS({ status: 'aberta', criadoPor: assistente.id });
    const alheia = await t.criarOS({ status: 'aberta', criadoPor: outroAssistente.id });
    assert.equal((await t.api('PUT', `/api/ordens/${minha}`, assistente.token, { status: 'cancelada' })).status, 200);
    assert.equal((await t.api('PUT', `/api/ordens/${alheia}`, assistente.token, { status: 'cancelada' })).status, 403);
  });

  test('admin pode corrigir o status livremente', async () => {
    const id = await t.criarOS({ status: 'aguardando_gestor', empresa: 'Empresa A', equipe: 'Equipe 1' });
    const r = await t.api('PUT', `/api/ordens/${id}`, admin.token, { status: 'em_execucao' });
    assert.equal(r.status, 200);
    assert.equal((await t.lerOS(id)).status, 'em_execucao');
  });

  test('enviar o mesmo status (observação) não é bloqueado', async () => {
    const id = await t.criarOS({ status: 'em_execucao', empresa: 'Empresa A', equipe: 'Equipe 1' });
    const atual = (await t.api('GET', `/api/ordens/${id}`, equipeA.token)).json;
    const r = await t.api('PUT', `/api/ordens/${id}`, equipeA.token, {
      status: 'em_execucao',
      historico: [...atual.historico, { status: 'em_execucao', data: new Date().toISOString(), obs: 'buraco maior que o previsto' }],
    });
    assert.equal(r.status, 200);
    const h = (await t.lerOS(id)).historico;
    assert.equal(h.length, 2);
    assert.equal(h[1].obs, 'buraco maior que o previsto');
    assert.equal(h[1].usuario, equipeA.id, 'a observação registra quem escreveu');
  });

  test('o histórico existente não pode ser reescrito nem apagado', async () => {
    const original = [
      { status: 'aberta', data: '2026-01-01T10:00:00.000Z', obs: 'aberta' },
      { status: 'reaberta', data: '2026-01-02T10:00:00.000Z', obs: 'OS rejeitada por gestor: serviço mal feito' },
    ];
    const id = await t.criarOS({ status: 'encaminhada', empresa: 'Empresa A', historico: original });
    const r = await t.api('PUT', `/api/ordens/${id}`, goldmanA.token, {
      historico: [{ status: 'aberta', data: '2026-01-01T10:00:00.000Z', obs: 'tudo certo' }],
    });
    assert.equal(r.status, 200);
    const h = (await t.lerOS(id)).historico;
    assert.equal(h.length, 2);
    assert.equal(h[1].obs, original[1].obs);
  });

  test('só o admin troca empresa/equipe designada pela edição genérica', async () => {
    const id = await t.criarOS({ status: 'direcionada', empresa: 'Empresa A', equipe: 'Equipe 1' });
    const r = await t.api('PUT', `/api/ordens/${id}`, seinfra.token, { empresaDesignada: 'Empresa B' });
    assert.equal(r.status, 403);
    assert.equal((await t.lerOS(id)).empresa_designada, 'Empresa A');
    const r2 = await t.api('PUT', `/api/ordens/${id}`, goldmanA.token, { equipeDesignada: 'Equipe 2' });
    assert.equal(r2.status, 403);
  });

  test('ninguém além do admin define a data de conclusão', async () => {
    const id = await t.criarOS({ status: 'encaminhada', empresa: 'Empresa A' });
    const r = await t.api('PUT', `/api/ordens/${id}`, seinfra.token, { concluidoEm: '2026-01-01T00:00:00Z' });
    assert.equal(r.status, 403);
  });

  test('edição de dados cadastrais pela SEINFRA continua funcionando', async () => {
    const id = await t.criarOS({ status: 'aberta' });
    const r = await t.api('PUT', `/api/ordens/${id}`, seinfra.token, { descricao: 'nova descrição', bairro: 'Centro' });
    assert.equal(r.status, 200);
    const os = await t.lerOS(id);
    assert.equal(os.descricao, 'nova descrição');
    assert.equal(os.bairro, 'Centro');
  });
});

// A tela manda a versão da O.S. que tinha carregada. Se outra pessoa mexeu
// na O.S. depois disso, a edição é recusada (409) em vez de descartar a
// observação em silêncio ou reverter o status com o valor antigo da tela.
describe('PUT /api/ordens/:id com tela desatualizada', { skip: !temBanco && 'defina TEST_DATABASE_URL' }, () => {
  let t, admin, seinfra, goldman;
  before(async () => {
    t = await subirServidor();
    admin = await t.criarUsuario('admin');
    seinfra = await t.criarUsuario('seinfra');
    goldman = await t.criarUsuario('goldman', { empresa: 'Empresa A' });
    await t.criarUsuario('equipe', { empresa: 'Empresa A', equipe_nome: 'Equipe 1' });
  });
  after(async () => { if (t) await t.fechar(); });

  test('a leitura da O.S. traz a versão', async () => {
    const id = await t.criarOS({ status: 'aberta' });
    const os = (await t.api('GET', `/api/ordens/${id}`, seinfra.token)).json;
    assert.ok(os.versao, 'versao presente');
  });

  test('observação feita numa tela desatualizada → 409, nada se perde', async () => {
    const id = await t.criarOS({ status: 'encaminhada', empresa: 'Empresa A' });
    const tela = (await t.api('GET', `/api/ordens/${id}`, seinfra.token)).json;
    // enquanto isso, a empresa encaminha a O.S. para a equipe
    assert.equal((await t.api('POST', `/api/ordens/${id}/encaminhar`, goldman.token, { equipe: 'Equipe 1' })).status, 200);
    const r = await t.api('PUT', `/api/ordens/${id}`, seinfra.token, {
      versao: tela.versao, status: tela.status,
      historico: [...tela.historico, { status: tela.status, data: new Date().toISOString(), obs: 'minha obs' }],
    });
    assert.equal(r.status, 409);
    assert.equal((await t.lerOS(id)).status, 'direcionada');
  });

  test('admin numa tela desatualizada não reverte a etapa', async () => {
    const id = await t.criarOS({ status: 'encaminhada', empresa: 'Empresa A' });
    const tela = (await t.api('GET', `/api/ordens/${id}`, admin.token)).json;
    await t.api('POST', `/api/ordens/${id}/encaminhar`, goldman.token, { equipe: 'Equipe 1' });
    const r = await t.api('PUT', `/api/ordens/${id}`, admin.token, { versao: tela.versao, status: tela.status, bairro: 'X' });
    assert.equal(r.status, 409);
    assert.equal((await t.lerOS(id)).status, 'direcionada');
  });

  test('com a versão atual, a edição passa', async () => {
    const id = await t.criarOS({ status: 'aberta' });
    const tela = (await t.api('GET', `/api/ordens/${id}`, seinfra.token)).json;
    const r = await t.api('PUT', `/api/ordens/${id}`, seinfra.token, { versao: tela.versao, bairro: 'Centro' });
    assert.equal(r.status, 200);
  });

  test('O.S. finalizada não é editada por quem não é admin', async () => {
    const id = await t.criarOS({ status: 'fechada', empresa: 'Empresa A' });
    assert.equal((await t.api('PUT', `/api/ordens/${id}`, goldman.token, { descricao: 'mudei' })).status, 403);
    assert.equal((await t.api('PUT', `/api/ordens/${id}`, seinfra.token, { descricao: 'mudei' })).status, 403);
    assert.equal((await t.api('PUT', `/api/ordens/${id}`, admin.token, { descricao: 'corrigido' })).status, 200);
  });
});
