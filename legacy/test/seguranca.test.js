// Funções puras de segurança: limitador de tentativas de login e política de senha.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { criarLimitador, motivoSenhaFraca } = require('../seguranca');

describe('criarLimitador', () => {
  test('bloqueia a chave depois de max falhas dentro da janela', () => {
    const lim = criarLimitador({ max: 3, janelaMs: 1000 });
    assert.equal(lim.bloqueado('a', 0), 0);
    lim.registrarFalha('a', 0);
    lim.registrarFalha('a', 100);
    assert.equal(lim.bloqueado('a', 200), 0);
    lim.registrarFalha('a', 200);
    // bloqueado até a falha mais antiga sair da janela (0 + 1000)
    assert.equal(lim.bloqueado('a', 300), 700);
    assert.equal(lim.bloqueado('b', 300), 0, 'outra chave não é afetada');
  });

  test('libera quando as falhas antigas saem da janela', () => {
    const lim = criarLimitador({ max: 2, janelaMs: 1000 });
    lim.registrarFalha('a', 0);
    lim.registrarFalha('a', 500);
    assert.ok(lim.bloqueado('a', 600) > 0);
    assert.equal(lim.bloqueado('a', 1001), 0);
  });

  test('limpar zera as falhas da chave', () => {
    const lim = criarLimitador({ max: 1, janelaMs: 1000 });
    lim.registrarFalha('a', 0);
    assert.ok(lim.bloqueado('a', 1) > 0);
    lim.limpar('a');
    assert.equal(lim.bloqueado('a', 2), 0);
  });

  test('desfazer remove só a falha mais recente da chave', () => {
    const lim = criarLimitador({ max: 2, janelaMs: 1000 });
    lim.registrarFalha('a', 0);
    lim.registrarFalha('a', 10);
    assert.ok(lim.bloqueado('a', 20) > 0);
    lim.desfazer('a');
    assert.equal(lim.bloqueado('a', 20), 0);
    lim.desfazer('a');
    lim.desfazer('a'); // sem falhas: não quebra
    assert.equal(lim.tamanho(), 0);
  });

  test('chave vazia nunca é limitada', () => {
    const lim = criarLimitador({ max: 1, janelaMs: 1000 });
    lim.registrarFalha('', 0);
    lim.registrarFalha(null, 0);
    assert.equal(lim.bloqueado('', 1), 0);
    assert.equal(lim.bloqueado(null, 1), 0);
  });

  test('a memória não cresce sem limite com chaves aleatórias', () => {
    const lim = criarLimitador({ max: 5, janelaMs: 1000, maxChaves: 100 });
    for (let i = 0; i < 1000; i++) lim.registrarFalha('k' + i, i);
    assert.ok(lim.tamanho() <= 100, `tamanho ${lim.tamanho()}`);
  });
});

describe('motivoSenhaFraca', () => {
  test('aceita senha de 8 caracteres ou mais', () => {
    assert.equal(motivoSenhaFraca('abcd1234'), null);
    assert.equal(motivoSenhaFraca('çãõéíúâ!'), null);
  });

  test('recusa senha curta, vazia ou que não é texto', () => {
    assert.match(motivoSenhaFraca('1234567'), /8 caracteres/);
    assert.match(motivoSenhaFraca(''), /8 caracteres/);
    assert.match(motivoSenhaFraca(12345678), /texto/);
    assert.match(motivoSenhaFraca(undefined), /texto/);
  });

  test('recusa senha acima de 72 bytes (o bcrypt ignoraria o resto)', () => {
    assert.equal(motivoSenhaFraca('a'.repeat(72)), null);
    assert.match(motivoSenhaFraca('a'.repeat(73)), /longa/);
    // 37 'ç' = 74 bytes em UTF-8
    assert.match(motivoSenhaFraca('ç'.repeat(37)), /longa/);
  });

  test('recusa senha só de espaços', () => {
    assert.match(motivoSenhaFraca('        '), /espaços/);
  });
});
