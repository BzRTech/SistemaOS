# Manual do Usuário — Sistema de Gestão de O.S.

Manuais do sistema de Ordens de Serviço (O.S.) da Secretaria de Infraestrutura,
organizados por **perfil de acesso**. Cada perfil enxerga e faz coisas diferentes,
então cada pessoa só precisa ler o manual do próprio perfil.

| Manual | Para quem | O que faz no sistema |
|---|---|---|
| [🛡️ Administrador — manual geral](./01-administrador.md) | Equipe de TI / gestão do sistema | Acesso total: tudo dos outros perfis + usuários, auditoria e diagnóstico |
| [🏛️ SEINFRA](./02-seinfra.md) | Servidores da Secretaria | Abre O.S., direciona para a empresa e acompanha todas as O.S. e a auditoria |
| [🗒️ Assistente](./03-assistente.md) | Auxiliares da SEINFRA | Abre O.S. e escolhe a empresa |
| [🏢 Empresa](./04-empresa.md) | Despacho da empresa contratada | Recebe a O.S. e envia para uma equipe de campo |
| [✅ Gestor](./05-gestor.md) | Responsável técnico da empresa | Confere o serviço da equipe e fecha (ou rejeita) a O.S. |
| [👷 Equipe](./06-equipe.md) | Equipes de campo (celular) | Inicia, pausa, retoma e conclui o serviço com foto e GPS |

> 📄 **Versões em PDF** (para imprimir ou enviar às equipes): pasta [`pdf/`](./pdf/). Há um PDF por
> perfil e o [manual completo](./pdf/00-manual-completo.pdf).

> As telas deste manual foram capturadas com **dados fictícios** (nomes, endereços,
> empresas e fotos ilustrativas). No mapa do Dashboard, a cidade aparece ao fundo
> no sistema real; nas capturas o fundo ficou cinza porque o mapa não pôde ser
> carregado no ambiente usado para gerar as imagens.

---

## Como a O.S. anda pelo sistema

Toda O.S. passa pelas mesmas etapas. Cada etapa tem um perfil responsável:

```mermaid
flowchart LR
    A[📋 Aberta] -->|SEINFRA / Assistente<br>escolhe a empresa| B[📤 Encaminhada]
    B -->|Empresa<br>escolhe a equipe| C[👥 Direcionada]
    C -->|Equipe<br>foto de início| D[🔧 Em execução]
    D -->|Equipe<br>foto de pausa / retomada| D
    D -->|Equipe<br>foto de conclusão| E[🕵️ Aguardando gestor]
    E -->|Gestor aprova| F[✅ Fechada]
    E -->|Gestor rejeita| G[🔄 Reaberta]
    G -->|Empresa escolhe<br>a equipe de novo| C
```

| Status | O que significa | Quem age agora |
|---|---|---|
| **Aberta** | O.S. registrada, ainda sem empresa | SEINFRA / Assistente |
| **Encaminhada** | Empresa definida, sem equipe | Empresa |
| **Direcionada** | Equipe definida, serviço ainda não começou | Equipe |
| **Em execução** | Equipe registrou a foto de início | Equipe |
| **Pausada** | Em execução, mas parada (chuva, falta de material…) | Equipe (retomar) |
| **Aguardando gestor** | Equipe registrou a foto de conclusão | Gestor |
| **Fechada** | Serviço aprovado — O.S. encerrada | — |
| **Reaberta** | Gestor rejeitou o serviço; volta para a empresa | Empresa |
| **Aguardando validação** | Só O.S. antigas (fluxo anterior de duas etapas) | SEINFRA |
| **Cancelada** | O.S. cancelada | — |

## Quem pode fazer o quê

| Ação | Admin | SEINFRA | Assistente | Empresa | Gestor | Equipe |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Ver O.S. | Todas | Todas | Todas | Da empresa | Da empresa | Só as dela, a fazer |
| Abrir O.S. / importar PDF ou CSV | ✅ | ✅ | ✅ | — | — | — |
| Editar ou excluir O.S. | ✅ | ✅ | Só as que abriu | — | — | — |
| Direcionar / trocar a empresa | ✅ | ✅ | ✅ | — | — | — |
| Encaminhar / trocar a equipe | ✅ | — | — | ✅ | — | — |
| Iniciar, pausar, retomar e concluir o serviço | ✅ | — | — | — | — | ✅ |
| Validar (fechar) ou rejeitar o serviço | ✅ | Só O.S. antigas | — | — | ✅ | — |
| Dashboard e relatório | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Auditoria (log de acessos e movimentações) | ✅ | ✅ | — | — | — | — |
| Cadastrar e gerenciar usuários | ✅ | — | — | — | — | — |

---

## Entrar e sair do sistema (todos os perfis)

<img src="img/comum/login.png" width="300" align="right" alt="Tela de login">

1. Abra o endereço do sistema no navegador (no celular ou no computador).
2. Informe o **e-mail** e a **senha** que o administrador cadastrou para você.
   O ícone 👁️ mostra a senha digitada.
3. Toque em **Entrar**.

Se aparecer **"Credenciais inválidas"**, confira o e-mail e a senha. Se esqueceu
a senha ou o acesso foi bloqueado, procure o administrador: só ele pode
definir uma nova senha.

A sessão vale por **8 horas**. Depois disso o sistema pede login de novo.

**Para sair:** toque no botão 👤 (canto superior direito) → **🚪 Sair do sistema**.

<img src="img/comum/login-erro.png" width="300" alt="Login com credenciais inválidas">

<br clear="all">

## Partes da tela principal

<img src="img/admin/lista.png" width="320" align="right" alt="Tela principal">

- **Cabeçalho:** seu nome, perfil e empresa/equipe. 📊 abre o Dashboard e 👤 abre o menu do usuário.
- **Contadores:** total de O.S. e quantas estão abertas, em execução, em validação e fechadas.
- **Abas:** **📋 O.S.** (lista), **➕ Nova** (só para quem abre O.S.) e **📊 Relatório**.
- **Busca e filtros:** procura por número, endereço ou descrição. Também filtra por empresa, bairro, tag e status (os "chips" coloridos; use ‹ › para ver todos).
- **Cartão da O.S.:** número, descrição, endereço, prazo, tag, empresa/equipe e status.
  Toque no cartão para abrir os detalhes. **🗺️ Mapa** mostra o local.
- **Botão ＋ vermelho:** atalho para abrir uma O.S. nova.

<br clear="all">
