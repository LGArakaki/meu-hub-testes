# Plano de preparação técnica para a próxima evolução do Meu Hub

**Branch de referência:** `audit/consolidacao-documentacao-2026-12-25`  
**Baseline inspecionada:** `314825123a7ed1a92d35ed7d6f2c24da34bbf5ea`  
**Status:** planejamento técnico; nenhuma alteração visual ou migração de dados foi iniciada.

## Objetivo

Preparar a aplicação para uma reorganização de navegação e layout sem sacrificar dados, compatibilidade, funcionamento offline ou a simplicidade dos módulos existentes.

A modernização visual fica bloqueada até que os critérios de segurança, persistência e regressão deste documento sejam atendidos. Este plano não autoriza publicação, troca da branch principal, exclusão de repositórios ou migração destrutiva.

## Diagnóstico estrutural confirmado

- `index.html` tem aproximadamente 201 KB e concentra estrutura de telas, formulários, navegação e modais.
- A navegação principal aparece repetida nos cabeçalhos das views de início, ponto e áreas relacionadas. Isso cria manutenção duplicada e aumenta o risco de inconsistência.
- `app.js` coordena inicialização e navegação; os módulos são carregados como scripts globais e compartilham estado/funções.
- `ponto.js`, `financas.js` e `documentos.js` concentram lógica de domínio e renderização; `financas.js` e `ponto.js` são os maiores módulos.
- A persistência é predominantemente síncrona em `localStorage`, enquanto anexos ficam em bancos IndexedDB separados.
- A aplicação continua local-first/offline. Não há API própria nem sincronização remota de dados pessoais.

Esses fatos justificam uma evolução incremental, não uma reescrita completa.

## Sequência de trabalho e critérios de saída

### Fase 0 — Baseline, inventário e preservação

- Manter a branch de auditoria como área exclusiva de trabalho.
- Registrar arquivos, schema, chaves de armazenamento, bancos IndexedDB, caches, fluxos de backup e testes.
- Confirmar que os dados antigos e os backups continuam legíveis.
- Criar inventário de sinks HTML candidatos e classificar cada ocorrência por origem do dado, contexto e mitigação.

**Saída:** inventário revisado, mapa de dependências e testes-base reproduzíveis.

### Fase 1 — Segurança de entrada e renderização

- Revisar todos os usos de `innerHTML`, `outerHTML`, `insertAdjacentHTML`, atributos dinâmicos, URLs, SVG e conteúdo de arquivos importados.
- Preferir `textContent`, criação de elementos e atributos DOM seguros quando houver conteúdo variável.
- Aplicar escaping contextual apenas quando a construção de HTML for realmente necessária; escaping HTML genérico não protege contextos JavaScript, CSS ou URL.
- Completar validação por domínio nos backups JSON e MHBK: tipos, limites, datas reais, IDs únicos, referências, MIME e tamanho de anexos.
- Preservar compatibilidade com MHBK1/MHBK2 e JSON legado.

**Saída:** testes negativos por domínio, regressões XSS, importações válidas/ inválidas e CI aprovado.

### Fase 2 — Cofre local criptografado

- Tratar `docs/LOCAL_VAULT_DESIGN.md` como especificação inicial, ainda sujeita a revisão.
- Fazer inventário de todas as leituras/gravações de estado e IndexedDB antes de alterar contratos.
- Projetar persistência assíncrona com confirmação explícita, fila/serialização de gravações, controle de concorrência, rollback e recuperação após interrupção.
- Definir envelope criptográfico versionado, parâmetros KDF registrados, AAD, política de IV/nonce, bloqueio e ciclo de vida da chave em memória.
- Criptografar estado e anexos de forma consistente; não deixar metadados sensíveis em claro sem justificativa.
- Projetar migração reversível, verificação pós-cópia e recuperação por backup independente.
- Testar Android e desktop, quota, múltiplas abas, fechamento abrupto, atualização PWA e restauração.

**Regra de segurança:** não ativar criptografia parcial, não apagar dados legados e não executar migração real sem backup restaurável, validação integral e aprovação explícita. A implementação do cofre é uma etapa de alto risco e não deve ser tratada como simples alteração de layout.

**Saída:** testes de migração/rollback/recuperação aprovados e procedimento manual de validação documentado. Só então discutir ativação.

### Fase 3 — Preparação da arquitetura de interface

- Definir um shell único responsável por cabeçalho global, navegação principal, feedback, tema e estado de privacidade.
- Manter módulos de domínio independentes: Trabalho/Ponto, Documentos e Finanças.
- Definir contratos explícitos entre shell e módulos antes de extrair código.
- Mapear IDs DOM, handlers globais, dependências cruzadas, modais e inicialização de cada módulo.
- Introduzir componentes compartilhados somente quando houver repetição comprovada.
- Considerar carregamento sob demanda apenas após medir impacto no offline, no cache e na atualização do Service Worker.

**Saída:** mapa de módulos e interfaces, plano de extração incremental e testes de navegação/retorno/estado.

### Fase 4 — Redesign visual e navegação

- Começar por uma única navegação principal consistente, sem duplicação por view.
- Agrupar funções por contexto de uso, mantendo atalhos para tarefas frequentes.
- Priorizar mobile, áreas de toque confortáveis, textos curtos, hierarquia visual e densidade menor.
- Preservar acessibilidade, teclado, leitor de tela, tema claro/escuro e responsividade para tablet/desktop.
- Implementar por fatias pequenas, com comparação visual e E2E a cada etapa.

**Saída:** revisão funcional em Android e desktop, sem regressão nos módulos nem nos dados.

## Invariantes que não podem ser quebrados

1. Nenhum dado de usuário pode ser apagado ou sobrescrito silenciosamente.
2. PIN de interface não pode ser descrito como criptografia dos dados armazenados.
3. Backups antigos precisam continuar restauráveis.
4. A aplicação deve continuar utilizável offline.
5. Módulos existentes não podem perder funcionalidades durante a reorganização.
6. Nenhum deploy, merge, renomeação ou exclusão de repositório sem autorização explícita.
7. Nenhum serviço pago, domínio ou infraestrutura com custo sem aprovação.
8. Testes automatizados não substituem validação manual em dispositivos reais.

## Fora do escopo desta preparação

- Alterar cores, tipografia, cartões, espaçamentos ou layout atual.
- Reescrever `index.html` ou converter os módulos para framework.
- Ativar o cofre local ou migrar dados do navegador.
- Remover armazenamento legado, bancos antigos ou backups.
- Fazer merge para `main`, publicar ou alterar o repositório oficial.

## Estado atual

A Fase 0 começou com a leitura da branch de auditoria e o inventário inicial de sinks candidatos. As Fases 1 e 2 ainda exigem auditoria e implementação. A reorganização visual permanece deliberadamente bloqueada até que os critérios anteriores sejam comprovados.
