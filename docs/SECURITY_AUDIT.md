# Auditoria de segurança — Meu Hub

**Escopo:** revisão estática do código e das automações do repositório `LGArakaki/meu-hub-testes`, na branch `audit/consolidacao-documentacao-2026-12-25`.
**Objetivo:** registrar evidências, correções aplicadas e riscos que ainda exigem projeto, migração ou validação em navegador.
**Regra de preservação:** esta auditoria não altera a branch `main` nem o repositório oficial `LGArakaki/meu-hub`.

## 1. Correções aplicadas nesta branch

- Escapamento HTML de identificadores de documentos usados em atributos `data-*`, nomes/IDs de empresas no seletor de vínculo com ponto e categoria de documento.
- Escapamento dos IDs de metas/depósitos e de contas inseridas em opções HTML.
- Escapamento de iniciais de empresa e da data usada no atributo do calendário.
- Política CSP adicionada ao documento HTML, com execução de scripts inline bloqueada; o pequeno fallback de bibliotecas foi movido para `fallbacks.js`.
- Namespace do cache do Service Worker separado do app oficial: `meu-hub-testes-v54` e `meu-hub-testes-cdn-v3`. A rotina de limpeza agora remove apenas caches com prefixo `meu-hub-testes-`.
- URLs versionadas dos scripts da aplicação atualizadas para `v49`, evitando reutilização deliberada das URLs antigas.
- Workflow `.github/workflows/ci.yml` executa sintaxe, testes Node e 46 cenários E2E em push e pull request.
- Workflow CodeQL analisa JavaScript e Python; Dependabot verifica semanalmente versões de GitHub Actions.
- Ações de CI foram atualizadas para versões compatíveis com Node 24.
- Central de Holerites manual implementada, com snapshots históricos e teste de preservação após zerar Finanças.
- Testes de regressão adicionados em `test_security_rendering.js`.

## 2. Riscos ainda abertos

### SEC-01 — Dados locais sem criptografia em repouso
**Gravidade:** crítica para confidencialidade em dispositivos compartilhados ou comprometidos.

O estado principal é serializado em `localStorage`; holerites, fotos e documentos são armazenados no IndexedDB. O PIN atual verifica um hash PBKDF2, mas não criptografa esses dados. O bloqueio de interface não deve ser apresentado como criptografia.

**Correção planejada:** implementar um cofre local com Web Crypto, chave derivada de uma frase-senha forte, migração transacional e recuperação por backup. Isso exige refatorar operações de gravação síncronas para operações assíncronas e testar rollback, concorrência e compatibilidade. Não ativar criptografia parcial nem apagar dados antigos durante a migração.

### SEC-02 — Identificadores de armazenamento compartilhados entre os dois apps
**Status:** corrigido nesta branch; testes de regressão aprovados.

O app de testes agora usa chaves próprias de `localStorage`, bancos IndexedDB exclusivos, chave de assinatura e metadados separados. A primeira execução copia os dados legados para o namespace de testes sem apagar nem alterar a origem. A migração IndexedDB copia apenas IDs ausentes, grava um marcador transacional e verifica os IDs após a cópia.

**Validação:** o teste de migração de `localStorage` confirma que a origem permanece intacta; E2E 45 confirma cópia de Blob, idempotência e preservação do banco legado. O isolamento está implementado no código da branch, mas a cópia real dos dados do dispositivo só ocorrerá quando esta versão for publicada e executada naquele perfil.

### SEC-03 — CSP e cabeçalhos HTTP
**Gravidade:** alta.

A CSP agora restringe scripts inline e permite somente scripts locais e o CDN necessário ao OCR. Como o deploy atual usa GitHub Pages, uma meta CSP não substitui cabeçalhos HTTP de resposta: por exemplo, `frame-ancestors` não pode ser aplicado por meta tag. A política também mantém estilos inline por causa da implementação atual.

**Correção planejada:** validar OCR, câmera, imagens externas, exportação e funcionamento offline com a política ativa. Avaliar cabeçalhos de segurança quando a hospedagem permitir configuração de headers.

### SEC-04 — Auditoria completa dos sinks HTML
**Gravidade:** alta; etapa estática e automatizada concluída nesta branch; validação manual pré-publicação recomendada.

A revisão atual classificou as ocorrências candidatas de `innerHTML` nos cinco módulos que as contêm (dashboard, documentos, finanças, Ponto e backup), além de revisar usos relacionados de URLs, atributos DOM e carregamento de scripts. A contagem inicial de 97 linhas é uma lista de inspeção, não uma contagem de vulnerabilidades.

Foram reforçados os pontos identificados em que valores persistidos/importados chegavam a templates HTML sem escape explícito: campos de investimento, datas e dias de cartões/faturas, valores da conciliação, parâmetros da reserva e texto de validade de documentos. Os fluxos de miniaturas e páginas de digitalização usam URLs Blob criadas localmente; fotos e PDFs do Ponto passam por validadores de tipo/assinatura; links de compartilhamento usam destinos fixos e parâmetros codificados.

A revisão estática não confirmou um caminho explorável de XSS nesta rodada. Isso não equivale a provar ausência de vulnerabilidades. O inventário `docs/SECURITY_SINK_INVENTORY.md` registra a classificação por módulo. As asserções em `test_security_rendering.js` e os testes E2E 47/48 passaram; eles exercitam payloads adversariais através da restauração JSON, leitura de documentos persistidos no IndexedDB e renderização nos módulos de Finanças, Documentos, Dashboard e Ponto. CI e CodeQL passaram para o commit `f8b6dab835fdff73cff98c1abaad391a3ac8fc6d`. A validação manual em Android e desktop continua recomendada antes da publicação; não há garantia de ausência absoluta de XSS.
### SEC-05 — Validação de backups e importações
**Gravidade:** alta; correção parcial aplicada.

A validação agora percorre a árvore JSON, rejeita chaves reservadas (`__proto__`, `constructor`, `prototype`), limita profundidade, quantidade de nós, tamanho de listas e importação JSON legada a 25 MB. Listas de entidades exigem objetos e validam IDs presentes quanto a tipo, tamanho, vazio e duplicidade dentro da própria coleção; IDs ausentes continuam permitidos por compatibilidade legada. A restauração MHBK agora aplica a validação comum ao estado inteiro antes de gravar. Holerites manuais têm validação específica de mês, linhas, valores e coerência dos totais, tanto em JSON legado quanto em payload MHBK. Ainda falta validar campos semânticos dos demais domínios, unicidade entre coleções, referências cruzadas, MIME real dos anexos e limites de páginas/arquivos.

### SEC-06 — Parâmetros criptográficos do backup
**Gravidade:** média/alta.

O formato MHBK2 usa AES-GCM e PBKDF2-SHA-256 com 310.000 iterações. O número de iterações está fixo no código e não é registrado como parâmetro no cabeçalho do arquivo. Alterá-lo diretamente quebraria a leitura de backups existentes.

**Correção planejada:** criar um formato posterior versionado que registre KDF, iterações, salt, IV e versão, mantendo leitura de MHBK1/MHBK2.

### SEC-07 — Dependências e cadeia de fornecimento
**Gravidade:** média/alta; controles automatizados adicionados.

As bibliotecas locais têm versões fixadas, o que ajuda na reprodutibilidade. Dependabot agora verifica semanalmente as versões de GitHub Actions e o CodeQL analisa JavaScript e Python. Ainda é necessária revisão de avisos de segurança das bibliotecas locais, hashes de origem e testes de compatibilidade. Não atualizar bibliotecas isoladamente sem executar os testes de exportação/importação.

### SEC-08 — Automação de testes
**Status:** controles implementados; execução contínua ativa.

O CI é acionado em push e pull request, usa permissões mínimas `contents: read`, valida sintaxe, executa as suítes Node e a E2E no Chromium. A E2E tem 48 cenários. O CodeQL executa análise estática. Testes automatizados reduzem regressões, mas não substituem teste manual em Android e desktop nem auditoria independente.

## 3. Critérios para considerar uma migração concluída

- Backup MHBK2 exportado e restaurado em perfil de navegador isolado.
- IDs, contagens e anexos conferidos antes/depois.
- Dados antigos preservados até confirmação da migração.
- Testes unitários, de concorrência, backup, recuperação e navegador aprovados.
- Testes de atualização PWA e uso offline aprovados.
- Nenhum deploy ou alteração da branch oficial sem aprovação explícita.

## 4. Limitações desta auditoria

A análise estática e os testes automatizados não equivalem a uma auditoria de segurança independente, teste de penetração ou garantia de ausência de vulnerabilidades. A branch é de trabalho e ainda não está aprovada para publicação ou uso como versão principal.

## 5. Comparação funcional com o repositório oficial

Foi feita uma comparação adicional entre `main` do repositório oficial e a branch de auditoria:

- Todos os caminhos de arquivo do repositório oficial já existem no repositório de testes.
- Não foram encontradas funções declaradas no código oficial que estejam ausentes por nome nos módulos correspondentes do repositório de testes.
- Não foram encontrados IDs HTML usados por `getElementById()` no código oficial que estejam ausentes nos módulos de teste.
- Os 645 IDs HTML do arquivo oficial também existem no arquivo HTML do repositório de testes.
- O HTML de testes contém 5 IDs adicionais ligados aos campos de modalidade/empreiteira e à área de holerites.

Isso é uma verificação de presença estrutural, não uma prova de equivalência semântica. As dez diferenças de conteúdo entre os arquivos principais ainda precisam de comparação funcional e testes de regressão antes da consolidação final.


## 6. Verificação complementar — 2026-12-25

### Execuções automatizadas confirmadas

Na revisão do commit `cfce3abf22df0592be066e77cad0390b9236968d`, foram confirmadas:

- CI `51779098944`: conclusão `success`. As etapas de sintaxe, cálculos, persistência/histórico, backup/Service Worker, regressões de segurança e E2E offline terminaram com sucesso.
- CodeQL `51779098982`: conclusão `success`. A etapa de análise JavaScript/Python terminou com sucesso.

Esses resultados comprovam apenas que os workflows terminaram sem falha. Não comprovam ausência de alertas, nem substituem análise manual ou teste de penetração. A disponibilidade de uma lista completa de alertas CodeQL não foi confirmada nesta revisão.

### Revisão complementar de sinks e origens

Foi repetida a busca estática por `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, atribuições de URL e `setAttribute` nos módulos atuais. Os sinks permanecem como candidatos à classificação contextual; não se deve interpretar a contagem como número de vulnerabilidades.

Alguns fluxos revisados apresentam mitigação contextual já aplicada:
- Dashboard: nomes de empresa e descrições exibidos no feed passam por `esc()`; os cards de indicadores usam valores numéricos/formatadores.
- Ponto: nomes, observações e IDs interpolados nos trechos revisados passam por `esc()`; imagens de empresa passam por validação de protocolo e tipo.
- Documentos: categorias, nomes, IDs e opções de empresa passam por `esc()`. A URL usada no cartão temporário de digitalização é criada localmente por `URL.createObjectURL(blob)`; isso reduz o risco naquele fluxo específico, mas não substitui revisão dos demais atributos e origens.
- Holerites manuais: descrições e IDs são escapados nos templates revisados; valores numéricos são normalizados antes da interpolação.

A revisão é parcial. Permanecem pendentes o rastreamento integral de dados de entrada até cada sink, validação de URLs em todos os fluxos, revisão de SVG/ícones, handlers e conteúdo importado, além de testes negativos dedicados para os casos restantes.

### Workflows e cadeia de fornecimento

- Os workflows de obtenção/compilação de bibliotecas são disparados manualmente (`workflow_dispatch`) e declaram `contents: read`; não foi identificada escrita automática no repositório nesses arquivos revisados.
- Dependabot está configurado para verificar semanalmente GitHub Actions.
- As referências de Actions usam tags de versão (`@v7`, `@v4`) em vez de SHA imutável. O Dependabot ajuda a acompanhar atualizações, mas não elimina o risco de uma tag ser movida. Avaliar pinagem por SHA completo como hardening adicional.
- O repositório de testes foi identificado como público durante a consulta de metadados. A árvore versionada examinada não mostrou arquivos típicos de segredo como `.env`, mas isso não equivale a varredura de segredos no histórico Git. Não inserir dados pessoais, backups, tokens ou credenciais no repositório; revisar histórico e alertas de secret scanning quando disponíveis.

### Próximos itens prioritários

1. Concluir a classificação dos sinks restantes e acrescentar payloads de regressão para cada contexto.
2. Completar a validação de importação por domínio: datas reais, IDs únicos/referências, MIME real, tamanho total e limites por página/arquivo.
3. Projetar e testar o cofre local criptografado conforme `docs/LOCAL_VAULT_DESIGN.md`; não ativar migração até haver backup restaurável, rollback e aprovação explícita.
4. Rever pinagem de Actions por SHA e cadeia de origem das bibliotecas locais.
5. Fazer testes manuais em Android e desktop, incluindo offline, restauração e atualização do Service Worker.

**Conclusão desta rodada:** CI e CodeQL passaram; não foi declarada a aplicação livre de vulnerabilidades. A auditoria XSS, a validação integral de importações e a proteção criptográfica dos dados em repouso continuam abertas.

## 7. Verificação das execuções do commit f0b15a5 — 2026-12-26

Foram consultadas diretamente as execuções de workflow associadas ao commit `f0b15a581da635b4b46671d9debb7c20dac235fd`, acionadas por push:

- Meu Hub CI, execução 74 (`51780528868`): `completed / success`.
- CodeQL Security Analysis, execução 24 (`51780528881`): `completed / success`.

As duas execuções terminaram com sucesso para o commit documentado nesta branch. Isso confirma o resultado dos workflows, mas não permite concluir que não existam vulnerabilidades, alertas não consultados ou problemas fora da cobertura automatizada. Permanecem válidas as limitações e pendências registradas nas seções anteriores.

## 8. Triagem de validação de importação — 2026-12-26
Foi feita leitura contextual das rotinas de validação em `backup.js` e da validação estrutural em `storage.js`. A revisão confirma controles úteis já existentes, mas também delimita lacunas que precisam de testes e correção antes de considerar a validação completa:

- `validateJsonBackupTree` limita profundidade, quantidade de objetos visitados, tamanho de listas e rejeita propriedades reservadas/protótipos inesperados.
- `validateBackupObjectArray` valida estrutura superficial e tipo/tamanho básico de `id`, mas não garante unicidade dos identificadores, integridade de referências nem campos específicos para cada domínio.
- A validação detalhada de domínio identificada nesta leitura está concentrada em `payslipStatements`; registros de Ponto, transações, contas, investimentos, dependentes e outros conjuntos ainda precisam de validadores específicos.
- `paymentDate` é verificada por padrão textual `YYYY-MM-DD`, mas a rotina observada não confirma se o dia existe no calendário (por exemplo, rejeitar 31 de fevereiro).
- `isValidPageTypes` verifica correspondência de quantidade e sintaxe genérica do tipo MIME, mas não aplica allowlist de formatos aceitos nem verifica se o conteúdo binário corresponde ao MIME declarado. Os consumidores das páginas devem continuar sendo revisados; não foi classificado aqui como XSS confirmado.
- Na reconstrução das páginas MHBK, os tamanhos são validados contra os bytes restantes e a árvore JSON limita listas, mas não foi localizado nesta leitura um limite explícito e documentado para tamanho total do arquivo MHBK ou número agregado de páginas. Avaliar limites compatíveis com documentos legítimos em dispositivos móveis.
- `validateStateStructure` impede gravação com ausência de arrays/objetos centrais, mas é uma validação de forma mínima, não uma validação semântica de cada domínio.

**Classificação:** lacunas de validação e robustez, não vulnerabilidades exploráveis confirmadas por esta leitura. Não foram alterados dados, fluxos de restauração ou código de produção nesta triagem. Próximo passo recomendado: definir limites compatíveis, implementar validadores por domínio e testes negativos, mantendo compatibilidade com backups legados.


## 9. Revisão contextual de XSS — 2026-12-26

Nesta rodada, a inspeção foi ampliada dos sinks HTML para atributos DOM e destinos de URL. Foram revisados os usos encontrados de `setAttribute`, `src`, `href`, carregamento do OCR e renderização de conteúdo persistido/importado.

Correções adicionais:
- `financas.js`: escape contextual em valores de investimento, rentabilidade, datas, dias de cartões/faturas, parâmetros da reserva e valores importados da conciliação.
- `documentos.js`: escape contextual da mensagem de validade derivada do registro do documento.
- `test_security_rendering.js`: novas asserções para impedir regressão nesses pontos e confirmar a origem local Blob das pré-visualizações.

A revisão não encontrou `outerHTML`, `insertAdjacentHTML`, `document.write`, `srcdoc`, `eval()` ou `new Function()` nos módulos examinados. Os pontos restantes classificados como dinâmicos dependem de enums, mapas, cálculos, formatadores, URLs Blob locais ou validadores específicos de imagem/PDF. A classificação detalhada está em `docs/SECURITY_SINK_INVENTORY.md`.

**Status:** revisão estática contextual e regressões automatizadas de navegador concluídas nesta branch. Os testes E2E 47 e 48 exercitam payloads adversariais através da restauração JSON, renderização financeira, leitura de documentos persistidos no IndexedDB, Dashboard e Ponto; ambos passaram. CI e CodeQL passaram para o commit final desta rodada. A validação manual em dispositivos Android e desktop continua recomendada antes de publicação. Não houve alteração da `main`, do repositório oficial ou publicação.


## 10. Resultado final da etapa automatizada de XSS — 2026-12-26

Commit verificado: `f8b6dab835fdff73cff98c1abaad391a3ac8fc6d`.

- Meu Hub CI, execução 88 (`51848096515`): `completed / success`.
- CodeQL Security Analysis, execução 38 (`51848096509`): `completed / success`.
- E2E 47: passou. Payloads adversariais em campos financeiros foram encaminhados pelo fluxo de restauração JSON; um registro de documento com valor de validade hostil foi persistido no IndexedDB e renderizado. Não foram encontrados elementos HTML executáveis nem execução do marcador de teste.
- E2E 48: passou. Payloads adversariais em nome de empresa, agência e observação de jornada foram encaminhados pelo fluxo de restauração JSON e verificados no Dashboard, cartões de empresa, lista de jornada e relatório individual. Não foram encontrados elementos HTML executáveis nem execução do marcador de teste.
- As demais suítes de sintaxe, cálculos, persistência/histórico, backup/Service Worker e regressões de segurança também passaram.

**Conclusão:** a etapa de auditoria estática contextual e regressão automatizada de XSS está concluída na branch de auditoria. Isso não equivale a uma certificação de segurança nem prova ausência absoluta de vulnerabilidades. Permanecem como validação pré-publicação os testes manuais em Android/desktop e eventual avaliação independente. A proteção criptográfica integral dos dados locais e a validação semântica completa das importações continuam sendo itens separados e ainda não implementados/concluídos.


### Atualização SEC-05 — identificadores e validação do estado MHBK (2026-12-26)

Foi endurecida a validação antes da restauração:
- IDs string vazios ou compostos apenas por espaços são rejeitados;
- IDs numéricos não finitos são rejeitados;
- IDs duplicados dentro da mesma coleção são rejeitados;
- IDs ausentes continuam aceitos para compatibilidade com registros legados;
- o estado completo do payload MHBK passa pelo validador comum de estado/coleções antes de qualquer snapshot ou gravação.

Os testes de falha confirmam que payloads MHBK com IDs duplicados em `records` ou ID vazio em `finance.transactions` são recusados sem modificar estado, documentos, holerites ou assinatura.

- CI #349: https://github.com/LGArakaki/meu-hub-testes/actions/runs/51929997197 — sucesso, incluindo E2E 91–100 e novos testes de rejeição antes da gravação.
- CodeQL: https://github.com/LGArakaki/meu-hub-testes/actions/runs/51929997212 — sucesso.

**Limite:** validação de IDs entre coleções e referências cruzadas ainda pendente; esta correção não equivale a validação semântica integral de todos os domínios.


### Atualização SEC-06 — rejeição de bytes excedentes em MHBK (2026-12-26)

O parser de restauração agora exige consumo exato do payload descriptografado. Depois de reconstruir todas as páginas Blob descritas no cabeçalho JSON, a posição de leitura deve coincidir com o tamanho total do buffer. Qualquer sobra é rejeitada como dado excedente/não referenciado antes de qualquer snapshot ou gravação.

**Teste adversarial:** gerado MHBK2 com cabeçalho e conteúdo autenticados corretamente, hash SHA-256 recalculado e sete bytes adicionais não referenciados. A restauração falhou antes de qualquer gravação; o teste verificou a preservação do estado, documentos, holerites e assinatura anteriores.

- CI #351 — https://github.com/LGArakaki/meu-hub-testes/actions/runs/51931819350 — sucesso.
- CodeQL — https://github.com/LGArakaki/meu-hub-testes/actions/runs/51931819349 — sucesso.
- Suíte Chromium E2E 1–100 — aprovada, inclusive testes do adaptador, concorrência, recuperação, inatividade e compatibilidade.

**Situação após SEC-07:** a lacuna de conferência pós-gravação de documentos e holerites foi fechada para os componentes cobertos pelos verificadores descritos na atualização seguinte. Permanecem pendentes a validação semântica dos demais domínios, limites agregados e validação de MIME/assinatura binária; esta correção não deve ser interpretada como validação integral de todo o backup.



### Atualização SEC-07 — conferência integral após restauração (2026-12-26)

A rotina de restauração agora verifica o conteúdo efetivamente persistido, não apenas IDs e contagens:

- Documentos: exige mesma contagem e IDs válidos/únicos; compara metadados canônicos excluindo o campo binário de páginas; confere quantidade, MIME, tamanho e bytes de cada Blob.
- Comparação de Blob em blocos de 1 MiB, evitando carregar duas cópias integrais do arquivo na memória.
- Holerites: compara o conteúdo integral por serialização determinística, com ordenação estável.
- Qualquer divergência interrompe a restauração e aciona o fluxo de rollback já existente.

**Testes de injeção de falhas:** o armazenamento de teste altera metadados e bytes de um documento após a gravação, incluindo alteração de bit sem mudar o tamanho em uma fixture de 1 MiB + 17 bytes que atravessa a fronteira entre blocos. Outro cenário altera o conteúdo de um holerite após a gravação. Ambos confirmam a detecção da divergência e o rollback.

- CI #352 — https://github.com/LGArakaki/meu-hub-testes/actions/runs/51932405375 — sucesso.
- CodeQL — https://github.com/LGArakaki/meu-hub-testes/actions/runs/51932405430 — sucesso.
- A suíte Chromium E2E 1–100 passou na mesma execução do CI.

**Escopo e limites:** a verificação integral foi comprovada para metadados/páginas de documentos e conteúdo de holerites tratados por essa rotina. Não conclui a validação semântica de todas as coleções, referências cruzadas, allowlist de MIME, assinatura de formatos ou limites agregados do arquivo. A validação em Android físico continua pendente. Nenhuma integração do cofre ao aplicativo, migração de dados reais, alteração da `main` ou publicação foi realizada.

### Estado da validação pós-restauração — revisão de continuidade (2026-12-27)

A execução CI #352 (`51932405375`) e o CodeQL (`51932405430`) foram consultados e concluíram com sucesso. O CI inclui a suíte Chromium E2E 1–100; os testes de injeção de falhas para documentos e holerites confirmaram detecção de alterações após gravação e rollback. Esta confirmação atualiza o estado de evidência, mas não amplia o escopo funcional dos validadores já descritos em SEC-07.

A próxima frente de trabalho é a validação semântica dos domínios restantes e dos limites agregados dos anexos/importações. Nenhuma alteração foi feita na `main`, no repositório oficial ou em dados reais.

### Atualização SEC-08 — remoção de cópia binária descartável na criação MHBK (2026-12-27)

Durante a auditoria do caminho de criação do backup unificado, foi identificada uma chamada a `Blob.arrayBuffer()` cujo resultado era imediatamente descartado. A chamada materializava uma cópia integral temporária de cada página sem participar da serialização, do digest ou da criptografia.

A leitura redundante foi removida. O fluxo continua anexando o próprio `Blob` ao payload composto, preservando a sequência de bytes e o formato MHBK2. A alteração reduz alocações transitórias, especialmente relevantes em dispositivos com memória limitada.

**Evidência automatizada no commit `857aa24bca64452ec017d0da1862fa3693ad5c03`:**
- CI [52023557476](https://github.com/LGArakaki/meu-hub-testes/actions/runs/52023557476) — sucesso em sintaxe, testes de criptografia/cofre, codec, registros, integridade de revisão, cálculos, armazenamento/histórico, relacionamentos, importação financeira, falhas de restauração, concorrência do backup/Service Worker, segurança de renderização e E2E Chromium offline.
- CodeQL [52023557479](https://github.com/LGArakaki/meu-hub-testes/actions/runs/52023557479) — sucesso.

**Limites:** a evidência automatizada confirma ausência de regressão nos testes existentes, mas não mede consumo máximo de RAM nem desempenho em Android físico. O formato MHBK2, seus parâmetros criptográficos e a lógica de restauração não foram alterados. Nenhum limite agregado novo foi introduzido nesta etapa.
