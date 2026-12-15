// Funções puras de segurança do login: limitador de tentativas (força bruta)
// e política de senha. Sem banco e sem Express, para serem testadas isoladas.

// Limitador em memória por janela deslizante. Guarda o horário de cada falha
// por chave (e-mail ou IP). `bloqueado` devolve quantos ms faltam para a chave
// voltar a tentar (0 = liberada).
// Em memória basta para o deploy atual (uma instância no Render); com várias
// instâncias, cada uma conta as próprias falhas.
function criarLimitador({ max, janelaMs, maxChaves = 10000 }) {
  const falhas = new Map(); // chave -> [timestamps em ordem crescente]

  const recentes = (chave, agora) => {
    const lista = falhas.get(chave);
    if (!lista) return [];
    const vivas = lista.filter(t => agora - t < janelaMs);
    if (vivas.length) falhas.set(chave, vivas); else falhas.delete(chave);
    return vivas;
  };

  // Chaves aleatórias (e-mails inventados) não podem esgotar a memória:
  // ao passar do limite, descarta primeiro as expiradas e depois as mais antigas.
  const podar = (agora) => {
    if (falhas.size <= maxChaves) return;
    for (const chave of [...falhas.keys()]) recentes(chave, agora);
    for (const chave of falhas.keys()) {
      if (falhas.size <= maxChaves) break;
      falhas.delete(chave);
    }
  };

  return {
    bloqueado(chave, agora = Date.now()) {
      if (!chave) return 0;
      const vivas = recentes(chave, agora);
      if (vivas.length < max) return 0;
      return Math.max(1, vivas[vivas.length - max] + janelaMs - agora);
    },
    registrarFalha(chave, agora = Date.now()) {
      if (!chave) return;
      const vivas = recentes(chave, agora);
      vivas.push(agora);
      // a Map preserva a ordem de inserção: reinserir move a chave para o fim,
      // então a poda descarta as chaves com falha mais antiga
      falhas.delete(chave);
      falhas.set(chave, vivas.slice(-max));
      podar(agora);
    },
    // Desfaz a falha mais recente: a tentativa é contada ANTES de conferir a
    // senha (senão uma rajada simultânea passaria toda pelo limite) e
    // descontada quando a senha confere.
    desfazer(chave) {
      const lista = falhas.get(chave);
      if (!lista) return;
      lista.pop();
      if (!lista.length) falhas.delete(chave);
    },
    limpar(chave) { falhas.delete(chave); },
    redefinir() { falhas.clear(); },
    tamanho() { return falhas.size; },
  };
}

// Política de senha. Devolve null quando a senha serve, ou a mensagem de erro.
// O bcrypt só considera os primeiros 72 bytes: acima disso, o resto da senha
// seria ignorado sem aviso, então é recusado.
const SENHA_MIN = 8;
const SENHA_MAX_BYTES = 72;
function motivoSenhaFraca(senha) {
  if (typeof senha !== 'string') return 'A senha precisa ser um texto.';
  if (senha.length < SENHA_MIN) return `A senha precisa ter ao menos ${SENHA_MIN} caracteres.`;
  if (!senha.trim()) return 'A senha não pode ser só de espaços.';
  if (Buffer.byteLength(senha, 'utf8') > SENHA_MAX_BYTES)
    return `A senha é longa demais (máximo de ${SENHA_MAX_BYTES} bytes).`;
  return null;
}

module.exports = { criarLimitador, motivoSenhaFraca, SENHA_MIN };
