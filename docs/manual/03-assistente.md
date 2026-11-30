# 🗒️ Manual do Assistente

[← Voltar ao índice](./README.md)

O **Assistente** auxilia a SEINFRA: **abre O.S.** e **escolhe a empresa** que vai
executar cada uma.

**O que este perfil faz**

- ✅ Abre O.S. (manualmente, por PDF do SEN ou em lote por CSV)
- ✅ Direciona a O.S. para uma empresa e troca a empresa antes do início do serviço
- ✅ Edita, cancela e exclui **somente as O.S. que ele mesmo abriu**
- ✅ Consulta as O.S., o Relatório e o Dashboard
- ❌ Não valida serviços, não vê a auditoria e não gerencia usuários

---

## 1. Tela inicial

<img src="img/assistente/lista.png" width="300" align="right" alt="Tela inicial do assistente">

Depois do login ([como entrar](./README.md#entrar-e-sair-do-sistema-todos-os-perfis)),
aparece a lista de O.S.

- **Busca:** número, endereço ou descrição.
- **Filtros:** empresa, bairro, tag e status (chips).
- **＋** (botão vermelho) ou aba **➕ Nova:** abre uma O.S. nova.

Toque num cartão para ver os detalhes.

<br clear="all">

<img src="img/assistente/menu-usuario.png" width="300" align="right" alt="Menu do usuário do assistente">

No menu **👤** aparecem seus dados, o diagnóstico da conexão e o
**🚪 Sair do sistema**.

<br clear="all">

## 2. Abrir uma O.S.

<img src="img/assistente/nova-topo.png" width="300" align="right" alt="Nova O.S.">

1. Toque em **➕ Nova**.
2. **Veio do SEN?** Toque em **📂 Selecionar PDF** no cartão *Importar Protocolo
   SEN*. Os campos são preenchidos sozinhos. Confira tudo antes de salvar.
3. Preencha os campos obrigatórios (**\***):
   - **Tipo de serviço** e **Descrição**;
   - **Endereço/Local**;
   - **Prioridade** (🟢 Baixa, 🟡 Média, 🔴 Alta).
4. Complete o que tiver: **Tag/Origem** (Ouvidoria, 156…), **Bairro**,
   **Referência**, **Coordenadas** (`-7.1195, -34.8450`), **Data de
   solicitação**, **Responsável técnico** e **Prazo**.
5. *(Opcional)* Em **🏢 Direcionar p/ Empresa**, já escolha a empresa.
6. Anexe **fotos de abertura** (📷 Tirar foto ou 🖼️ Da galeria).
7. Toque em **✅ Abrir Ordem de Serviço**.

O número da O.S. é gerado automaticamente. As telas de cada etapa estão no
[manual do Administrador, seção 3](./01-administrador.md#3-abrir-uma-os).

<br clear="all">

## 3. Escolher a empresa

<img src="img/assistente/os-direcionar-empresa.png" width="300" align="right" alt="Direcionar para empresa">

Se a O.S. foi aberta sem empresa (status **Aberta**):

1. Abra a O.S. na lista.
2. No cartão **🏢 Direcionar para Empresa**, escolha a empresa.
3. Toque em **Direcionar**.

A O.S. fica **Encaminhada** e passa a aparecer para a empresa.

Até o serviço começar, o cartão vira **Trocar Empresa**, para corrigir a
escolha se precisar.

<br clear="all">

## 4. Corrigir, cancelar ou excluir

Nas O.S. **que você abriu**:

- **✏️ Editar** (no cartão *Informações*, enquanto a O.S. está **Aberta**):
  corrige tipo, endereço, descrição etc.
- **📷 Adicionar Fotos** e **📝 Registrar Observação.**
- **❌ Cancelar O.S.** (em *Ações rápidas*) ou **🗑️ Excluir esta O.S.**

Nas O.S. abertas por outras pessoas, o sistema recusa essas ações com a mensagem
*"Você só pode editar as O.S. que abriu"*. Nesse caso, peça a correção para a
SEINFRA.

## 5. Relatório e Dashboard

- A aba **📊 Relatório** traz o resumo por status e por tipo, a **importação de
  CSV** (várias O.S. de uma vez) e a **exportação** em CSV.
- O botão **📊** do cabeçalho abre o **Dashboard** com mapa e indicadores.

Veja o [manual do Administrador, seções 6 e 7](./01-administrador.md#6-relatório-importação-e-exportação-de-planilhas).
