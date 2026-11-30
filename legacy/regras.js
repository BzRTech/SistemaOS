// Regras de acesso e de edição das O.S. — funções puras, sem banco, para
// serem reaproveitadas por todos os endpoints e testadas isoladamente.

const STATUS_CANCELADA = 'cancelada';
// Perfis que abrem O.S. — e os únicos que podem cancelá-las.
const PERFIS_CRIADORES = ['admin', 'seinfra', 'assistente'];

// Isolamento por empresa/equipe. Fail-closed: perfil de empresa sem empresa
// cadastrada (ou equipe sem equipe/empresa) não acessa nenhuma O.S.
// O nome da equipe se repete entre empresas, por isso a equipe confere os dois.
function podeAcessarOS(usuario, os) {
  if (!usuario || !os) return false;
  switch (usuario.perfil) {
    case 'admin':
    case 'seinfra':
    case 'assistente':
      return true;
    case 'goldman':
    case 'gestor':
      return !!usuario.empresa && os.empresa_designada === usuario.empresa;
    case 'equipe':
      return !!usuario.empresa && !!usuario.equipe_nome &&
        os.empresa_designada === usuario.empresa &&
        os.equipe_designada === usuario.equipe_nome;
    default:
      return false;
  }
}

const vazioParaNull = v => (v === undefined || v === null || v === '' ? null : v);

// Decide se a edição genérica (PUT /api/ordens/:id) é permitida.
// Devolve null quando pode, ou a mensagem de erro (403) quando não pode.
// As etapas do fluxo (direcionar, encaminhar, iniciar, concluir, validar)
// têm endpoints próprios, que aplicam a máquina de estados — o PUT não pode
// ser um atalho para pular etapas.
function motivoBloqueioEdicao(usuario, cur, body, statusValidos) {
  if (!podeAcessarOS(usuario, cur)) return 'Sem acesso a esta O.S.';
  if (usuario.perfil === 'assistente' && cur.criado_por !== usuario.id)
    return 'Você só pode editar as O.S. que abriu.';

  const admin = usuario.perfil === 'admin';
  if (!admin && ['fechada', STATUS_CANCELADA].includes(cur.status))
    return 'Esta O.S. já foi finalizada e não pode mais ser editada.';

  if (body.status !== undefined && body.status !== cur.status) {
    const cancelamento = body.status === STATUS_CANCELADA &&
      PERFIS_CRIADORES.includes(usuario.perfil) &&
      !['fechada', STATUS_CANCELADA].includes(cur.status);
    if (admin) {
      if (body.status !== STATUS_CANCELADA && !statusValidos.includes(body.status))
        return 'Status inválido';
    } else if (!cancelamento) {
      return PERFIS_CRIADORES.includes(usuario.perfil)
        ? 'A mudança de etapa é feita pelas ações do fluxo da O.S. (direcionar, iniciar, concluir, validar).'
        : 'Sem permissão para mudar o status desta O.S.';
    }
  }

  if (!admin) {
    if (body.empresaDesignada !== undefined &&
        vazioParaNull(body.empresaDesignada) !== vazioParaNull(cur.empresa_designada))
      return 'A empresa é trocada pela ação "Direcionar".';
    if (body.equipeDesignada !== undefined &&
        vazioParaNull(body.equipeDesignada) !== vazioParaNull(cur.equipe_designada))
      return 'A equipe é trocada pela ação "Encaminhar".';
    if (body.concluidoEm !== undefined)
      return 'A data de conclusão é definida pela validação da O.S.';
  }
  return null;
}

// O histórico é trilha de auditoria: só aceita acréscimos. O cliente manda o
// array inteiro (o que ele tinha + as entradas novas); as entradas já gravadas
// são mantidas como estão e só o que vier além delas é acrescentado, com o
// autor e a data registrados pelo servidor.
function acrescentarHistorico(existente, enviado, { status, usuarioId, agora = new Date() }) {
  const atual = Array.isArray(existente) ? existente : [];
  if (!Array.isArray(enviado)) return atual;
  const novas = enviado.slice(atual.length)
    .filter(e => e && typeof e === 'object' && String(e.obs || '').trim())
    .map(e => ({
      status,
      data: agora.toISOString(),
      obs: String(e.obs).trim().slice(0, 2000),
      usuario: usuarioId,
    }));
  return [...atual, ...novas];
}

// GPS chega como "lat,lng" (EXIF da foto ou geolocalização do aparelho) e é
// exibido na tela e na impressão — qualquer outra coisa é recusada.
const RE_GPS = /^\s*(-?\d{1,2}(?:\.\d{1,10})?)\s*,\s*(-?\d{1,3}(?:\.\d{1,10})?)\s*$/;
function gpsValido(v) {
  const m = typeof v === 'string' && v.match(RE_GPS);
  return !!m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180;
}

// Fotos chegam do navegador como data URI (canvas.toDataURL). Qualquer outra
// coisa é recusada: o valor é exibido em <img src> e em atributos onclick, e
// uma string arbitrária ali vira XSS armazenado.
const RE_FOTO = /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
function fotoValida(v) {
  return typeof v === 'string' && RE_FOTO.test(v);
}
// Aceita foto única, lista de fotos, ou vazio (null/undefined/''/[]).
function fotosValidas(v) {
  if (v === undefined || v === null || v === '') return true;
  const lista = Array.isArray(v) ? v : [v];
  return lista.every(f => !f || fotoValida(f));
}

// Na edição a tela reenvia a lista inteira de fotos. As que já estavam
// gravadas (de antes desta validação) passam; só as novas são conferidas.
function fotosNovasValidas(enviadas, existentes) {
  if (enviadas === undefined || enviadas === null || enviadas === '') return true;
  const lista = Array.isArray(enviadas) ? enviadas : [enviadas];
  return lista.every(f => !f || fotoValida(f) || existentes.includes(f));
}

module.exports = {
  STATUS_CANCELADA, PERFIS_CRIADORES,
  podeAcessarOS, motivoBloqueioEdicao, acrescentarHistorico, fotoValida, fotosValidas, fotosNovasValidas, gpsValido,
};
