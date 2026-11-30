// Harness dos testes de integração do servidor legado.
// Sobe o app Express numa porta efêmera contra um PostgreSQL de TESTE
// (TEST_DATABASE_URL). O banco é zerado a cada arquivo de teste — nunca
// aponte TEST_DATABASE_URL para o banco de produção.
const { randomUUID } = require('node:crypto');
const { after } = require('node:test');

// O server.js é carregado uma vez por arquivo de teste (cache do require), e
// o pool dele é compartilhado entre os describe do arquivo: só é encerrado no
// fim do arquivo, não a cada describe.
let poolCompartilhado = null;
after(async () => { if (poolCompartilhado) await poolCompartilhado.end(); });

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const temBanco = !!TEST_DATABASE_URL;

// Foto mínima válida (data URI JPEG) para os endpoints que exigem foto.
const FOTO = 'data:image/jpeg;base64,' + Buffer.alloc(64, 7).toString('base64');
const GPS = '-7.115000,-34.863000';

// opcoes.semJwtSecret: sobe o servidor sem JWT_SECRET no ambiente.
async function subirServidor(opcoes = {}) {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  if (opcoes.semJwtSecret) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = process.env.JWT_SECRET || 'segredo-de-teste';
  const { app, pool, iniciarBanco, JWT_SECRET } = require('../server.js');
  poolCompartilhado = pool;
  await pool.query('DROP TABLE IF EXISTS ordens_servico, usuarios, auditoria CASCADE');
  await iniciarBanco();
  await pool.query('DELETE FROM usuarios'); // remove o admin criado pelo seed
  const server = await new Promise(resolve => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const jwt = require('jsonwebtoken');

  // Cria um usuário direto no banco e devolve { id, token }.
  async function criarUsuario(perfil, extra = {}) {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO usuarios (id, nome, email, senha_hash, perfil, equipe_nome, empresa)
       VALUES ($1, $2, $3, 'x', $4, $5, $6)`,
      [id, extra.nome || `${perfil} ${id.slice(0, 4)}`, `${id}@teste.local`, perfil,
       extra.equipe_nome || null, extra.empresa || null]
    );
    const token = jwt.sign({ sub: id, perfil }, JWT_SECRET, { expiresIn: '1h' });
    return { id, token };
  }

  async function api(metodo, caminho, token, corpo) {
    const r = await fetch(base + caminho, {
      method: metodo,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      // requisição que nunca responde (erro não tratado no servidor) falha o teste
      signal: AbortSignal.timeout(10000),
    });
    let json = null;
    try { json = await r.json(); } catch {}
    return { status: r.status, json };
  }

  // Cria uma O.S. direto no banco, no status pedido.
  async function criarOS(campos = {}) {
    const id = randomUUID();
    const numero = 'OS-T-' + id.slice(0, 8);
    await pool.query(
      `INSERT INTO ordens_servico (id, numero, tipo, descricao, endereco, status,
         empresa_designada, equipe_designada, criado_por, historico, pausada)
       VALUES ($1,$2,'Outros','desc','Rua A',$3,$4,$5,$6,$7,$8)`,
      [id, numero, campos.status || 'aberta', campos.empresa || null, campos.equipe || null,
       campos.criadoPor || null,
       JSON.stringify(campos.historico || [{ status: 'aberta', data: new Date().toISOString(), obs: 'aberta' }]),
       !!campos.pausada]
    );
    return id;
  }

  async function lerOS(id) {
    const { rows } = await pool.query('SELECT * FROM ordens_servico WHERE id = $1', [id]);
    return rows[0];
  }

  async function fechar() {
    await new Promise(resolve => server.close(resolve));
  }

  return { base, pool, api, criarUsuario, criarOS, lerOS, fechar };
}

module.exports = { temBanco, subirServidor, FOTO, GPS };
