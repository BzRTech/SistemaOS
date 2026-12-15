require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');
const jwt    = require('jsonwebtoken');
const {
  podeAcessarOS, motivoBloqueioEdicao, acrescentarHistorico,
  fotoValida, fotosValidas, fotosNovasValidas, gpsValido,
} = require('./regras');
const { criarLimitador, motivoSenhaFraca } = require('./seguranca');
const ERRO_GPS_INVALIDO = 'GPS inválido: envie as coordenadas como "latitude,longitude".';
const ERRO_FOTO_INVALIDA = 'Foto inválida: envie uma imagem (JPEG, PNG, WebP ou GIF).';

const app = express();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('ERRO: defina DATABASE_URL no arquivo .env (veja .env.example)');
  process.exit(1);
}

// Neon e outros bancos gerenciados exigem SSL; Postgres local não.
const precisaSSL = /sslmode=require|neon\.tech|\.aws\.|\.azure\./i.test(databaseUrl);
const pool = new Pool({
  connectionString: databaseUrl,
  ssl: precisaSSL ? { rejectUnauthorized: false } : false,
});

// Sem JWT_SECRET definido, o segredo NÃO pode ser um valor fixo do código:
// quem lê o repositório forjaria um token de admin. Usa um segredo aleatório
// por processo — os logins caem a cada reinício, até a variável ser definida.
const JWT_SECRET = process.env.JWT_SECRET || (() => {
  console.warn('⚠  JWT_SECRET não definido: usando segredo aleatório (os logins caem a cada reinício). Defina JWT_SECRET no ambiente.');
  return require('crypto').randomBytes(48).toString('hex');
})();
const JWT_EXPIRY = '8h';

// Quantos proxies à frente do app são confiáveis para o IP do cliente
// (X-Forwarded-For). O padrão `true` confia em toda a cadeia, e o IP pode ser
// forjado pelo próprio cliente. Em produção, defina TRUST_PROXY com o número de
// proxies do provedor (ex.: 1) — a auditoria guarda a cadeia completa de todo modo.
function lerTrustProxy(v) {
  if (v === undefined || v === '' || v === 'true') return true;
  if (v === 'false') return false;
  return /^\d+$/.test(v) ? Number(v) : v;
}
app.set('trust proxy', lerTrustProxy(process.env.TRUST_PROXY));
app.use(cors());
app.disable('x-powered-by');

// Cabeçalhos de segurança em todas as respostas. Sem CSP de scripts: as páginas
// usam script inline; o que vai aqui não muda o funcionamento delas.
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    // a impressão usa iframe da própria origem
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
    'Referrer-Policy': 'same-origin',
    // a equipe de campo usa GPS e câmera; o resto fica desligado
    'Permissions-Policy': 'geolocation=(self), camera=(self), microphone=(), payment=(), usb=()',
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
  // respostas da API trazem dados pessoais e fotos: nada de cache no aparelho
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
});

// Erro 500 não devolve a mensagem interna (texto do Postgres, nomes de colunas):
// ela vai para o log com um código curto, e o usuário recebe só o código.
// Fica aqui, e não em cada rota, para valer também para as rotas futuras.
app.use((req, res, next) => {
  const json = res.json.bind(res);
  res.json = (corpo) => {
    if (res.statusCode >= 500 && corpo && typeof corpo === 'object' && 'erro' in corpo) {
      const ref = require('crypto').randomBytes(4).toString('hex');
      console.error(`[erro ${ref}] ${req.method} ${req.originalUrl.split('?')[0]}:`, corpo.erro);
      return json({ erro: `Erro interno do servidor (código ${ref}). Se persistir, informe este código.`, ref });
    }
    return json(corpo);
  };
  next();
});

app.use(express.json({ limit: '20mb' }));
// Só as páginas e os assets públicos. Servir a pasta inteira expunha o código
// do servidor, package*.json e os testes.
const ARQUIVOS_PUBLICOS = new Set([
  'index.html', 'login.html', 'dashboard.html', 'usuarios.html', 'auditoria.html',
  'bairros-jp.js', 'exemplo-buracos.csv',
]);
const estatico = express.static(__dirname, { index: false });
app.use('/vendor', express.static(path.join(__dirname, 'vendor')));
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const nome = req.path === '/' ? 'index.html' : req.path.slice(1);
  if (!ARQUIVOS_PUBLICOS.has(nome)) return next();
  if (req.path === '/') req.url = '/index.html';
  estatico(req, res, next);
});

// Perfis de acesso:
//  admin      — acesso total
//  seinfra    — abre/importa OS, direciona p/ empresa e faz a validação final
//  assistente — auxiliar da SEINFRA: só abre OS e escolhe a empresa (não valida)
//  goldman    — empresa: recebe a OS e direciona para a equipe de campo
//  gestor     — responsável pela empresa: valida (aceita/rejeita) o serviço da equipe
//  equipe     — executa em campo
const PERFIS_VALIDOS = ['admin', 'seinfra', 'assistente', 'goldman', 'gestor', 'equipe'];
// Perfis vinculados a uma empresa (campo `empresa` obrigatório).
const PERFIS_COM_EMPRESA = ['goldman', 'gestor'];
// Empresas são dinâmicas (cadastradas via usuários goldman). Equipes são os 6 slots por empresa.
const EQUIPES_VALIDAS = ['Equipe 1', 'Equipe 2', 'Equipe 3', 'Equipe 4', 'Equipe 5', 'Equipe 6'];
const STATUS_VALIDOS = ['aberta', 'encaminhada', 'direcionada', 'em_execucao', 'aguardando_gestor', 'aguardando_validacao', 'fechada', 'reaberta'];

async function iniciarBanco() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ordens_servico (
      id              TEXT PRIMARY KEY,
      numero          TEXT UNIQUE NOT NULL,
      tipo            TEXT,
      descricao       TEXT,
      endereco        TEXT,
      bairro          TEXT,
      referencia      TEXT,
      solicitante     TEXT,
      responsavel     TEXT,
      equipe          TEXT,
      prioridade      TEXT DEFAULT 'media',
      prazo           DATE,
      status          TEXT DEFAULT 'aberta',
      ocorrencias     INTEGER DEFAULT 1,
      primeira_ocorrencia DATE,
      tag             TEXT DEFAULT '',
      foto_abertura   TEXT,
      foto_conclusao  TEXT,
      historico       JSONB DEFAULT '[]',
      criado_em       TIMESTAMPTZ DEFAULT NOW(),
      atualizado_em   TIMESTAMPTZ DEFAULT NOW(),
      concluido_em    TIMESTAMPTZ
    )
  `);

  // Migração: colunas novas em bancos existentes
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS ocorrencias INTEGER DEFAULT 1`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS primeira_ocorrencia DATE`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS tag TEXT DEFAULT ''`);

  // Migração: novas colunas de workflow
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS empresa_designada TEXT`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS equipe_designada TEXT`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS foto_inicio TEXT`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS foto_fim TEXT`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS gps_inicio TEXT`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS gps_fim TEXT`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS data_inicio_servico TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS data_fim_servico TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS validado_por TEXT`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS validado_em TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS motivo_rejeicao TEXT`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS data_solicitacao DATE`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS fotos_pdf TEXT`);
  // Rastreia quem abriu a OS — o assistente só edita/exclui as próprias OS.
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS criado_por TEXT`);
  // Guarda a validação do gestor da empresa (etapa anterior à validação SEINFRA).
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS validado_gestor_por TEXT`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS validado_gestor_em TIMESTAMPTZ`);
  // Arquivo de TODAS as fotos de campo (início/fim) de todos os ciclos — preserva
  // as fotos das execuções rejeitadas quando a OS é reaberta e refeita.
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS fotos_campo JSONB DEFAULT '[]'`);
  // Pausa do serviço em campo: a O.S. segue "em_execucao", só com a marca de
  // pausada. Pausar e retomar exigem foto + GPS (vão para fotos_campo).
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS pausada BOOLEAN DEFAULT FALSE`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS motivo_pausa TEXT`);
  await pool.query(`ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS pausada_em TIMESTAMPTZ`);

  // Migração: remover NOT NULL de solicitante (para compatibilidade)
  try {
    await pool.query(`ALTER TABLE ordens_servico ALTER COLUMN solicitante DROP NOT NULL`);
  } catch {}

  // Migração: renomeia colunas antigas se existirem
  const renames = [
    ['fotos_abertura', 'foto_abertura'],
    ['fotos_conclusao', 'foto_conclusao'],
  ];
  for (const [antiga, nova] of renames) {
    try {
      await pool.query(`ALTER TABLE ordens_servico RENAME COLUMN ${antiga} TO ${nova}`);
      console.log(`Migração: ${antiga} -> ${nova}`);
    } catch {}
  }

  // Migração do historico legado (TEXT/JSON com conteúdo inválido: '',
  // 'null', JSON duplamente codificado, lixo) para JSONB saneado.
  // Tudo em UM único comando (DO block): funciona inclusive atrás do
  // pooler do Neon (PgBouncer), que não preserva objetos de sessão.
  await pool.query(`
    DO $mig$
    DECLARE
      coltype text;
      r record;
      v jsonb;
    BEGIN
      -- Fotos no esquema antigo eram arrays JSONB (fotos_abertura etc.);
      -- converte para TEXT preservando a primeira foto
      FOR r IN
        SELECT attname AS col, format_type(atttypid, atttypmod) AS tipo
        FROM pg_attribute
        WHERE attrelid = 'ordens_servico'::regclass
          AND attname IN ('foto_abertura', 'foto_conclusao')
          AND NOT attisdropped
          AND format_type(atttypid, atttypmod) IN ('json', 'jsonb')
      LOOP
        RAISE NOTICE 'Migrando % de % para text', r.col, r.tipo;
        EXECUTE format('ALTER TABLE ordens_servico ALTER COLUMN %I DROP DEFAULT', r.col);
        EXECUTE format(
          'ALTER TABLE ordens_servico ALTER COLUMN %I TYPE text USING (
             CASE
               WHEN %I IS NULL THEN NULL
               WHEN jsonb_typeof(%I::jsonb) = ''array''  THEN %I::jsonb ->> 0
               WHEN jsonb_typeof(%I::jsonb) = ''string'' THEN %I::jsonb #>> ''{}''
               ELSE NULL
             END)',
          r.col, r.col, r.col, r.col, r.col, r.col);
      END LOOP;

      SELECT format_type(atttypid, atttypmod) INTO coltype
      FROM pg_attribute
      WHERE attrelid = 'ordens_servico'::regclass
        AND attname = 'historico' AND NOT attisdropped;

      IF coltype IS NOT NULL AND coltype <> 'jsonb' THEN
        RAISE NOTICE 'Migrando historico de % para jsonb', coltype;
        ALTER TABLE ordens_servico ALTER COLUMN historico DROP DEFAULT;
        ALTER TABLE ordens_servico ALTER COLUMN historico TYPE text USING historico::text;
        FOR r IN SELECT id, historico AS h FROM ordens_servico LOOP
          BEGIN
            v := r.h::jsonb;
          EXCEPTION WHEN others THEN
            v := '[]'::jsonb;
          END;
          IF v IS NULL THEN v := '[]'::jsonb; END IF;
          UPDATE ordens_servico SET historico = v::text WHERE id = r.id;
        END LOOP;
        ALTER TABLE ordens_servico ALTER COLUMN historico TYPE jsonb USING historico::jsonb;
        ALTER TABLE ordens_servico ALTER COLUMN historico SET DEFAULT '[]'::jsonb;
      END IF;

      -- desembrulha historico gravado como string JSON ('"[{...}]"')
      FOR r IN SELECT id, historico AS h FROM ordens_servico
               WHERE jsonb_typeof(historico) = 'string' LOOP
        BEGIN
          v := (r.h #>> '{}')::jsonb;
        EXCEPTION WHEN others THEN
          v := '[]'::jsonb;
        END;
        IF v IS NULL OR jsonb_typeof(v) <> 'array' THEN v := '[]'::jsonb; END IF;
        UPDATE ordens_servico SET historico = v WHERE id = r.id;
      END LOOP;

      UPDATE ordens_servico SET historico = '[]'::jsonb
      WHERE historico IS NULL OR jsonb_typeof(historico) <> 'array';
    END
    $mig$
  `);

  await pool.query(`CREATE INDEX IF NOT EXISTS idx_os_status ON ordens_servico (status)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_os_criado_em ON ordens_servico (criado_em DESC)`);

  // ── Tabela de usuários ─────────────────────────────────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id            TEXT PRIMARY KEY,
      nome          TEXT NOT NULL,
      email         TEXT UNIQUE NOT NULL,
      senha_hash    TEXT NOT NULL,
      perfil        TEXT NOT NULL DEFAULT 'goldman'
                    CHECK (perfil IN ('admin', 'seinfra', 'assistente', 'goldman', 'gestor', 'equipe')),
      equipe_nome   TEXT,
      ativo         BOOLEAN NOT NULL DEFAULT true,
      criado_em     TIMESTAMPTZ DEFAULT NOW(),
      ultimo_acesso TIMESTAMPTZ
    )
  `);

  // Migração: remove constraints CHECK antigas incondicionalmente
  await pool.query(`
    DO $drop_ck$
    BEGIN
      ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_role_check;
    EXCEPTION WHEN others THEN NULL;
    END $drop_ck$
  `);
  await pool.query(`
    DO $drop_ck2$
    BEGIN
      ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_perfil_check;
    EXCEPTION WHEN others THEN NULL;
    END $drop_ck2$
  `);

  // Migração: coluna 'role' -> 'perfil' e novos valores
  await pool.query(`
    DO $mig_usr$
    DECLARE
      col_exists boolean;
    BEGIN
      SELECT EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = 'usuarios'::regclass
          AND attname = 'role' AND NOT attisdropped
      ) INTO col_exists;

      IF col_exists THEN
        UPDATE usuarios SET role = 'admin' WHERE role = 'empresa';
        UPDATE usuarios SET role = 'goldman' WHERE role IN ('operador', 'coordenador');
        UPDATE usuarios SET role = 'equipe' WHERE role = 'visualizador';

        BEGIN
          ALTER TABLE usuarios RENAME COLUMN role TO perfil;
        EXCEPTION WHEN others THEN NULL;
        END;
      END IF;

      -- Migra perfis antigos para novos (caso a coluna ja seja 'perfil')
      UPDATE usuarios SET perfil = 'goldman' WHERE perfil IN ('operador', 'coordenador');
      UPDATE usuarios SET perfil = 'equipe'  WHERE perfil = 'visualizador';
    END
    $mig_usr$
  `);

  // Migração: adicionar coluna equipe_nome se não existir
  await pool.query(`ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS equipe_nome TEXT`);
  // Migração: adicionar coluna empresa para vincular equipe à empresa
  await pool.query(`ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS empresa TEXT`);
  // Versão da sessão: vai dentro do token (claim `sv`). Incrementar invalida
  // todos os tokens já emitidos para a pessoa (troca de senha, "encerrar sessões").
  await pool.query(`ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS sessao_versao INTEGER NOT NULL DEFAULT 0`);

  // Cria o primeiro usuário (admin) se o banco estiver vazio
  const { rows: semUsuarios } = await pool.query('SELECT id FROM usuarios LIMIT 1');
  if (!semUsuarios.length) {
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@sistema.local';
    const adminSenha = process.env.ADMIN_SENHA || 'admin123';
    const hash = await bcrypt.hash(adminSenha, 12);
    await pool.query(
      `INSERT INTO usuarios (id, nome, email, senha_hash, perfil)
       VALUES ($1, 'Administrador', $2, $3, 'admin')`,
      [uuidv4(), adminEmail, hash]
    );
    console.log(`Usuário inicial criado — email: ${adminEmail}`);
    if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_SENHA) {
      console.warn('⚠  Defina ADMIN_EMAIL e ADMIN_SENHA nas variáveis de ambiente!');
    }
  }

  // ─── Tabela de auditoria ───────────────────────────────────────────────────
  // Registra entradas no sistema (login/logout) e toda movimentação relevante
  // de O.S. e de usuários, para consulta posterior (auditoria).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auditoria (
      id            TEXT PRIMARY KEY,
      criado_em     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      usuario_id    TEXT,
      usuario_nome  TEXT,
      usuario_email TEXT,
      perfil        TEXT,
      empresa       TEXT,
      categoria     TEXT NOT NULL DEFAULT 'sistema',
      acao          TEXT NOT NULL,
      entidade      TEXT,
      entidade_id   TEXT,
      entidade_ref  TEXT,
      descricao     TEXT,
      detalhe       JSONB NOT NULL DEFAULT '{}',
      ip            TEXT,
      user_agent    TEXT
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_auditoria_criado_em ON auditoria (criado_em DESC)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_auditoria_acao ON auditoria (acao)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_auditoria_categoria ON auditoria (categoria)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_auditoria_usuario ON auditoria (usuario_id)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_auditoria_entidade ON auditoria (entidade_id)`);
  // X-Forwarded-For como chegou: permite conferir o IP quando há proxies na frente.
  await pool.query(`ALTER TABLE auditoria ADD COLUMN IF NOT EXISTS ip_cadeia TEXT`);
  // A auditoria é somente inserção: o banco recusa UPDATE, DELETE e TRUNCATE,
  // mesmo vindos de um bug no app ou de alguém com acesso ao banco pelo app.
  // (Para expurgo por retenção, o DBA desabilita a trigger conscientemente.)
  // Tudo num bloco só, com trava: dois servidores subindo ao mesmo tempo (deploy)
  // não podem criar a mesma função/trigger em paralelo e derrubar o boot.
  await pool.query(`
    DO $aud$
    BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('sistemaos.auditoria_imutavel'));
      IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'auditoria_somente_insercao') THEN
        CREATE FUNCTION auditoria_somente_insercao() RETURNS trigger
        LANGUAGE plpgsql AS $f$
        BEGIN
          RAISE EXCEPTION 'auditoria é somente inserção: registros não podem ser alterados nem apagados';
        END
        $f$;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_trigger
                      WHERE tgname = 'auditoria_imutavel' AND tgrelid = 'auditoria'::regclass) THEN
        CREATE TRIGGER auditoria_imutavel BEFORE UPDATE OR DELETE ON auditoria
          FOR EACH ROW EXECUTE FUNCTION auditoria_somente_insercao();
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_trigger
                      WHERE tgname = 'auditoria_sem_truncate' AND tgrelid = 'auditoria'::regclass) THEN
        CREATE TRIGGER auditoria_sem_truncate BEFORE TRUNCATE ON auditoria
          FOR EACH STATEMENT EXECUTE FUNCTION auditoria_somente_insercao();
      END IF;
    END
    $aud$
  `);

  console.log('Banco de dados pronto!');
}

// Próximo número sequencial do ano. Recebe um client para poder rodar
// dentro de uma transação (importação em lote).
async function gerarNumeroOS(client, ano = new Date().getFullYear()) {
  const { rows } = await client.query(
    `SELECT COALESCE(MAX(NULLIF(split_part(numero, '-', 3), '')::int), 0) AS seq
     FROM ordens_servico WHERE numero LIKE $1`,
    [`OS-${ano}-%`]
  );
  return rows[0].seq + 1;
}

const fmtNumero = (ano, seq) => `OS-${ano}-${String(seq).padStart(4, '0')}`;

// historico pode vir como array (jsonb), string JSON ou até string
// duplamente codificada em bases legadas — nunca deixa quebrar a resposta
function parseHistorico(v) {
  for (let i = 0; i < 2 && typeof v === 'string'; i++) {
    try { v = JSON.parse(v); } catch { return []; }
  }
  return Array.isArray(v) ? v : [];
}

// EXIF entrega data/hora como "YYYY:MM:DD HH:MM:SS" — os dois-pontos na data
// não são aceitos pelo Postgres. Converte para um timestamp ISO válido.
function normalizarDataHora(dh) {
  if (!dh) return null;
  const s = String(dh).trim();
  const m = s.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

// fotos: a coluna TEXT guarda um data URI único (legado) ou um array JSON
// de data URIs (várias fotos). Sempre devolve array.
function parseFotos(v) {
  if (!v) return [];
  if (typeof v === 'string' && v.trim().startsWith('[')) {
    try { const a = JSON.parse(v); return Array.isArray(a) ? a.filter(Boolean) : []; }
    catch { return []; }
  }
  return [v];
}

// Arquivo de fotos de campo (JSONB) — pode vir como array (pg) ou string JSON.
// Cada item: { tipo:'inicio'|'pausa'|'retomada'|'fim', ciclo, foto, gps, dataHora,
//              criadoEm, refeita?, motivo? (pausa) }
function parseFotosCampo(v) {
  if (!v) return [];
  if (typeof v === 'string') {
    try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch { return []; }
  }
  return Array.isArray(v) ? v : [];
}

// normaliza para gravação: 0 fotos → NULL, 1 → texto puro, 2+ → JSON
function serializarFotos(v) {
  const fotos = Array.isArray(v) ? v.filter(Boolean) : parseFotos(v);
  if (!fotos.length) return null;
  return fotos.length === 1 ? fotos[0] : JSON.stringify(fotos);
}

function mapRow(r, incluirFotos) {
  const fotosAbertura = parseFotos(r.foto_abertura);
  const fotosConclusao = parseFotos(r.foto_conclusao);
  return {
    id: r.id, numero: r.numero, tipo: r.tipo, descricao: r.descricao,
    endereco: r.endereco, bairro: r.bairro, referencia: r.referencia,
    solicitante: r.solicitante, responsavel: r.responsavel, equipe: r.equipe,
    prioridade: r.prioridade, prazo: r.prazo, status: r.status,
    ocorrencias: r.ocorrencias || 1,
    primeiraOcorrencia: r.primeira_ocorrencia,
    tag: r.tag || '',
    temFotoAbertura: fotosAbertura.length > 0,
    temFotoConclusao: fotosConclusao.length > 0,
    fotoAbertura: incluirFotos ? (fotosAbertura[0] || null) : undefined,
    fotosAbertura: incluirFotos ? fotosAbertura : undefined,
    fotoConclusao: incluirFotos ? (fotosConclusao[0] || null) : undefined,
    historico: parseHistorico(r.historico),
    criadoEm: r.criado_em, atualizadoEm: r.atualizado_em, concluidoEm: r.concluido_em,
    // Novos campos de workflow
    empresaDesignada: r.empresa_designada || null,
    equipeDesignada: r.equipe_designada || null,
    fotoInicio: incluirFotos ? (r.foto_inicio || null) : undefined,
    fotoFim: incluirFotos ? (r.foto_fim || null) : undefined,
    gpsInicio: r.gps_inicio || null,
    gpsFim: r.gps_fim || null,
    dataInicioServico: r.data_inicio_servico || null,
    dataFimServico: r.data_fim_servico || null,
    validadoPor: r.validado_por || null,
    validadoEm: r.validado_em || null,
    validadoGestorPor: r.validado_gestor_por || null,
    validadoGestorEm: r.validado_gestor_em || null,
    fotosCampo: incluirFotos ? parseFotosCampo(r.fotos_campo) : undefined,
    motivoRejeicao: r.motivo_rejeicao || null,
    // A pausa só vale enquanto a O.S. está em execução — se o status mudar por
    // outro caminho (edição do admin), a marca antiga não aparece.
    pausada: !!r.pausada && r.status === 'em_execucao',
    motivoPausa: (r.pausada && r.status === 'em_execucao') ? (r.motivo_pausa || null) : null,
    pausadaEm: (r.pausada && r.status === 'em_execucao') ? (r.pausada_em || null) : null,
    dataSolicitacao: r.data_solicitacao || null,
    // a tela usa para mostrar cancelar/excluir ao assistente só nas O.S. dele
    criadoPor: r.criado_por || null,
    // versão da linha (xmin): a tela devolve no PUT para detectar edição sobre dado velho
    versao: r.versao || undefined,
    fotosPdf: incluirFotos ? parseFotos(r.fotos_pdf) : undefined,
  };
}

// ─── Trava otimista ───────────────────────────────────────────────────────────
// As ações leem a O.S., montam histórico/fotos em memória e gravam de volta.
// Sem trava, duas requisições simultâneas (toque duplo no celular, gestor
// validando enquanto a equipe refaz a foto) gravam uma por cima da outra.
// O UPDATE só acontece se a linha não mudou desde a leitura: xmin é a versão
// da linha no Postgres e muda a cada gravação. Senão, 409.
const ERRO_CONFLITO = 'Esta O.S. acabou de ser alterada por outra ação. Recarregue a tela e tente de novo.';

async function buscarOS(id) {
  const { rows } = await pool.query(
    'SELECT *, xmin::text AS versao FROM ordens_servico WHERE id = $1', [id]
  );
  return rows[0] || null;
}

// ─── Auditoria ────────────────────────────────────────────────────────────────
// Toda entrada no sistema e toda movimentação de O.S./usuário viram uma linha
// aqui. É registro de auditoria: nunca pode derrubar a requisição que o gerou,
// por isso qualquer erro de gravação é apenas logado no console.
const CATEGORIAS_AUDITORIA = ['acesso', 'ordem', 'usuario', 'sistema'];

// IP do cliente segundo o `trust proxy` (TRUST_PROXY).
function ipDaRequisicao(req) {
  const ip = req.ip || (req.socket && req.socket.remoteAddress) || '';
  return ip.replace(/^::ffff:/, '').slice(0, 60) || null;
}
function cadeiaDeIps(req) {
  const fwd = req.headers['x-forwarded-for'];
  const v = Array.isArray(fwd) ? fwd.join(', ') : fwd;
  return v ? String(v).slice(0, 300) : null;
}

async function auditar(req, dados) {
  try {
    const u = dados.usuario || (req && req.usuario) || {};
    await pool.query(
      `INSERT INTO auditoria
         (id, usuario_id, usuario_nome, usuario_email, perfil, empresa,
          categoria, acao, entidade, entidade_id, entidade_ref, descricao,
          detalhe, ip, user_agent, ip_cadeia)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        uuidv4(), u.id || null, u.nome || null, u.email || null,
        u.perfil || null, u.empresa || null,
        CATEGORIAS_AUDITORIA.includes(dados.categoria) ? dados.categoria : 'sistema',
        String(dados.acao || 'desconhecida').slice(0, 60),
        dados.entidade || null,
        dados.entidadeId || null,
        dados.entidadeRef ? String(dados.entidadeRef).slice(0, 120) : null,
        dados.descricao ? String(dados.descricao).slice(0, 500) : null,
        JSON.stringify(dados.detalhe || {}),
        req ? ipDaRequisicao(req) : null,
        req ? String(req.headers['user-agent'] || '').slice(0, 300) : null,
        req ? cadeiaDeIps(req) : null,
      ]
    );
  } catch (e) {
    console.error('auditoria:', e.message);
  }
}

// ─── Auth / usuários ───────────────────────────────────────────────────────────
// Emite o token de acesso. `sv` é a versão da sessão: quando muda no banco
// (troca de senha, "encerrar sessões"), os tokens antigos deixam de valer.
function emitirToken(u) {
  const payload = { sub: u.id, perfil: u.perfil, sv: Number(u.sessao_versao) || 0 };
  if (u.equipe_nome) payload.equipe_nome = u.equipe_nome;
  if (u.empresa) payload.empresa = u.empresa;
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRY });
}

// Eventos de segurança que um atacante pode repetir à vontade (token forjado,
// insistir numa rota proibida) são auditados com limite por origem, para não
// inundar a auditoria: o primeiro registro basta para acender o alerta.
const avisosTokenInvalido = criarLimitador({ max: 5, janelaMs: 60 * 1000 });
const avisosAcessoNegado  = criarLimitador({ max: 20, janelaMs: 60 * 1000 });
function auditarComLimite(limitador, chave, req, dados) {
  if (limitador.bloqueado(chave)) return;
  limitador.registrarFalha(chave);
  auditar(req, dados);
}

// Token com assinatura inválida não é sessão expirada: é alguém tentando forjar
// ou adulterar um token. O `sub` alegado vai no detalhe, mas não como autor.
// Só erros que indicam token adulterado: "jwt malformed" é o que chega de uma
// aba que ficou com token "null" depois do logout, e não é ataque.
const MOTIVOS_TOKEN_FORJADO = new Set(['invalid signature', 'invalid algorithm', 'jwt signature is required']);
function auditarTokenInvalido(req, token, erro) {
  let alegado = {};
  try { alegado = jwt.decode(token) || {}; } catch {}
  // Sem IP confiável, o atacante gira o X-Forwarded-For: aí o limite é global.
  const chave = LIMITAR_POR_IP ? ipDaRequisicao(req) : 'global';
  auditarComLimite(avisosTokenInvalido, chave, req, {
    categoria: 'acesso', acao: 'token_invalido', usuario: {},
    entidadeRef: `${req.method} ${req.path}`,
    descricao: 'Requisição com token de acesso inválido (assinatura não confere ou token malformado)',
    detalhe: { motivo: String(erro.message || '').slice(0, 100), subAlegado: alegado.sub ? String(alegado.sub).slice(0, 64) : null },
  });
}

function autenticar(papeis) {
  return async (req, res, next) => {
    const header = req.headers.authorization || '';
    const token  = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ erro: 'Não autenticado' });
    let payload;
    try {
      payload = jwt.verify(token, JWT_SECRET);
    } catch (e) {
      if (MOTIVOS_TOKEN_FORJADO.has(e.message)) auditarTokenInvalido(req, token, e);
      return res.status(401).json({ erro: 'Token inválido ou expirado' });
    }
    try {
      const { rows } = await pool.query(
        'SELECT id, nome, email, perfil, equipe_nome, empresa, ativo, sessao_versao FROM usuarios WHERE id = $1',
        [payload.sub]
      );
      if (!rows.length || !rows[0].ativo)
        return res.status(401).json({ erro: 'Usuário inválido ou inativo' });
      const { sessao_versao, ...usuario } = rows[0];
      // Tokens emitidos antes desta versão não têm `sv`: valem como versão 0.
      if ((Number(payload.sv) || 0) !== sessao_versao)
        return res.status(401).json({ erro: 'Sessão encerrada. Entre novamente.' });
      req.usuario = usuario;
      // Toda recusa por permissão (aqui ou nas regras da rota) vira registro.
      res.on('finish', () => {
        if (res.statusCode !== 403) return;
        auditarComLimite(avisosAcessoNegado, usuario.id, req, {
          categoria: 'acesso', acao: 'acesso_negado',
          entidadeRef: `${req.method} ${req.baseUrl}${req.path}`,
          descricao: 'Tentou uma operação sem permissão',
        });
      });
      if (papeis && papeis.length && !papeis.includes(usuario.perfil))
        return res.status(403).json({ erro: 'Sem permissão para esta operação' });
      next();
    } catch (e) {
      res.status(500).json({ erro: e.message });
    }
  };
}
const qualquerUsuario = autenticar([]);
const somenteAdmin   = autenticar(['admin']);
const adminOuSeinfra = autenticar(['admin', 'seinfra']);
const adminOuGoldman = autenticar(['admin', 'goldman']);
const adminOuEquipe  = autenticar(['admin', 'equipe']);
// Quem pode abrir/importar/direcionar OS: SEINFRA e seus assistentes.
const criadorOS      = autenticar(['admin', 'seinfra', 'assistente']);
// Quem pode validar o serviço: gestor (etapa da empresa) e SEINFRA (etapa final).
const validadores    = autenticar(['admin', 'seinfra', 'gestor']);

// ─── Proteção contra força bruta ─────────────────────────────────────────────
// Conta as senhas erradas por e-mail (adivinhar a senha de uma conta) e por IP
// (testar muitas contas). Estourado o limite, a entrada fica recusada (429) até
// as falhas antigas saírem da janela — mesmo com a senha certa.
const JANELA_LOGIN_MS = 15 * 60 * 1000;
const limiteLoginEmail = criarLimitador({ max: 5, janelaMs: JANELA_LOGIN_MS });
const limiteLoginIp    = criarLimitador({ max: 30, janelaMs: JANELA_LOGIN_MS });
// Só com TRUST_PROXY = número de proxies (ou lista de redes) o IP é confiável.
// Com `true` (padrão) o IP sai do X-Forwarded-For que o próprio cliente envia, e
// com `false` atrás de proxy todo mundo teria o IP do proxy: contar por ele
// deixaria alguém bloquear o IP de outra pessoa, ou de todos. Nesses casos vale
// só o limite por e-mail.
const LIMITAR_POR_IP = typeof app.get('trust proxy') !== 'boolean';
// O bloqueio é auditado uma vez por janela (e-mail + IP), não a cada tentativa,
// para um ataque não inundar a auditoria.
const bloqueiosAuditados = new Map();
// Hash de uma senha qualquer: e-mail inexistente também passa pelo bcrypt, para
// o tempo de resposta não revelar quais e-mails estão cadastrados.
const HASH_FICTICIO = bcrypt.hashSync(require('crypto').randomBytes(16).toString('hex'), 12);

function esperaLogin(req, emailNorm) {
  const porIp = LIMITAR_POR_IP ? limiteLoginIp.bloqueado(ipDaRequisicao(req)) : 0;
  return Math.max(limiteLoginEmail.bloqueado(emailNorm), porIp);
}
// A tentativa é contada ANTES de conferir a senha (o bcrypt é lento: contar
// depois deixaria uma rajada simultânea passar toda pelo limite) e é
// descontada quando a senha confere.
function registrarFalhaLogin(req, emailNorm) {
  limiteLoginEmail.registrarFalha(emailNorm);
  if (LIMITAR_POR_IP) limiteLoginIp.registrarFalha(ipDaRequisicao(req));
}
function desfazerFalhaLogin(req, emailNorm) {
  limiteLoginEmail.desfazer(emailNorm);
  if (LIMITAR_POR_IP) limiteLoginIp.desfazer(ipDaRequisicao(req));
}
function recusarPorExcesso(req, res, emailNorm, espera) {
  const chave = emailNorm + '|' + ipDaRequisicao(req);
  const agora = Date.now();
  if (!(bloqueiosAuditados.get(chave) > agora)) {
    if (bloqueiosAuditados.size > 10000) bloqueiosAuditados.clear();
    bloqueiosAuditados.set(chave, agora + espera);
    auditar(req, {
      categoria: 'acesso', acao: 'login_bloqueado',
      usuario: req.usuario || { email: emailNorm },
      entidade: 'usuario', entidadeRef: emailNorm,
      descricao: 'Entrada bloqueada temporariamente por excesso de tentativas com senha errada',
      detalhe: { esperaSegundos: Math.ceil(espera / 1000) },
    });
  }
  res.set('Retry-After', String(Math.ceil(espera / 1000)));
  return res.status(429).json({
    erro: `Muitas tentativas com senha errada. Tente de novo em ${Math.ceil(espera / 60000)} minuto(s).`,
  });
}
function redefinirLimitesLogin() {
  limiteLoginEmail.redefinir();
  limiteLoginIp.redefinir();
  bloqueiosAuditados.clear();
}

// Login
app.post('/api/auth/login', async (req, res) => {
  const { email, senha } = req.body || {};
  if (!email || !senha) return res.status(400).json({ erro: 'Email e senha obrigatórios' });
  // O e-mail vira chave do limitador em memória: tamanho e tipo limitados antes.
  if (typeof email !== 'string' || typeof senha !== 'string' || email.length > 254 || senha.length > 1024)
    return res.status(400).json({ erro: 'Email ou senha inválidos' });
  const emailNorm = email.toLowerCase().trim();
  try {
    const espera = esperaLogin(req, emailNorm);
    if (espera) return recusarPorExcesso(req, res, emailNorm, espera);
    registrarFalhaLogin(req, emailNorm);
    const { rows } = await pool.query(
      'SELECT * FROM usuarios WHERE email = $1',
      [emailNorm]
    );
    const u = rows[0];
    // Toda tentativa de entrada (inclusive as que falham) fica registrada.
    if (!u || !u.ativo) {
      await bcrypt.compare(String(senha), HASH_FICTICIO);
      auditar(req, {
        categoria: 'acesso', acao: 'login_falhou',
        usuario: u ? { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, empresa: u.empresa } : { email: emailNorm },
        entidade: 'usuario', entidadeId: u ? u.id : null, entidadeRef: emailNorm,
        descricao: u ? 'Tentativa de entrada com usuário inativo' : 'Tentativa de entrada com e-mail não cadastrado',
      });
      return res.status(401).json({ erro: 'Credenciais inválidas' });
    }
    const ok = await bcrypt.compare(String(senha), u.senha_hash);
    if (!ok) {
      auditar(req, {
        categoria: 'acesso', acao: 'login_falhou',
        usuario: { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, empresa: u.empresa },
        entidade: 'usuario', entidadeId: u.id, entidadeRef: u.email,
        descricao: 'Senha incorreta',
      });
      return res.status(401).json({ erro: 'Credenciais inválidas' });
    }
    desfazerFalhaLogin(req, emailNorm);
    limiteLoginEmail.limpar(emailNorm);
    await pool.query('UPDATE usuarios SET ultimo_acesso = NOW() WHERE id = $1', [u.id]);
    auditar(req, {
      categoria: 'acesso', acao: 'login',
      usuario: { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, empresa: u.empresa },
      entidade: 'usuario', entidadeId: u.id, entidadeRef: u.email,
      descricao: `Entrou no sistema como ${u.perfil}`,
    });
    const token = emitirToken(u);
    const usuario = { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil };
    if (u.equipe_nome) usuario.equipe_nome = u.equipe_nome;
    if (u.empresa) usuario.empresa = u.empresa;
    res.json({ token, usuario });
  } catch (e) { res.status(500).json({ erro: e.message }); }
});

// Usuário atual
app.get('/api/auth/me', qualquerUsuario, (req, res) => {
  res.json({ usuario: req.usuario });
});

// Saída do sistema — registrada para fechar o par entrada/saída na auditoria.
app.post('/api/auth/logout', qualquerUsuario, (req, res) => {
  auditar(req, {
    categoria: 'acesso', acao: 'logout',
    entidade: 'usuario', entidadeId: req.usuario.id, entidadeRef: req.usuario.email,
    descricao: 'Saiu do sistema',
  });
  res.json({ ok: true });
});

// Listar usuários (admin)
app.get('/api/auth/usuarios', somenteAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, nome, email, perfil, equipe_nome, empresa, ativo, criado_em, ultimo_acesso FROM usuarios ORDER BY criado_em'
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ erro: e.message }); }
});

// Criar usuário (admin)
app.post('/api/auth/usuarios', somenteAdmin, async (req, res) => {
  const { nome, email, senha, perfil, equipe_nome, empresa } = req.body;
  if (!nome || !email || !senha || !perfil)
    return res.status(400).json({ erro: 'Campos obrigatórios: nome, email, senha, perfil' });
  if (!PERFIS_VALIDOS.includes(perfil))
    return res.status(400).json({ erro: 'Perfil inválido' });
  const senhaFraca = motivoSenhaFraca(senha);
  if (senhaFraca) return res.status(400).json({ erro: senhaFraca });
  if (perfil === 'equipe') {
    if (!equipe_nome || !EQUIPES_VALIDAS.includes(equipe_nome))
      return res.status(400).json({ erro: 'equipe_nome obrigatório para perfil equipe (Equipe 1 a Equipe 6)' });
    if (!empresa || !String(empresa).trim())
      return res.status(400).json({ erro: 'empresa obrigatória para perfil equipe' });
  }
  if (PERFIS_COM_EMPRESA.includes(perfil) && (!empresa || !String(empresa).trim()))
    return res.status(400).json({ erro: 'empresa (nome da empresa) obrigatória para os perfis Empresa e Gestor' });
  try {
    const hash = await bcrypt.hash(String(senha), 12);
    const eqNome = perfil === 'equipe' ? equipe_nome : null;
    const empNome = (perfil === 'equipe' || PERFIS_COM_EMPRESA.includes(perfil)) ? String(empresa).trim() : null;
    const { rows } = await pool.query(
      `INSERT INTO usuarios (id, nome, email, senha_hash, perfil, equipe_nome, empresa)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, nome, email, perfil, equipe_nome, empresa, ativo, criado_em`,
      [uuidv4(), nome.trim(), String(email).toLowerCase().trim(), hash, perfil, eqNome, empNome]
    );
    auditar(req, {
      categoria: 'usuario', acao: 'usuario_criado',
      entidade: 'usuario', entidadeId: rows[0].id, entidadeRef: rows[0].email,
      descricao: `Cadastrou o usuário ${rows[0].nome} (${perfil}${empNome ? ' · ' + empNome : ''})`,
      detalhe: { perfil, equipe_nome: eqNome, empresa: empNome },
    });
    res.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ erro: 'Email já cadastrado' });
    res.status(500).json({ erro: e.message });
  }
});

// Editar usuário (admin edita qualquer um; outros editam só a si mesmos)
app.put('/api/auth/usuarios/:id', qualquerUsuario, async (req, res) => {
  const { id } = req.params;
  const u = req.usuario;
  if (u.perfil !== 'admin' && u.id !== id)
    return res.status(403).json({ erro: 'Sem permissão' });
  const { nome, email, senha, senhaAtual, perfil, equipe_nome, empresa, ativo } = req.body || {};
  const propria = u.id === id;
  // O admin não pode se trancar para fora: a tela já esconde essas ações para a
  // própria conta, e o servidor garante.
  if (propria && u.perfil === 'admin') {
    if (ativo !== undefined && !ativo)
      return res.status(400).json({ erro: 'Você não pode desativar a própria conta.' });
    if (perfil !== undefined && perfil !== 'admin')
      return res.status(400).json({ erro: 'Você não pode remover o seu próprio perfil de administrador.' });
  }
  if (senha) {
    const senhaFraca = motivoSenhaFraca(senha);
    if (senhaFraca) return res.status(400).json({ erro: senhaFraca });
  }
  try {
    const { rows: antes } = await pool.query(
      'SELECT id, nome, email, perfil, equipe_nome, empresa, ativo, senha_hash FROM usuarios WHERE id = $1', [id]
    );
    if (!antes.length) return res.status(404).json({ erro: 'Usuário não encontrado' });
    const { senha_hash: hashAtual, ...anterior } = antes[0];
    // Trocar a própria senha exige a senha atual — um token roubado (aparelho
    // esquecido logado) não basta para tomar a conta. Senha atual errada conta
    // como tentativa de força bruta, igual ao login.
    if (senha && propria) {
      if (!senhaAtual)
        return res.status(400).json({ erro: 'Informe a senha atual para trocar a sua senha.' });
      const espera = esperaLogin(req, anterior.email);
      if (espera) return recusarPorExcesso(req, res, anterior.email, espera);
      registrarFalhaLogin(req, anterior.email);
      if (!(await bcrypt.compare(String(senhaAtual), hashAtual))) {
        auditar(req, {
          categoria: 'acesso', acao: 'senha_atual_incorreta',
          entidade: 'usuario', entidadeId: id, entidadeRef: anterior.email,
          descricao: 'Tentou trocar a própria senha informando a senha atual errada',
        });
        return res.status(400).json({ erro: 'Senha atual incorreta.' });
      }
      desfazerFalhaLogin(req, anterior.email);
    }
    const campos = [], vals = [];
    if (nome)  { vals.push(nome.trim()); campos.push(`nome = $${vals.length}`); }
    // O e-mail é a credencial de entrada — só o admin pode trocá-lo.
    if (email && u.perfil === 'admin') {
      const emailNorm = String(email).toLowerCase().trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailNorm))
        return res.status(400).json({ erro: 'E-mail inválido' });
      vals.push(emailNorm); campos.push(`email = $${vals.length}`);
    }
    // Senha nova ou conta desativada derrubam as sessões abertas: senão um token
    // antigo voltaria a valer ao reativar a conta.
    let derrubarSessoes = false;
    if (senha) {
      vals.push(await bcrypt.hash(String(senha), 12)); campos.push(`senha_hash = $${vals.length}`);
      derrubarSessoes = true;
    }
    if (u.perfil === 'admin') {
      if (perfil !== undefined) {
        if (!PERFIS_VALIDOS.includes(perfil))
          return res.status(400).json({ erro: 'Perfil inválido' });
        vals.push(perfil); campos.push(`perfil = $${vals.length}`);
      }
      const perfilFinal = perfil !== undefined ? perfil : undefined;
      if (equipe_nome !== undefined || perfilFinal === 'equipe') {
        const eqNome = perfilFinal === 'equipe' ? (equipe_nome || null) : null;
        vals.push(eqNome); campos.push(`equipe_nome = $${vals.length}`);
      }
      if (empresa !== undefined || perfilFinal === 'equipe' || PERFIS_COM_EMPRESA.includes(perfilFinal)) {
        const empNome = (perfilFinal === 'equipe' || PERFIS_COM_EMPRESA.includes(perfilFinal))
          ? (empresa ? String(empresa).trim() : null) : null;
        vals.push(empNome); campos.push(`empresa = $${vals.length}`);
      }
      if (ativo !== undefined) {
        vals.push(!!ativo); campos.push(`ativo = $${vals.length}`);
        if (!ativo) derrubarSessoes = true;
      }
    }
    if (derrubarSessoes) campos.push('sessao_versao = sessao_versao + 1');
    if (!campos.length) return res.status(400).json({ erro: 'Nada para atualizar' });
    vals.push(id);
    const { rows } = await pool.query(
      `UPDATE usuarios SET ${campos.join(', ')} WHERE id = $${vals.length}
       RETURNING id, nome, email, perfil, equipe_nome, empresa, ativo, sessao_versao`,
      vals
    ).catch(e => {
      if (e.code === '23505') { e.statusHttp = 409; e.message = 'E-mail já cadastrado para outro usuário'; }
      throw e;
    });
    if (!rows.length) return res.status(404).json({ erro: 'Usuário não encontrado' });
    const { sessao_versao: sessaoVersao, ...depois } = rows[0];
    // Descreve o que mudou de fato — a auditoria precisa dizer o "antes → depois".
    const mudancas = {};
    for (const campo of ['nome', 'email', 'perfil', 'equipe_nome', 'empresa', 'ativo']) {
      if (depois[campo] !== anterior[campo])
        mudancas[campo] = { de: anterior[campo], para: depois[campo] };
    }
    if (senha) mudancas.senha = { de: '••••', para: '••••' };
    let acao = 'usuario_editado';
    let descricao = `Alterou o usuário ${depois.nome}`;
    if (mudancas.ativo) {
      acao = depois.ativo ? 'usuario_reativado' : 'usuario_desativado';
      descricao = `${depois.ativo ? 'Reativou' : 'Desativou'} o acesso de ${depois.nome}`;
    } else if (senha && Object.keys(mudancas).length === 1) {
      acao = 'usuario_senha_alterada';
      descricao = `Redefiniu a senha de ${depois.nome}`;
    }
    auditar(req, {
      categoria: 'usuario', acao,
      entidade: 'usuario', entidadeId: depois.id, entidadeRef: depois.email,
      descricao, detalhe: mudancas,
    });
    // Quem trocou a própria senha continua logado neste aparelho com um token novo.
    if (senha && propria) return res.json({ ...depois, token: emitirToken({ ...depois, sessao_versao: sessaoVersao }) });
    res.json(depois);
  } catch (e) { res.status(e.statusHttp || 500).json({ erro: e.message }); }
});

// Encerrar sessões (admin): invalida todos os tokens da pessoa — aparelho
// perdido, celular da equipe trocado de mãos. Ela precisa entrar de novo.
// Encerrando as próprias, o admin recebe um token novo e segue logado aqui.
app.post('/api/auth/usuarios/:id/encerrar-sessoes', somenteAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `UPDATE usuarios SET sessao_versao = sessao_versao + 1 WHERE id = $1
       RETURNING id, nome, email, perfil, equipe_nome, empresa, sessao_versao`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ erro: 'Usuário não encontrado' });
    const alvo = rows[0];
    const propria = alvo.id === req.usuario.id;
    auditar(req, {
      categoria: 'usuario', acao: 'sessoes_encerradas',
      entidade: 'usuario', entidadeId: alvo.id, entidadeRef: alvo.email,
      descricao: propria
        ? 'Encerrou as próprias sessões nos outros aparelhos'
        : `Encerrou todas as sessões de ${alvo.nome}`,
    });
    res.json(propria ? { ok: true, token: emitirToken(alvo) } : { ok: true });
  } catch (e) { res.status(500).json({ erro: e.message }); }
});

// Excluir usuário definitivamente (admin).
// Exclusão de verdade: a desativação continua disponível pelo PUT { ativo:false }.
// O histórico das O.S. abertas pela pessoa é preservado (não há chave estrangeira),
// e a exclusão fica registrada na auditoria.
app.delete('/api/auth/usuarios/:id', somenteAdmin, async (req, res) => {
  const { id } = req.params;
  if (id === req.usuario.id)
    return res.status(400).json({ erro: 'Você não pode excluir a própria conta' });
  try {
    const { rows } = await pool.query(
      'SELECT id, nome, email, perfil, equipe_nome, empresa, ativo FROM usuarios WHERE id = $1', [id]
    );
    if (!rows.length) return res.status(404).json({ erro: 'Usuário não encontrado' });
    const alvo = rows[0];

    // O sistema nunca fica sem administrador: quem exclui é um admin ativo e
    // não pode excluir a própria conta (verificado acima), então sempre sobra
    // pelo menos um.
    await pool.query('DELETE FROM usuarios WHERE id = $1', [id]);
    auditar(req, {
      categoria: 'usuario', acao: 'usuario_excluido',
      entidade: 'usuario', entidadeId: alvo.id, entidadeRef: alvo.email,
      descricao: `Excluiu definitivamente o usuário ${alvo.nome} (${alvo.perfil}${alvo.empresa ? ' · ' + alvo.empresa : ''})`,
      detalhe: alvo,
    });
    res.json({ ok: true, excluido: alvo });
  } catch (e) {
    console.error('DELETE /api/auth/usuarios/:id:', e.message);
    res.status(500).json({ erro: e.message });
  }
});

app.get('/api/ping', async (req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true, mensagem: 'Conectado!' }); }
  catch (e) { res.status(500).json({ ok: false, erro: e.message }); }
});

// Inspeção do esquema real do banco (depuração de produção)
app.get('/api/diagnostico', somenteAdmin, async (req, res) => {
  try {
    const colunas = await pool.query(`
      SELECT attname AS coluna, format_type(atttypid, atttypmod) AS tipo
      FROM pg_attribute
      WHERE attrelid = 'ordens_servico'::regclass AND attnum > 0 AND NOT attisdropped
      ORDER BY attnum
    `);
    const total = await pool.query('SELECT COUNT(*)::int AS n FROM ordens_servico');
    auditar(req, {
      categoria: 'sistema', acao: 'diagnostico_consultado',
      descricao: 'Consultou o diagnóstico do banco de dados',
    });
    res.json({ ok: true, totalOrdens: total.rows[0].n, colunas: colunas.rows });
  } catch (e) { res.status(500).json({ ok: false, erro: e.message }); }
});

app.get('/api/proximo-numero', qualquerUsuario, async (req, res) => {
  try {
    const ano = new Date().getFullYear();
    res.json({ numero: fmtNumero(ano, await gerarNumeroOS(pool, ano)) });
  } catch (e) { res.status(500).json({ erro: e.message }); }
});

app.get('/api/ordens', qualquerUsuario, async (req, res) => {
  try {
    let filtro = '';
    const params = [];
    // Visibilidade por perfil. Admin, SEINFRA e assistente NÃO recebem filtro:
    // enxergam todas as O.S., de todas as empresas e em todos os status —
    // é essa visão completa que permite à SEINFRA acompanhar a movimentação
    // do sistema inteiro, inclusive as O.S. já fechadas pelo gestor.
    if (req.usuario.perfil === 'equipe') {
      params.push(req.usuario.equipe_nome || '');
      params.push(req.usuario.empresa || '');
      // A equipe de campo só enxerga o que precisa executar: OS direcionada a
      // ela e OS em execução. Etapas de validação e OS fechadas não interessam
      // ao campo e são omitidas da listagem.
      filtro = `WHERE equipe_designada = $${params.length - 1} AND empresa_designada = $${params.length}
                  AND status IN ('direcionada', 'em_execucao')`;
    } else if (req.usuario.perfil === 'goldman' || req.usuario.perfil === 'gestor') {
      params.push(req.usuario.empresa || '');
      filtro = `WHERE empresa_designada = $${params.length}`;
    }

    const { rows } = await pool.query(`
      SELECT id, numero, tipo, descricao, endereco, bairro, referencia,
             solicitante, responsavel, equipe, prioridade, prazo, status,
             ocorrencias, primeira_ocorrencia, tag,
             empresa_designada, equipe_designada, gps_inicio, gps_fim,
             data_inicio_servico, data_fim_servico,
             validado_por, validado_em, motivo_rejeicao, data_solicitacao,
             pausada, motivo_pausa, pausada_em,
             (foto_abertura  IS NOT NULL AND foto_abertura::text  NOT IN ('', '[]')) AS tem_abertura,
             (foto_conclusao IS NOT NULL AND foto_conclusao::text NOT IN ('', '[]')) AS tem_conclusao,
             historico, criado_em, atualizado_em, concluido_em
      FROM ordens_servico ${filtro} ORDER BY criado_em DESC
    `, params);
    res.json(rows.map(r => ({
      ...mapRow(r, false),
      temFotoAbertura: !!r.tem_abertura,
      temFotoConclusao: !!r.tem_conclusao,
    })));
  } catch (e) { console.error('GET /api/ordens:', e.message); res.status(500).json({ erro: e.message }); }
});

app.get('/api/ordens/:id', qualquerUsuario, async (req, res) => {
  try {
    const os = await buscarOS(req.params.id);
    if (!os) return res.status(404).json({ erro: 'Nao encontrada' });
    // Isolamento por empresa/equipe: uma empresa (ou sua equipe) só acessa as
    // próprias OS. SEINFRA/admin veem todas.
    if (!podeAcessarOS(req.usuario, os))
      return res.status(403).json({ erro: 'Sem acesso a esta O.S.' });
    res.json(mapRow(os, true));
  } catch (e) { console.error('GET /api/ordens/:id:', e.message); res.status(500).json({ erro: e.message }); }
});

const COLUNAS_INSERT = `
  id, numero, tipo, descricao, endereco, bairro, referencia,
  solicitante, responsavel, equipe, prioridade, prazo, status,
  ocorrencias, primeira_ocorrencia, tag, foto_abertura, historico, criado_em, data_solicitacao,
  empresa_designada, equipe_designada, fotos_pdf, criado_por`;

function valoresInsert(o, numero, criadoEm, criadoPor) {
  const data = criadoEm || new Date().toISOString();
  const empresaDesignada = o.empresaDesignada || o.empresa_designada || null;
  const equipeDesignada = o.equipeDesignada || o.equipe_designada || null;
  // Se a OS já nasce direcionada (SEINFRA escolheu empresa/equipe no cadastro),
  // o status precisa acompanhar — senão a empresa nunca vê a ação de encaminhar.
  let statusInicial = 'aberta';
  if (empresaDesignada && equipeDesignada) statusInicial = 'direcionada';
  else if (empresaDesignada) statusInicial = 'encaminhada';
  const historico = JSON.stringify([{
    status: statusInicial, data, obs: o.obsAbertura || 'Ordem de servico aberta',
  }]);
  return [
    uuidv4(), numero, o.tipo || '', o.descricao || '',
    o.endereco || '', o.bairro || '', o.referencia || '',
    o.solicitante || '', o.responsavel || '', o.equipe || '',
    o.prioridade || 'media', o.prazo || null, statusInicial,
    Math.max(1, parseInt(o.ocorrencias, 10) || 1),
    validarData(o.primeiraOcorrencia) ? o.primeiraOcorrencia : null,
    (o.tag || '').toString().trim().slice(0, 40),
    serializarFotos(o.fotoAbertura), historico, data,
    o.dataSolicitacao || o.data_solicitacao || null,
    empresaDesignada,
    equipeDesignada,
    serializarFotos(o.fotosPdf || o.fotos_pdf),
    criadoPor || null,
  ];
}

// Criar OS (admin, seinfra e assistente)
app.post('/api/ordens', criadorOS, async (req, res) => {
  const client = await pool.connect();
  try {
    const o = req.body || {};
    if (!fotosValidas(o.fotoAbertura) || !fotosValidas(o.fotosPdf || o.fotos_pdf))
      return res.status(400).json({ erro: ERRO_FOTO_INVALIDA });
    await client.query('BEGIN');
    await client.query('LOCK TABLE ordens_servico IN SHARE ROW EXCLUSIVE MODE');
    const ano = new Date().getFullYear();
    const numero = fmtNumero(ano, await gerarNumeroOS(client, ano));
    const vals = valoresInsert(o, numero, null, req.usuario.id);
    const { rows } = await client.query(
      `INSERT INTO ordens_servico (${COLUNAS_INSERT})
       VALUES (${vals.map((_, i) => '$' + (i + 1)).join(',')})
       RETURNING *`,
      vals
    );
    await client.query('COMMIT');
    auditar(req, {
      categoria: 'ordem', acao: 'os_criada',
      entidade: 'ordem_servico', entidadeId: rows[0].id, entidadeRef: numero,
      descricao: `Abriu a O.S. ${numero}${o.endereco ? ' — ' + o.endereco : ''}`,
      detalhe: {
        tipo: rows[0].tipo, bairro: rows[0].bairro, prioridade: rows[0].prioridade,
        empresa: rows[0].empresa_designada, equipe: rows[0].equipe_designada,
        status: rows[0].status,
      },
    });
    res.json(mapRow(rows[0], true));
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('POST /api/ordens:', e.message);
    res.status(500).json({ erro: e.message });
  } finally {
    client.release();
  }
});

// Importação em lote (CSV processado no frontend)
app.post('/api/ordens/importar', criadorOS, async (req, res) => {
  const lista = req.body && req.body.ordens;
  if (!Array.isArray(lista) || !lista.length) {
    return res.status(400).json({ erro: 'Envie { ordens: [...] } com pelo menos 1 item' });
  }
  if (lista.length > 2000) {
    return res.status(400).json({ erro: 'Máximo de 2000 ordens por importação' });
  }
  if (lista.some(o => !o || typeof o !== 'object'))
    return res.status(400).json({ erro: 'Cada item de ordens precisa ser um objeto' });
  if (lista.some(o => !fotosValidas(o.fotoAbertura) || !fotosValidas(o.fotosPdf || o.fotos_pdf)))
    return res.status(400).json({ erro: ERRO_FOTO_INVALIDA });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE ordens_servico IN SHARE ROW EXCLUSIVE MODE');
    const ano = new Date().getFullYear();
    let seq = await gerarNumeroOS(client, ano);

    const validas = lista.filter(o => o.endereco || o.descricao); // descarta linha vazia
    const numeros = [];
    // inserção em lotes: 868 linhas viram ~9 round-trips ao banco em vez de 868
    const LOTE = 100;
    for (let i = 0; i < validas.length; i += LOTE) {
      const chunk = validas.slice(i, i + LOTE);
      const params = [];
      const tuplas = chunk.map(o => {
        const numero = fmtNumero(ano, seq++);
        numeros.push(numero);
        const item = {
          ...o,
          solicitante: (o.solicitante && String(o.solicitante).trim()) || 'Importação CSV',
          obsAbertura: 'Importada via CSV' + (o.tag ? ` — ${String(o.tag).trim()}` : ''),
        };
        const vals = valoresInsert(item, numero, validarData(o.criadoEm), req.usuario.id);
        const base = params.length;
        params.push(...vals);
        return '(' + vals.map((_, k) => '$' + (base + k + 1)).join(',') + ')';
      });
      await client.query(
        `INSERT INTO ordens_servico (${COLUNAS_INSERT}) VALUES ${tuplas.join(',')}`,
        params
      );
    }

    await client.query('COMMIT');
    auditar(req, {
      categoria: 'ordem', acao: 'os_importadas',
      entidade: 'ordem_servico', entidadeRef: `${numeros.length} O.S.`,
      descricao: `Importou ${numeros.length} O.S. via CSV (${lista.length - numeros.length} linhas ignoradas)`,
      detalhe: { importadas: numeros.length, ignoradas: lista.length - numeros.length, primeira: numeros[0] || null, ultima: numeros[numeros.length - 1] || null },
    });
    res.json({ ok: true, importadas: numeros.length, ignoradas: lista.length - numeros.length, numeros });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('POST /api/ordens/importar:', e.message);
    res.status(500).json({ erro: e.message });
  } finally {
    client.release();
  }
});

function validarData(v) {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

app.put('/api/ordens/:id', qualquerUsuario, async (req, res) => {
  try {
    const { id } = req.params;
    const o = req.body || {};
    const cur = await buscarOS(id);
    if (!cur) return res.status(404).json({ erro: 'Nao encontrada' });
    // Isolamento por empresa/equipe, assistente só nas próprias O.S., e nada
    // de pular etapas do fluxo: status/empresa/equipe têm endpoints próprios.
    if (!podeAcessarOS(req.usuario, cur))
      return res.status(403).json({ erro: 'Sem acesso a esta O.S.' });
    // A tela manda a versão que carregou: se a O.S. mudou depois disso, gravar
    // por cima descartaria a observação ou voltaria o status ao valor antigo.
    // (antes das regras de edição: o status velho da tela não é um pedido de mudança)
    if (o.versao != null && String(o.versao) !== cur.versao)
      return res.status(409).json({ erro: ERRO_CONFLITO });
    const bloqueio = motivoBloqueioEdicao(req.usuario, cur, o, STATUS_VALIDOS);
    if (bloqueio) return res.status(403).json({ erro: bloqueio });
    if (o.prazo && !validarData(o.prazo))
      return res.status(400).json({ erro: 'Prazo inválido' });
    if (!fotosNovasValidas(o.fotoAbertura, parseFotos(cur.foto_abertura)) ||
        !fotosNovasValidas(o.fotoConclusao, parseFotos(cur.foto_conclusao)))
      return res.status(400).json({ erro: ERRO_FOTO_INVALIDA });
    const manter = (novo, antigo) => (novo !== undefined ? novo : antigo);
    const statusFinal = manter(o.status, cur.status);
    const historico = acrescentarHistorico(parseHistorico(cur.historico), o.historico, {
      status: statusFinal, usuarioId: req.usuario.id,
    });
    const fotoAbertura  = o.fotoAbertura  !== undefined ? serializarFotos(o.fotoAbertura)  : cur.foto_abertura;
    const fotoConclusao = o.fotoConclusao !== undefined ? serializarFotos(o.fotoConclusao) : cur.foto_conclusao;
    const { rows } = await pool.query(
      `UPDATE ordens_servico SET
         status = $1, responsavel = $2, equipe = $3, historico = $4,
         foto_abertura = $5, foto_conclusao = $6, bairro = $7, referencia = $8,
         tipo = $9, descricao = $10, endereco = $11, solicitante = $12,
         prioridade = $13, prazo = $14,
         atualizado_em = NOW(), concluido_em = $15,
         empresa_designada = $17, equipe_designada = $18
       WHERE id = $16 AND xmin = $19::xid RETURNING *`,
      [statusFinal, manter(o.responsavel, cur.responsavel),
       manter(o.equipe, cur.equipe),
       JSON.stringify(historico),
       fotoAbertura, fotoConclusao,
       manter(o.bairro, cur.bairro), manter(o.referencia, cur.referencia),
       manter(o.tipo, cur.tipo), manter(o.descricao, cur.descricao),
       manter(o.endereco, cur.endereco),
       o.solicitante !== undefined ? (o.solicitante || cur.solicitante) : cur.solicitante,
       manter(o.prioridade, cur.prioridade),
       o.prazo !== undefined ? (o.prazo || null) : cur.prazo,
       manter(o.concluidoEm, cur.concluido_em), id,
       o.empresaDesignada !== undefined ? (o.empresaDesignada || null) : cur.empresa_designada,
       o.equipeDesignada !== undefined ? (o.equipeDesignada || null) : cur.equipe_designada,
       cur.versao]
    );
    if (!rows.length) return res.status(409).json({ erro: ERRO_CONFLITO });
    const alterado = rows[0];
    const mudou = {};
    for (const [campo, coluna] of [['status','status'], ['tipo','tipo'], ['descricao','descricao'],
                                   ['endereco','endereco'], ['bairro','bairro'], ['prioridade','prioridade'],
                                   ['responsavel','responsavel'], ['empresa','empresa_designada'],
                                   ['equipe','equipe_designada']]) {
      if (String(alterado[coluna] ?? '') !== String(cur[coluna] ?? ''))
        mudou[campo] = { de: cur[coluna], para: alterado[coluna] };
    }
    auditar(req, {
      categoria: 'ordem', acao: 'os_editada',
      entidade: 'ordem_servico', entidadeId: id, entidadeRef: alterado.numero,
      descricao: `Editou a O.S. ${alterado.numero}`,
      detalhe: mudou,
    });
    res.json(mapRow(alterado, true));
  } catch (e) { console.error('PUT /api/ordens/:id:', e.message); res.status(500).json({ erro: e.message }); }
});

app.delete('/api/ordens/:id', criadorOS, async (req, res) => {
  try {
    // Assistente só exclui as OS que ele mesmo abriu.
    if (req.usuario.perfil === 'assistente') {
      const { rows } = await pool.query('SELECT criado_por FROM ordens_servico WHERE id = $1', [req.params.id]);
      if (!rows.length) return res.status(404).json({ erro: 'Nao encontrada' });
      if (rows[0].criado_por !== req.usuario.id)
        return res.status(403).json({ erro: 'Você só pode excluir as O.S. que abriu.' });
    }
    const { rows: alvo } = await pool.query(
      'SELECT numero, endereco, bairro, status, empresa_designada FROM ordens_servico WHERE id = $1', [req.params.id]
    );
    if (!alvo.length) return res.status(404).json({ erro: 'Nao encontrada' });
    await pool.query('DELETE FROM ordens_servico WHERE id = $1', [req.params.id]);
    auditar(req, {
      categoria: 'ordem', acao: 'os_excluida',
      entidade: 'ordem_servico', entidadeId: req.params.id, entidadeRef: alvo[0].numero,
      descricao: `Excluiu a O.S. ${alvo[0].numero}${alvo[0].endereco ? ' — ' + alvo[0].endereco : ''}`,
      detalhe: alvo[0],
    });
    res.json({ ok: true });
  } catch (e) { console.error('DELETE /api/ordens/:id:', e.message); res.status(500).json({ erro: e.message }); }
});

// ─── Workflow Endpoints ───────────────────────────────────────────────────────

// Direcionar (ou trocar) a empresa da O.S. (seinfra, assistente, admin) → status = encaminhada.
// A troca é permitida enquanto o serviço não começou; depois disso a O.S. já tem
// fotos e registros de campo da equipe daquela empresa.
const STATUS_TROCA_EMPRESA = ['aberta', 'encaminhada', 'direcionada', 'reaberta'];

app.post('/api/ordens/:id/direcionar', criadorOS, async (req, res) => {
  try {
    const { id } = req.params;
    const { empresa } = req.body;
    if (!empresa || !String(empresa).trim())
      return res.status(400).json({ erro: 'Empresa inválida' });
    // Valida contra as empresas realmente cadastradas
    const { rows: empRows } = await pool.query(
      `SELECT 1 FROM usuarios WHERE empresa = $1 AND ativo = true LIMIT 1`, [empresa]
    );
    if (!empRows.length)
      return res.status(400).json({ erro: 'Empresa não cadastrada no sistema' });

    const os = await buscarOS(id);
    if (!os) return res.status(404).json({ erro: 'OS não encontrada' });
    const empresaAnterior = os.empresa_designada || null;
    const empresaNova = String(empresa).trim();

    if (!STATUS_TROCA_EMPRESA.includes(os.status))
      return res.status(400).json({
        erro: 'A empresa só pode ser trocada antes do início do serviço. Rejeite a O.S. para reabri-la.',
      });
    if (empresaAnterior === empresaNova)
      return res.status(400).json({ erro: `A O.S. já está direcionada para ${empresaNova}.` });

    const trocando = !!empresaAnterior;
    const historico = parseHistorico(os.historico);
    historico.push({
      status: 'encaminhada',
      data: new Date().toISOString(),
      obs: trocando
        ? `Empresa alterada de ${empresaAnterior} para ${empresaNova} por ${req.usuario.nome}` +
          (os.equipe_designada ? ` — a ${os.equipe_designada} foi desvinculada` : '')
        : `Direcionada para empresa ${empresaNova} por ${req.usuario.nome}`,
      usuario: req.usuario.id,
    });

    // A equipe pertence à empresa anterior: ao trocar de empresa ela é
    // desvinculada, para a nova empresa escolher uma equipe própria.
    const { rows } = await pool.query(
      `UPDATE ordens_servico SET
         empresa_designada = $1, equipe_designada = NULL, status = 'encaminhada',
         historico = $2, atualizado_em = NOW()
       WHERE id = $3 AND xmin = $4::xid RETURNING *`,
      [empresaNova, JSON.stringify(historico), id, os.versao]
    );
    if (!rows.length) return res.status(409).json({ erro: ERRO_CONFLITO });
    auditar(req, {
      categoria: 'ordem', acao: 'os_direcionada',
      entidade: 'ordem_servico', entidadeId: id, entidadeRef: os.numero,
      descricao: trocando
        ? `Trocou a empresa da O.S. ${os.numero}: ${empresaAnterior} → ${empresaNova}`
        : `Direcionou a O.S. ${os.numero} para a empresa ${empresaNova}`,
      detalhe: {
        empresa: empresaNova, empresaAnterior,
        equipeDesvinculada: trocando ? (os.equipe_designada || null) : null,
        statusAnterior: os.status,
      },
    });
    res.json(mapRow(rows[0], true));
  } catch (e) { console.error('POST direcionar:', e.message); res.status(500).json({ erro: e.message }); }
});

// Encaminhar OS para uma equipe (goldman, admin) → status = direcionada
app.post('/api/ordens/:id/encaminhar', adminOuGoldman, async (req, res) => {
  try {
    const { id } = req.params;
    const { equipe } = req.body;
    if (!equipe || !EQUIPES_VALIDAS.includes(equipe))
      return res.status(400).json({ erro: 'Equipe inválida. Valores aceitos: Equipe 1 a Equipe 6' });

    const os = await buscarOS(id);
    if (!os) return res.status(404).json({ erro: 'OS não encontrada' });
    // Só é possível definir/trocar a equipe antes do serviço começar, ou quando a
    // OS foi reaberta (rejeitada) e volta para a empresa escolher outra equipe.
    if (!['encaminhada', 'direcionada', 'reaberta'].includes(os.status))
      return res.status(400).json({ erro: 'Só é possível definir ou trocar a equipe antes do início do serviço' });
    // Goldman só encaminha OS da própria empresa e para equipes cadastradas nela
    const empresaOS = os.empresa_designada;
    if (!podeAcessarOS(req.usuario, os))
      return res.status(403).json({ erro: 'Esta OS pertence a outra empresa' });
    const { rows: eqRows } = await pool.query(
      `SELECT 1 FROM usuarios WHERE perfil = 'equipe' AND equipe_nome = $1 AND empresa = $2 AND ativo = true LIMIT 1`,
      [equipe, empresaOS]
    );
    if (!eqRows.length)
      return res.status(400).json({ erro: `${equipe} não está cadastrada para a empresa ${empresaOS || '(indefinida)'}` });

    const trocando = os.status === 'direcionada' && os.equipe_designada && os.equipe_designada !== equipe;
    const historico = parseHistorico(os.historico);
    historico.push({
      status: 'direcionada',
      data: new Date().toISOString(),
      obs: trocando
        ? `Equipe alterada de ${os.equipe_designada} para ${equipe} por ${req.usuario.nome}`
        : `Direcionada para ${equipe} por ${req.usuario.nome}`,
      usuario: req.usuario.id,
    });

    const { rows } = await pool.query(
      `UPDATE ordens_servico SET
         equipe_designada = $1, status = 'direcionada',
         historico = $2, atualizado_em = NOW()
       WHERE id = $3 AND xmin = $4::xid RETURNING *`,
      [equipe, JSON.stringify(historico), id, os.versao]
    );
    if (!rows.length) return res.status(409).json({ erro: ERRO_CONFLITO });
    auditar(req, {
      categoria: 'ordem', acao: 'os_encaminhada',
      entidade: 'ordem_servico', entidadeId: id, entidadeRef: os.numero,
      descricao: trocando
        ? `Trocou a equipe da O.S. ${os.numero}: ${os.equipe_designada} → ${equipe}`
        : `Encaminhou a O.S. ${os.numero} para a ${equipe}`,
      detalhe: { equipe, equipeAnterior: os.equipe_designada || null, empresa: empresaOS },
    });
    res.json(mapRow(rows[0], true));
  } catch (e) { console.error('POST encaminhar:', e.message); res.status(500).json({ erro: e.message }); }
});

// Registrar início de serviço (equipe, admin)
app.post('/api/ordens/:id/registrar-inicio', adminOuEquipe, async (req, res) => {
  try {
    const { id } = req.params;
    const { foto, gps, dataHora, carimbada } = req.body;
    if (!gps || !String(gps).trim())
      return res.status(400).json({ erro: 'Foto de início precisa de GPS. Ative a localização do dispositivo e permita o acesso.' });
    if (!gpsValido(gps)) return res.status(400).json({ erro: ERRO_GPS_INVALIDO });
    if (foto && !fotoValida(foto)) return res.status(400).json({ erro: ERRO_FOTO_INVALIDA });

    const os = await buscarOS(id);
    if (!os) return res.status(404).json({ erro: 'OS não encontrada' });

    // Só é possível iniciar uma OS já direcionada a uma equipe
    if (os.status !== 'direcionada')
      return res.status(400).json({ erro: 'OS precisa estar direcionada a uma equipe para iniciar' });

    // Valida que a OS está designada para a equipe E empresa do usuário
    // (o nome da equipe se repete entre empresas — checar só ele permitiria
    //  que a "Equipe 1" de outra empresa manipulasse esta OS)
    if (!podeAcessarOS(req.usuario, os))
      return res.status(403).json({ erro: 'Esta OS não está designada para sua equipe' });

    const historico = parseHistorico(os.historico);
    historico.push({
      status: 'em_execucao',
      data: new Date().toISOString(),
      obs: `Início de serviço registrado por ${req.usuario.nome}`,
      usuario: req.usuario.id,
    });

    // Arquiva a foto de início — um novo início (após reabertura) começa um novo ciclo.
    const fotosCampo = parseFotosCampo(os.fotos_campo);
    const ciclo = fotosCampo.filter(f => f.tipo === 'inicio').length + 1;
    if (foto) fotosCampo.push({
      tipo: 'inicio', ciclo, foto, gps: gps || null,
      dataHora: normalizarDataHora(dataHora), criadoEm: new Date().toISOString(),
      // marca as fotos que já saíram do aparelho com o carimbo georreferenciado
      carimbada: !!carimbada,
    });

    const { rows } = await pool.query(
      `UPDATE ordens_servico SET
         foto_inicio = $1, gps_inicio = $2, data_inicio_servico = $3,
         status = 'em_execucao', historico = $4, fotos_campo = $6,
         pausada = FALSE, motivo_pausa = NULL, pausada_em = NULL, atualizado_em = NOW()
       WHERE id = $5 AND xmin = $7::xid RETURNING *`,
      [foto || null, gps || null, normalizarDataHora(dataHora), JSON.stringify(historico), id,
       JSON.stringify(fotosCampo), os.versao]
    );
    if (!rows.length) return res.status(409).json({ erro: ERRO_CONFLITO });
    auditar(req, {
      categoria: 'ordem', acao: 'os_inicio_servico',
      entidade: 'ordem_servico', entidadeId: id, entidadeRef: os.numero,
      descricao: `Registrou o início do serviço da O.S. ${os.numero}`,
      detalhe: { gps: gps || null, ciclo, empresa: os.empresa_designada, equipe: os.equipe_designada },
    });
    res.json(mapRow(rows[0], true));
  } catch (e) { console.error('POST registrar-inicio:', e.message); res.status(500).json({ erro: e.message }); }
});

// Registrar fim de serviço (equipe, admin)
app.post('/api/ordens/:id/registrar-fim', adminOuEquipe, async (req, res) => {
  try {
    const { id } = req.params;
    const { foto, gps, dataHora, carimbada } = req.body;
    if (!gps || !String(gps).trim())
      return res.status(400).json({ erro: 'Foto de conclusão precisa de GPS. Ative a localização do dispositivo e permita o acesso.' });
    if (!gpsValido(gps)) return res.status(400).json({ erro: ERRO_GPS_INVALIDO });
    if (foto && !fotoValida(foto)) return res.status(400).json({ erro: ERRO_FOTO_INVALIDA });

    const os = await buscarOS(id);
    if (!os) return res.status(404).json({ erro: 'OS não encontrada' });

    // Valida status e equipe (+ empresa: nome de equipe se repete entre empresas)
    if (os.status !== 'em_execucao')
      return res.status(400).json({ erro: 'OS precisa estar em execução para registrar fim' });
    if (os.pausada)
      return res.status(400).json({ erro: 'O serviço está pausado. Retome o serviço antes de registrar a conclusão.' });
    if (!podeAcessarOS(req.usuario, os))
      return res.status(403).json({ erro: 'Esta OS não está designada para sua equipe' });

    const historico = parseHistorico(os.historico);
    historico.push({
      status: 'aguardando_gestor',
      data: new Date().toISOString(),
      obs: `Fim de serviço registrado por ${req.usuario.nome} — aguardando validação do gestor da empresa`,
      usuario: req.usuario.id,
    });

    // Arquiva a foto de fim no ciclo de execução atual.
    const fotosCampo = parseFotosCampo(os.fotos_campo);
    const ciclo = Math.max(1, fotosCampo.filter(f => f.tipo === 'inicio').length);
    if (foto) fotosCampo.push({
      tipo: 'fim', ciclo, foto, gps: gps || null,
      dataHora: normalizarDataHora(dataHora), criadoEm: new Date().toISOString(),
      carimbada: !!carimbada,
    });

    const { rows } = await pool.query(
      `UPDATE ordens_servico SET
         foto_fim = $1, gps_fim = $2, data_fim_servico = $3,
         status = 'aguardando_gestor', historico = $4, fotos_campo = $6, atualizado_em = NOW()
       WHERE id = $5 AND xmin = $7::xid RETURNING *`,
      [foto || null, gps || null, normalizarDataHora(dataHora), JSON.stringify(historico), id,
       JSON.stringify(fotosCampo), os.versao]
    );
    if (!rows.length) return res.status(409).json({ erro: ERRO_CONFLITO });
    auditar(req, {
      categoria: 'ordem', acao: 'os_fim_servico',
      entidade: 'ordem_servico', entidadeId: id, entidadeRef: os.numero,
      descricao: `Registrou a conclusão do serviço da O.S. ${os.numero} — segue para validação do gestor`,
      detalhe: { gps: gps || null, ciclo, empresa: os.empresa_designada, equipe: os.equipe_designada },
    });
    res.json(mapRow(rows[0], true));
  } catch (e) { console.error('POST registrar-fim:', e.message); res.status(500).json({ erro: e.message }); }
});

// Pausar / retomar o serviço em campo (equipe dona, admin). A O.S. continua
// "em_execucao"; muda só a marca `pausada`. Cada pausa e cada retomada exigem
// foto + GPS, arquivadas em fotos_campo no ciclo de execução atual — assim o
// gestor vê onde e quando a equipe parou e voltou, e o tempo parado sai do
// tempo de execução.
async function registrarPausaOuRetomada(req, res, pausar) {
  const rotulo = pausar ? 'pausa' : 'retomada';
  try {
    const { id } = req.params;
    const { foto, gps, dataHora, carimbada } = req.body;
    const motivo = String(req.body.motivo || '').trim().slice(0, 500);
    if (!foto) return res.status(400).json({ erro: `Tire a foto da ${rotulo} do serviço` });
    if (foto && !fotoValida(foto)) return res.status(400).json({ erro: ERRO_FOTO_INVALIDA });
    if (!gps || !String(gps).trim())
      return res.status(400).json({ erro: `Foto de ${rotulo} precisa de GPS. Ative a localização do dispositivo e permita o acesso.` });
    if (!gpsValido(gps)) return res.status(400).json({ erro: ERRO_GPS_INVALIDO });
    if (pausar && !motivo)
      return res.status(400).json({ erro: 'Informe o motivo da pausa' });

    const os = await buscarOS(id);
    if (!os) return res.status(404).json({ erro: 'OS não encontrada' });

    if (!podeAcessarOS(req.usuario, os))
      return res.status(403).json({ erro: 'Esta OS não está designada para sua equipe' });
    if (os.status !== 'em_execucao')
      return res.status(400).json({ erro: `OS precisa estar em execução para registrar ${rotulo}` });
    if (pausar && os.pausada)
      return res.status(400).json({ erro: 'O serviço já está pausado' });
    if (!pausar && !os.pausada)
      return res.status(400).json({ erro: 'O serviço não está pausado' });

    const historico = parseHistorico(os.historico);
    historico.push({
      status: 'em_execucao',
      data: new Date().toISOString(),
      obs: pausar
        ? `Serviço pausado por ${req.usuario.nome} — motivo: ${motivo}`
        : `Serviço retomado por ${req.usuario.nome}`,
      usuario: req.usuario.id,
    });

    const fotosCampo = parseFotosCampo(os.fotos_campo);
    const ciclo = Math.max(1, fotosCampo.filter(f => f.tipo === 'inicio').length);
    // sem data/hora, usa o momento do registro: a pausa precisa de horário
    // para ser descontada do tempo de execução
    const dh = normalizarDataHora(dataHora) || new Date().toISOString();
    fotosCampo.push({
      tipo: rotulo, ciclo, foto, gps: gps || null,
      dataHora: dh, criadoEm: new Date().toISOString(),
      carimbada: !!carimbada,
      ...(pausar ? { motivo } : {}),
    });

    const { rows } = await pool.query(
      `UPDATE ordens_servico SET
         pausada = $1, motivo_pausa = $2, pausada_em = $3,
         historico = $4, fotos_campo = $6, atualizado_em = NOW()
       WHERE id = $5 AND xmin = $7::xid RETURNING *`,
      [pausar, pausar ? motivo : null, pausar ? dh : null,
       JSON.stringify(historico), id, JSON.stringify(fotosCampo), os.versao]
    );
    if (!rows.length) return res.status(409).json({ erro: ERRO_CONFLITO });
    auditar(req, {
      categoria: 'ordem', acao: pausar ? 'os_servico_pausado' : 'os_servico_retomado',
      entidade: 'ordem_servico', entidadeId: id, entidadeRef: os.numero,
      descricao: pausar
        ? `Pausou o serviço da O.S. ${os.numero} — ${motivo}`
        : `Retomou o serviço da O.S. ${os.numero}`,
      detalhe: { gps: gps || null, ciclo, ...(pausar ? { motivo } : {}),
                 empresa: os.empresa_designada, equipe: os.equipe_designada },
    });
    res.json(mapRow(rows[0], true));
  } catch (e) { console.error(`POST ${rotulo}:`, e.message); res.status(500).json({ erro: e.message }); }
}

app.post('/api/ordens/:id/pausar', adminOuEquipe, (req, res) => registrarPausaOuRetomada(req, res, true));
app.post('/api/ordens/:id/retomar', adminOuEquipe, (req, res) => registrarPausaOuRetomada(req, res, false));

// Refazer/trocar a foto de serviço (início ou fim) sem alterar o status —
// para o caso de a primeira foto não ter ficado boa. (equipe dona, admin)
app.post('/api/ordens/:id/atualizar-foto', adminOuEquipe, async (req, res) => {
  try {
    const { id } = req.params;
    const { tipo, foto, gps, dataHora, carimbada } = req.body;
    if (tipo !== 'inicio' && tipo !== 'fim')
      return res.status(400).json({ erro: 'Tipo inválido (use inicio ou fim)' });
    if (!foto) return res.status(400).json({ erro: 'Foto não informada' });
    if (foto && !fotoValida(foto)) return res.status(400).json({ erro: ERRO_FOTO_INVALIDA });
    if (!gps || !String(gps).trim())
      return res.status(400).json({ erro: 'A foto precisa de GPS. Ative a localização do dispositivo e permita o acesso.' });
    if (!gpsValido(gps)) return res.status(400).json({ erro: ERRO_GPS_INVALIDO });

    const os = await buscarOS(id);
    if (!os) return res.status(404).json({ erro: 'OS não encontrada' });

    // Isolamento: equipe só mexe na própria OS (equipe + empresa)
    if (!podeAcessarOS(req.usuario, os))
      return res.status(403).json({ erro: 'Esta OS não está designada para sua equipe' });

    // Só permite trocar enquanto a OS não foi fechada/cancelada
    const inicioEditavel = ['em_execucao', 'aguardando_gestor', 'aguardando_validacao'].includes(os.status);
    const fimEditavel = ['aguardando_gestor', 'aguardando_validacao'].includes(os.status);
    if (tipo === 'inicio' && !inicioEditavel)
      return res.status(400).json({ erro: 'A foto de início só pode ser trocada durante a execução do serviço' });
    if (tipo === 'fim' && !fimEditavel)
      return res.status(400).json({ erro: 'A foto de conclusão só pode ser trocada enquanto aguarda validação' });

    const historico = parseHistorico(os.historico);
    historico.push({
      status: os.status,
      data: new Date().toISOString(),
      obs: `Foto de ${tipo === 'inicio' ? 'início' : 'conclusão'} refeita por ${req.usuario.nome}`,
      usuario: req.usuario.id,
    });

    // Refazer NÃO apaga a foto anterior: marca a antiga como substituída e
    // arquiva a nova. Assim o arquivo guarda tudo que foi enviado ao sistema.
    const fotosCampo = parseFotosCampo(os.fotos_campo);
    let ciclo = tipo === 'inicio'
      ? Math.max(1, fotosCampo.filter(f => f.tipo === 'inicio').length)
      : Math.max(1, fotosCampo.filter(f => f.tipo === 'inicio').length);
    for (let i = fotosCampo.length - 1; i >= 0; i--) {
      if (fotosCampo[i].tipo === tipo && !fotosCampo[i].substituida) {
        fotosCampo[i] = { ...fotosCampo[i], substituida: true };
        ciclo = fotosCampo[i].ciclo || ciclo;
        break;
      }
    }
    fotosCampo.push({
      tipo, ciclo, foto, gps: gps || null,
      dataHora: normalizarDataHora(dataHora), refeita: true,
      criadoEm: new Date().toISOString(),
      carimbada: !!carimbada,
    });

    const campos = tipo === 'inicio'
      ? 'foto_inicio = $1, gps_inicio = $2, data_inicio_servico = $3'
      : 'foto_fim = $1, gps_fim = $2, data_fim_servico = $3';
    const { rows } = await pool.query(
      `UPDATE ordens_servico SET ${campos}, historico = $4, fotos_campo = $6, atualizado_em = NOW()
       WHERE id = $5 AND xmin = $7::xid RETURNING *`,
      [foto, gps, normalizarDataHora(dataHora), JSON.stringify(historico), id, JSON.stringify(fotosCampo),
       os.versao]
    );
    if (!rows.length) return res.status(409).json({ erro: ERRO_CONFLITO });
    auditar(req, {
      categoria: 'ordem', acao: 'os_foto_refeita',
      entidade: 'ordem_servico', entidadeId: id, entidadeRef: os.numero,
      descricao: `Refez a foto de ${tipo === 'inicio' ? 'início' : 'conclusão'} da O.S. ${os.numero}`,
      detalhe: { tipo, gps: gps || null, ciclo },
    });
    res.json(mapRow(rows[0], true));
  } catch (e) { console.error('POST atualizar-foto:', e.message); res.status(500).json({ erro: e.message }); }
});

// Validar OS:
//   aguardando_gestor      → o gestor da empresa valida o serviço da equipe
//      aceita  → FECHADA (a validação do gestor encerra a O.S.)
//      rejeita → reaberta (volta p/ a empresa escolher outra equipe)
//   aguardando_validacao   → estado legado (O.S. que já tinham passado pelo
//      gestor no fluxo antigo de duas etapas). A SEINFRA continua podendo
//      fechá-las ou rejeitá-las, para nenhuma O.S. ficar presa nesse status.
app.post('/api/ordens/:id/validar', validadores, async (req, res) => {
  try {
    const { id } = req.params;
    // aceitar precisa ser booleano: "false"/"true" em string ou ausente não
    // podem nem fechar nem reabrir a O.S. por engano
    if (typeof req.body.aceitar !== 'boolean')
      return res.status(400).json({ erro: 'Informe aceitar: true ou false' });
    const aceitar = req.body.aceitar;
    const motivo = typeof req.body.motivo === 'string' ? req.body.motivo.trim().slice(0, 500) : '';

    const os = await buscarOS(id);
    if (!os) return res.status(404).json({ erro: 'OS não encontrada' });
    const perfil = req.usuario.perfil;
    const historico = parseHistorico(os.historico);
    const agora = new Date().toISOString();

    const rejeitar = async () => {
      const motivoRejeicao = motivo || 'Sem motivo informado';
      historico.push({
        status: 'reaberta',
        data: agora,
        obs: `OS rejeitada por ${req.usuario.nome} (${perfil}): ${motivoRejeicao}`,
        usuario: req.usuario.id,
      });
      // Volta para a empresa escolher a equipe — mantém a empresa, zera a equipe.
      const { rows } = await pool.query(
        `UPDATE ordens_servico SET
           status = 'reaberta', motivo_rejeicao = $1, equipe_designada = NULL,
           historico = $2, atualizado_em = NOW()
         WHERE id = $3 AND xmin = $4::xid RETURNING *`,
        [motivoRejeicao, JSON.stringify(historico), id, os.versao]
      );
      if (!rows.length) return res.status(409).json({ erro: ERRO_CONFLITO });
      auditar(req, {
        categoria: 'ordem', acao: 'os_rejeitada',
        entidade: 'ordem_servico', entidadeId: id, entidadeRef: os.numero,
        descricao: `Rejeitou a O.S. ${os.numero}: ${motivoRejeicao}`,
        detalhe: { motivo: motivoRejeicao, statusAnterior: os.status, empresa: os.empresa_designada, equipe: os.equipe_designada },
      });
      return res.json(mapRow(rows[0], true));
    };

    // ── Etapa 1: validação do gestor da empresa ──
    if (os.status === 'aguardando_gestor') {
      if (perfil === 'seinfra')
        return res.status(400).json({ erro: 'Esta O.S. ainda aguarda a validação do gestor da empresa.' });
      if (!podeAcessarOS(req.usuario, os))
        return res.status(403).json({ erro: 'Esta O.S. pertence a outra empresa.' });

      if (aceitar) {
        historico.push({
          status: 'fechada',
          data: agora,
          obs: `Serviço validado e O.S. fechada pelo gestor ${req.usuario.nome}`,
          usuario: req.usuario.id,
        });
        // A validação do gestor encerra a O.S.: fecha na hora, sem segunda etapa.
        const { rows } = await pool.query(
          `UPDATE ordens_servico SET
             status = 'fechada',
             validado_gestor_por = $1, validado_gestor_em = NOW(),
             validado_por = $1, validado_em = NOW(), concluido_em = NOW(),
             historico = $2, atualizado_em = NOW()
           WHERE id = $3 AND xmin = $4::xid RETURNING *`,
          [req.usuario.id, JSON.stringify(historico), id, os.versao]
        );
        if (!rows.length) return res.status(409).json({ erro: ERRO_CONFLITO });
        auditar(req, {
          categoria: 'ordem', acao: 'os_validada',
          entidade: 'ordem_servico', entidadeId: id, entidadeRef: os.numero,
          descricao: `Validou e fechou a O.S. ${os.numero}`,
          detalhe: { etapa: 'gestor', empresa: os.empresa_designada, equipe: os.equipe_designada },
        });
        return res.json(mapRow(rows[0], true));
      }
      return await rejeitar();
    }

    // ── Etapa 2: validação final da SEINFRA ──
    if (os.status === 'aguardando_validacao') {
      if (perfil === 'gestor')
        return res.status(400).json({ erro: 'A validação do gestor já foi concluída — aguarda a validação final da SEINFRA.' });

      if (aceitar) {
        historico.push({
          status: 'fechada',
          data: agora,
          obs: `OS validada e aceita por ${req.usuario.nome}`,
          usuario: req.usuario.id,
        });
        const { rows } = await pool.query(
          `UPDATE ordens_servico SET
             status = 'fechada', validado_por = $1, validado_em = NOW(),
             historico = $2, atualizado_em = NOW(), concluido_em = NOW()
           WHERE id = $3 AND xmin = $4::xid RETURNING *`,
          [req.usuario.id, JSON.stringify(historico), id, os.versao]
        );
        if (!rows.length) return res.status(409).json({ erro: ERRO_CONFLITO });
        auditar(req, {
          categoria: 'ordem', acao: 'os_validada',
          entidade: 'ordem_servico', entidadeId: id, entidadeRef: os.numero,
          descricao: `Validou e fechou a O.S. ${os.numero}`,
          detalhe: { etapa: 'seinfra', empresa: os.empresa_designada, equipe: os.equipe_designada },
        });
        return res.json(mapRow(rows[0], true));
      }
      return await rejeitar();
    }

    return res.status(400).json({ erro: 'Esta O.S. não está em fase de validação.' });
  } catch (e) { console.error('POST validar:', e.message); res.status(500).json({ erro: e.message }); }
});

// ─── Consulta da auditoria ────────────────────────────────────────────────────
// Admin e SEINFRA acompanham todas as entradas e movimentações do sistema.
const auditores = autenticar(['admin', 'seinfra']);

app.get('/api/auditoria', auditores, async (req, res) => {
  try {
    const { de, ate, categoria, acao, usuario, q } = req.query;
    const limite = Math.min(500, Math.max(1, parseInt(req.query.limite, 10) || 100));
    const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);

    const cond = [], params = [];
    const add = (sql, valor) => { params.push(valor); cond.push(sql.replace('?', '$' + params.length)); };

    // Datas no formato AAAA-MM-DD; qualquer outra coisa é erro do cliente (400).
    const dia = (v, hora) => {
      if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
      const d = new Date(v + hora);
      return isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : d;
    };
    const deData = de ? dia(de, 'T00:00:00Z') : null;
    const ateData = ate ? dia(ate, 'T23:59:59.999Z') : null;
    if ((de && !deData) || (ate && !ateData))
      return res.status(400).json({ erro: 'Data inválida: use o formato AAAA-MM-DD.' });
    if (deData)  add('criado_em >= ?', new Date(de + 'T00:00:00'));
    if (ateData) add('criado_em <= ?', new Date(ate + 'T23:59:59.999'));
    if (categoria && categoria !== 'todos') add('categoria = ?', categoria);
    if (acao && acao !== 'todos') add('acao = ?', acao);
    if (usuario && usuario !== 'todos') add('usuario_id = ?', usuario);
    if (q && String(q).trim()) {
      params.push('%' + String(q).trim().toLowerCase() + '%');
      const i = '$' + params.length;
      cond.push(`(LOWER(COALESCE(usuario_nome,'')) LIKE ${i}
               OR LOWER(COALESCE(usuario_email,'')) LIKE ${i}
               OR LOWER(COALESCE(entidade_ref,'')) LIKE ${i}
               OR LOWER(COALESCE(descricao,'')) LIKE ${i}
               OR LOWER(COALESCE(ip,'')) LIKE ${i})`);
    }
    const where = cond.length ? 'WHERE ' + cond.join(' AND ') : '';

    const { rows: totalRows } = await pool.query(
      `SELECT COUNT(*)::int AS n FROM auditoria ${where}`, params
    );
    const { rows } = await pool.query(
      `SELECT id, criado_em, usuario_id, usuario_nome, usuario_email, perfil, empresa,
              categoria, acao, entidade, entidade_id, entidade_ref, descricao, detalhe, ip, user_agent, ip_cadeia
         FROM auditoria ${where}
        ORDER BY criado_em DESC, id DESC
        LIMIT ${limite} OFFSET ${offset}`,
      params
    );

    // Quem consulta a auditoria também fica registrado. Só a primeira página:
    // paginar a mesma busca não gera um registro por página.
    if (offset === 0) auditar(req, {
      categoria: 'sistema', acao: 'auditoria_consultada',
      descricao: 'Consultou o log de auditoria',
      detalhe: { de: de || null, ate: ate || null, categoria: categoria || null, acao: acao || null,
                 usuario: usuario || null, q: q ? String(q).slice(0, 100) : null },
    });
    res.json({ total: totalRows[0].n, limite, offset, itens: rows });
  } catch (e) {
    console.error('GET /api/auditoria:', e.message);
    res.status(500).json({ erro: e.message });
  }
});

// Valores disponíveis para os filtros da tela de auditoria + um resumo do período.
app.get('/api/auditoria/filtros', auditores, async (req, res) => {
  try {
    const [acoes, usuarios, resumo] = await Promise.all([
      pool.query(`SELECT categoria, acao, COUNT(*)::int AS n FROM auditoria
                   GROUP BY categoria, acao ORDER BY categoria, acao`),
      pool.query(`SELECT usuario_id AS id, MAX(usuario_nome) AS nome, MAX(usuario_email) AS email,
                         MAX(perfil) AS perfil, COUNT(*)::int AS n
                    FROM auditoria WHERE usuario_id IS NOT NULL
                   GROUP BY usuario_id ORDER BY MAX(usuario_nome)`),
      pool.query(`SELECT
                    COUNT(*)::int AS total,
                    COUNT(*) FILTER (WHERE acao = 'login')::int AS entradas,
                    COUNT(*) FILTER (WHERE acao = 'login_falhou')::int AS falhas,
                    COUNT(*) FILTER (WHERE criado_em >= NOW() - INTERVAL '24 hours')::int AS ultimas24h,
                    MIN(criado_em) AS desde
                  FROM auditoria`),
    ]);
    res.json({ acoes: acoes.rows, usuarios: usuarios.rows, resumo: resumo.rows[0] });
  } catch (e) {
    console.error('GET /api/auditoria/filtros:', e.message);
    res.status(500).json({ erro: e.message });
  }
});
// ─── fim Auditoria ────────────────────────────────────────────────────────────

// ─── Empresas e Equipes cadastradas ────────────────────────────────────────────
// Deriva as empresas e equipes a partir dos usuários cadastrados, para que os
// selects de direcionamento/encaminhamento reflitam o cadastro real.
app.get('/api/empresas', qualquerUsuario, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT DISTINCT empresa FROM usuarios
        WHERE empresa IS NOT NULL AND empresa <> '' AND ativo = true
        ORDER BY empresa`
    );
    res.json(rows.map(r => r.empresa));
  } catch (e) {
    console.error('GET /api/empresas:', e.message);
    res.status(500).json({ erro: e.message });
  }
});

app.get('/api/equipes', qualquerUsuario, async (req, res) => {
  try {
    const { empresa } = req.query;
    const params = [];
    let filtro = `WHERE perfil = 'equipe' AND equipe_nome IS NOT NULL AND equipe_nome <> '' AND ativo = true`;
    if (empresa) {
      params.push(empresa);
      filtro += ` AND empresa = $${params.length}`;
    }
    const { rows } = await pool.query(
      `SELECT DISTINCT equipe_nome, empresa FROM usuarios ${filtro} ORDER BY equipe_nome`,
      params
    );
    res.json(rows.map(r => ({ equipe: r.equipe_nome, empresa: r.empresa || null })));
  } catch (e) {
    console.error('GET /api/equipes:', e.message);
    res.status(500).json({ erro: e.message });
  }
});
// ─── fim Empresas e Equipes ─────────────────────────────────────────────────────

// ─── Importar Protocolo SEN ────────────────────────────────────────────────────
let _pdfParse = null;
try { _pdfParse = require('pdf-parse'); } catch {}

app.post('/api/protocolos/importar-pdf', criadorOS, async (req, res) => {
  if (!_pdfParse) {
    return res.status(503).json({ erro: 'Importação de PDF indisponível no servidor (dependência pdf-parse não instalada).' });
  }
  try {
    const { pdf } = req.body;
    if (!pdf) return res.status(400).json({ erro: 'PDF não informado' });

    const buf = Buffer.from(pdf, 'base64');
    const data = await _pdfParse(buf, { max: 1 }); // só 1ª página — evita processar fotos
    const txt = data.text || '';

    const lines = txt.split('\n').map(l => l.trim()).filter(Boolean);

    // Retorna o texto da linha imediatamente após a que contém o padrão
    const lineAfter = (pattern) => {
      const idx = lines.findIndex(l => new RegExp(pattern, 'i').test(l));
      return idx >= 0 && idx + 1 < lines.length ? lines[idx + 1] : '';
    };

    // Retorna o valor após o label — tenta inline primeiro, depois próxima linha
    const valorDe = (pattern) => {
      // Try inline first (same line after colon/space)
      const line = lines.find(l => new RegExp('^\\s*' + pattern + '\\s*[:.]', 'i').test(l));
      if (line) {
        const m = line.match(new RegExp(pattern + '\\s*[:.\\s]\\s*(.+)', 'i'));
        if (m && m[1].trim()) return m[1].trim();
      }
      // Fallback: value on next line after label
      const idx = lines.findIndex(l => new RegExp(pattern, 'i').test(l));
      if (idx >= 0 && idx + 1 < lines.length) {
        const nextLine = lines[idx + 1];
        if (nextLine && !/^[A-ZÁÉÍÓÚÃÕÇ\s]{5,}$/.test(nextLine)) return nextLine;
      }
      return '';
    };

    // Valor após um rótulo NA MESMA LINHA, mesmo quando o rótulo não começa
    // a linha. Ex.: "Insira a rua do problema: Rua Ciro Trocolli" → "Rua Ciro Trocolli".
    // Aceita ':', '::', '.' ou '-' como separador. Retorna o 1º match não vazio.
    const campoAposLabel = (labelPattern) => {
      const re = new RegExp(labelPattern + '\\s*[:.\\-]+\\s*(.+)', 'i');
      for (const l of lines) {
        const m = l.match(re);
        if (m && m[1] && m[1].trim()) return m[1].trim();
      }
      return '';
    };

    // Coleta linhas entre dois padrões (para descrições multi-linha)
    const between = (startPattern, stopPattern) => {
      const start = lines.findIndex(l => new RegExp(startPattern, 'i').test(l));
      if (start < 0) return '';
      const parts = [];
      for (let i = start + 1; i < lines.length; i++) {
        if (stopPattern && new RegExp(stopPattern, 'i').test(lines[i])) break;
        if (/^[A-ZÁÉÍÓÚÃÕÇ\s]{5,}$/.test(lines[i])) break; // para em títulos maiúsculos
        parts.push(lines[i]);
      }
      return parts.join(' ').trim();
    };

    // Número do processo
    const processoMatch = txt.match(/SEN[-–][\d]+-[\d]+/i);
    const processo = processoMatch ? processoMatch[0].replace('–', '-') : '';

    // Tipo de serviço — linha logo após o cabeçalho de serviço
    const tipoRaw = lineAfter('SERVI[ÇC]O SOLICITADO') ||
                    lineAfter('TIPO DE SERVI[ÇC]O')    ||
                    valorDe('Servi[çc]o');

    const mapaTipos = [
      [/bueiro|boca.de.lobo|galeria/i,    'Bueiros / Bocas de Lobo'],
      [/pavimenta|asfalto/i,              'Pavimentação / Asfalto'],
      [/drenagem|esgoto/i,                'Drenagem / Esgoto'],
      [/ilumina/i,                        'Iluminação Pública'],
      [/limpeza.urban|varri[çc]|capina/i, 'Limpeza Urbana'],
      [/pra[çc]a|parque/i,               'Manutenção de Praças'],
      [/cal[çc]ada|passeio/i,            'Calçadas / Passeios'],
      [/sinaliza/i,                       'Sinalização Viária'],
      [/ponte|viaduto/i,                  'Pontes / Viadutos'],
    ];
    let tipo = 'Outros';
    const haystack = tipoRaw + ' ' + txt.slice(0, 600);
    for (const [re, label] of mapaTipos) {
      if (re.test(haystack)) { tipo = label; break; }
    }

    // Data de solicitação — busca padrões DD/MM/YYYY perto de "Data" ou "Solicitação"
    let dataSolicitacao = '';
    const dateLineIdx = lines.findIndex(l => /data|solicita/i.test(l));
    if (dateLineIdx >= 0) {
      // Procura data na mesma linha ou nas próximas 2 linhas
      for (let i = dateLineIdx; i <= Math.min(dateLineIdx + 2, lines.length - 1); i++) {
        const dateMatch = lines[i].match(/(\d{2})[\/\-](\d{2})[\/\-](\d{4})/);
        if (dateMatch) {
          dataSolicitacao = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`; // YYYY-MM-DD
          break;
        }
      }
    }
    // Fallback: procura qualquer data DD/MM/YYYY no texto
    if (!dataSolicitacao) {
      const anyDate = txt.match(/(\d{2})[\/\-](\d{2})[\/\-](\d{4})/);
      if (anyDate) {
        dataSolicitacao = `${anyDate[3]}-${anyDate[2]}-${anyDate[1]}`;
      }
    }

    // Endereço — o protocolo SEN usa rótulos longos ("Insira a rua do problema",
    // "Insira número da residência próximo ao problema") com o valor na MESMA linha.
    // Tenta esses rótulos primeiro e só então cai no genérico valorDe().
    const rua = campoAposLabel('Insira a rua do problema') ||
                campoAposLabel('rua do problema') ||
                valorDe('Rua');
    let numero = campoAposLabel('Insira n[uú]mero[^:.\\-]*') ||
                 campoAposLabel('n[uú]mero da resid[eê]ncia[^:.\\-]*') ||
                 valorDe('N[uú]mero');
    // Descarta números-placeholder e ruído (mantém só dígitos/'S/N').
    numero = (numero || '').replace(/[^0-9]/g, '');
    const endereco = (rua && numero && numero !== '0000' && numero !== '0')
      ? `${rua}, ${numero}`
      : rua || '';

    // Bairro
    const bairro = campoAposLabel('Insira o bairro do problema') ||
                   campoAposLabel('bairro do problema') ||
                   valorDe('Bairro');

    // Referência
    const referencia = campoAposLabel('ponto de refer[eê]ncia') ||
                       between('ponto de refer[eê]ncia', 'Qual o|observa[çc]|FOTO') ||
                       valorDe('ponto de refer[eê]ncia');

    // Descrição: problema + observação
    const problema   = between('Qual o problema', 'observa[çc]|FOTO') || valorDe('Qual o problema');
    const observacao = between('observa[çc]', 'FOTO|$') || valorDe('observa[çc]');
    const descricao  = [problema, observacao].filter(Boolean).join(' — ') || tipoRaw;

    res.json({
      ok: true,
      dados: {
        tipo,
        descricao,
        endereco,
        bairro,
        referencia,
        dataSolicitacao,
        tag:       processo ? `Protocolo ${processo}` : 'Protocolo SEN',
        prioridade: 'media',
        _processo: processo,
        _tipoRaw:  tipoRaw,
      },
    });
  } catch (e) {
    console.error('importar-pdf:', e.message);
    // arquivo ilegível é problema do arquivo enviado, não do servidor
    res.status(422).json({ erro: 'Não foi possível ler o PDF: ' + String(e.message || '').slice(0, 200) });
  }
});
// ─── fim Protocolo SEN ─────────────────────────────────────────────────────────

// Tratador de erros final. O padrão do Express devolve HTML com stack trace
// quando NODE_ENV não é "production" (JSON malformado, corpo grande demais).
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  if (status === 413) return res.status(413).json({ erro: 'Conteúdo grande demais.' });
  if (status >= 400 && status < 500) return res.status(status).json({ erro: 'Requisição inválida.' });
  res.status(500).json({ erro: String(err.message || err) });
});

// Exportado para os testes de integração (legacy/test), que sobem o app numa
// porta efêmera contra um banco de teste. Em produção (`node legacy/server.js`)
// o arquivo é o ponto de entrada e abre a porta normalmente.
module.exports = { app, pool, iniciarBanco, JWT_SECRET, redefinirLimitesLogin };

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  iniciarBanco().then(() => {
    app.listen(PORT, () => {
      console.log('Servidor rodando na porta ' + PORT);
      console.log(`trust proxy = ${JSON.stringify(app.get('trust proxy'))}; limite de login por IP ${LIMITAR_POR_IP ? 'ligado' : 'desligado (defina TRUST_PROXY)'}`);
    });
  }).catch(err => {
    console.error('Erro ao conectar no banco:', err.message);
    process.exit(1);
  });
}
