// Cada ação lê a O.S., monta histórico/fotos em memória e grava. Sem trava,
// duas requisições simultâneas (toque duplo no celular, ou o gestor validando
// enquanto a equipe refaz a foto) gravam uma por cima da outra: a mesma etapa
// é registrada duas vezes, ou uma foto de campo some do arquivo.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { temBanco, subirServidor, FOTO, GPS } = require('./helpers');

const N = 6;

describe('requisições simultâneas na mesma O.S.', { skip: !temBanco && 'defina TEST_DATABASE_URL' }, () => {
  let t, equipe, gestor;

  before(async () => {
    t = await subirServidor();
    equipe = await t.criarUsuario('equipe', { empresa: 'Empresa A', equipe_nome: 'Equipe 1' });
    gestor = await t.criarUsuario('gestor', { empresa: 'Empresa A' });
  });
  after(async () => { if (t) await t.fechar(); });

  test('conclusão disparada várias vezes ao mesmo tempo registra uma só', async () => {
    const id = await t.criarOS({ status: 'em_execucao', empresa: 'Empresa A', equipe: 'Equipe 1' });
    const rs = await Promise.all(Array.from({ length: N }, () =>
      t.api('POST', `/api/ordens/${id}/registrar-fim`, equipe.token, { foto: FOTO, gps: GPS })));
    assert.equal(rs.filter(r => r.status === 200).length, 1);
    for (const r of rs.filter(r => r.status !== 200)) assert.ok([400, 409].includes(r.status), String(r.status));
    const os = await t.lerOS(id);
    assert.equal(os.fotos_campo.filter(f => f.tipo === 'fim').length, 1);
    assert.equal(os.historico.filter(h => h.status === 'aguardando_gestor').length, 1);
  });

  test('validação disparada várias vezes ao mesmo tempo fecha uma vez', async () => {
    const id = await t.criarOS({ status: 'aguardando_gestor', empresa: 'Empresa A', equipe: 'Equipe 1' });
    const rs = await Promise.all(Array.from({ length: N }, () =>
      t.api('POST', `/api/ordens/${id}/validar`, gestor.token, { aceitar: true })));
    assert.equal(rs.filter(r => r.status === 200).length, 1);
    const os = await t.lerOS(id);
    assert.equal(os.historico.filter(h => h.status === 'fechada').length, 1);
  });

  test('fotos refeitas ao mesmo tempo não se perdem do arquivo', async () => {
    const id = await t.criarOS({ status: 'em_execucao', empresa: 'Empresa A', equipe: 'Equipe 1' });
    const rs = await Promise.all(Array.from({ length: N }, () =>
      t.api('POST', `/api/ordens/${id}/atualizar-foto`, equipe.token, { tipo: 'inicio', foto: FOTO, gps: GPS })));
    const ok = rs.filter(r => r.status === 200).length;
    assert.ok(ok >= 1);
    const os = await t.lerOS(id);
    // cada resposta 200 corresponde a uma foto arquivada — nenhuma sumiu
    assert.equal(os.fotos_campo.length, ok);
    for (const r of rs.filter(r => r.status !== 200)) assert.equal(r.status, 409);
  });
});

describe('erros e conflitos nas demais ações', { skip: !temBanco && 'defina TEST_DATABASE_URL' }, () => {
  let t, gestor, goldman, seinfra;
  before(async () => {
    t = await subirServidor();
    gestor = await t.criarUsuario('gestor', { empresa: 'Empresa A' });
    goldman = await t.criarUsuario('goldman', { empresa: 'Empresa A' });
    seinfra = await t.criarUsuario('seinfra');
    await t.criarUsuario('equipe', { empresa: 'Empresa A', equipe_nome: 'Equipe 1' });
  });
  after(async () => { if (t) await t.fechar(); });

  test('erro do banco ao rejeitar responde 500 e o servidor continua de pé', async () => {
    const id = await t.criarOS({ status: 'aguardando_gestor', empresa: 'Empresa A', equipe: 'Equipe 1' });
    // o Postgres recusa \u0000 em texto: força um erro dentro da rejeição
    const r = await t.api('POST', `/api/ordens/${id}/validar`, gestor.token, { aceitar: false, motivo: 'a\u0000b' });
    assert.equal(r.status, 500);
    assert.equal((await t.api('GET', '/api/ping')).status, 200);
  });

  test('rejeição disparada várias vezes ao mesmo tempo reabre uma vez', async () => {
    const id = await t.criarOS({ status: 'aguardando_gestor', empresa: 'Empresa A', equipe: 'Equipe 1' });
    const rs = await Promise.all(Array.from({ length: N }, () =>
      t.api('POST', `/api/ordens/${id}/validar`, gestor.token, { aceitar: false, motivo: 'refazer' })));
    assert.equal(rs.filter(r => r.status === 200).length, 1);
    assert.equal((await t.lerOS(id)).historico.filter(h => h.status === 'reaberta').length, 1);
  });

  test('encaminhamento simultâneo registra uma vez', async () => {
    const id = await t.criarOS({ status: 'encaminhada', empresa: 'Empresa A' });
    const rs = await Promise.all(Array.from({ length: N }, () =>
      t.api('POST', `/api/ordens/${id}/encaminhar`, goldman.token, { equipe: 'Equipe 1' })));
    const ok = rs.filter(r => r.status === 200).length;
    assert.equal((await t.lerOS(id)).historico.filter(h => h.status === 'direcionada').length, ok);
    for (const r of rs.filter(r => r.status !== 200)) assert.equal(r.status, 409);
  });

  test('edições simultâneas a partir da mesma tela: só a primeira grava', async () => {
    const id = await t.criarOS({ status: 'aberta' });
    const tela = (await t.api('GET', `/api/ordens/${id}`, seinfra.token)).json;
    const rs = await Promise.all(Array.from({ length: N }, (_, i) =>
      t.api('PUT', `/api/ordens/${id}`, seinfra.token, {
        versao: tela.versao,
        historico: [...tela.historico, { status: 'aberta', data: new Date().toISOString(), obs: `obs ${i}` }],
      })));
    assert.equal(rs.filter(r => r.status === 200).length, 1);
    assert.equal((await t.lerOS(id)).historico.length, 2);
  });
});
