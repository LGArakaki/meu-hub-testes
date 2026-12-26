# Protocolo de migração e ativação do cofre criptografado

**Status:** especificação de segurança; ainda não implementada.  
**Branch:** `audit/consolidacao-documentacao-2026-12-25`  
**Escopo:** preparar a migração reversível dos dados locais atuais para o adaptador criptografado.  
**Regra:** não executar em dados reais nem ativar o cofre até que todas as fases, testes e validações físicas sejam aprovados.

## 1. Objetivo e princípio de segurança

Migrar o estado do Meu Hub para armazenamento criptografado em repouso sem apagar, sobrescrever ou invalidar a origem durante a primeira migração. A ativação deve ser um ponto de commit explícito, posterior à cópia completa e à verificação independente.

A migração não pode depender de uma sequência de gravações não coordenadas nem de um simples indicador em `localStorage`. A origem antiga deve permanecer preservada até a validação e a confirmação explícita do usuário.

## 2. Fontes de dados identificadas

| Fonte atual | Identificador | Conteúdo |
|---|---|---|
| Estado principal | `localStorage: meu_hub_testes_state_v1` | Dados pessoais, Ponto, finanças, dependentes, holerites manuais, histórico e lixeira |
| Documentos | IndexedDB `meu_hub_testes_docs_db_v1`, store `docs` | Metadados e páginas Blob dos documentos |
| Holerites/anexos | IndexedDB `meu_hub_testes_files_db_v1`, store `payslips` | Holerites, fotos de relatórios e anexos associados |
| Assinatura digital | `localStorage: meu_hub_testes_sig_v1` | Envelope criptografado legado da assinatura |
| Estado de degradação | Chaves `meu_hub_testes_idb_*_degraded_v1` | Indicadores de gravação temporária ou falha de persistência |
| PIN e bloqueio | Chaves `meu_hub_testes_pin_*` | Verificador do PIN e contadores de tentativas; não equivalem à chave do cofre |

**Não migrar como dado de domínio:** metadados de backup, flags de migração legada e estado transitório de interface. Reavaliar separadamente a necessidade de preservar preferências e controles de bloqueio. O PIN não pode ser tratado como frase-senha nem usado como substituto da chave criptográfica.

## 3. Destino lógico proposto

O cofre de produção deverá usar um banco IndexedDB dedicado, separado dos bancos legados e do prefixo experimental `mh_vault_test_*. O formato interno não deve ser confundido com os arquivos de backup MHBK.

Conjunto lógico mínimo a migrar:
- `app/state`: objeto raiz completo, preservando schema, IDs, datas e relações;
- `documents/<id>`: cada documento, incluindo páginas binárias, ordem, MIME e metadados;
- `payslips/<id>`: cada holerite/anexo, incluindo conteúdo binário, MIME e metadados;
- `app/signature`: envelope da assinatura digital, preservado sem decifrar/recriar indevidamente o conteúdo legado, se a validação de formato confirmar que pode ser transportado como dado opaco.

Todos os registros e anexos devem ser cifrados e autenticados. Metadados mínimos de roteamento podem permanecer visíveis conforme o desenho atual, mas IDs, categorias, nomes de arquivo, MIME, datas e outros atributos que revelem conteúdo devem ficar dentro do payload cifrado sempre que possível. A implementação atual deixa `store`, `id` e `revision` em claro; essa exposição deve ser avaliada antes da integração de produção.

## 4. Pré-condições obrigatórias

A migração fica bloqueada até cumprir todos os itens:

1. Criar e testar uma API assíncrona de persistência; não converter apenas `saveState()` para Promise.
2. Migrar todos os chamadores de `saveState` e `atomicStateUpdate`, inclusive os fluxos de Finanças, Ponto, Documentos e Backup, para aguardar commits.
3. Corrigir handlers que hoje ignoram o resultado da gravação ou exibem sucesso antes da persistência.
4. Coordenar gravações entre abas e operações de anexos; não depender apenas de um aviso visual ou de uma flag em `localStorage`.
5. Implementar barreira de manutenção que bloqueie novas gravações, aguarde operações em andamento e confirme exclusividade antes do snapshot.
6. Distinguir armazenamento persistido de fallback temporário em memória; se qualquer flag de degradação estiver ativa ou houver registros temporários, bloquear migração.
7. Validar backup MHBK restaurável antes da migração e oferecer ao usuário exportação de um backup atualizado.
8. Calibrar PBKDF2 e medir memória/latência em Android de entrada antes de fixar parâmetros de produção.
9. Resolver a política de metadados visíveis e a estratégia de recuperação da frase-senha.
10. Definir limites totais de bytes, registros, anexos e tempo de migração com base em medições, não em estimativas.

## 5. Protocolo de execução

### Fase A — preparar e congelar a origem

1. Exigir autenticação explícita do usuário para iniciar a migração.
2. Adquirir o mecanismo de exclusividade de migração da origem e impedir que outras abas iniciem gravações.
3. Bloquear novas operações de domínio, aguardar operações ativas terminarem e impedir atualização do Service Worker.
4. Ler o estado principal e as duas stores IndexedDB por caminhos estritos, sem fallback em memória.
5. Se alguma leitura falhar, existir flag de degradação, dado temporário ou inconsistência estrutural, abortar sem alterar a origem.
6. Criar snapshot lógico imutável em memória e calcular manifesto: versão do schema, contagens, IDs canônicos, tamanhos binários, MIME e hashes SHA-256 dos payloads.

### Fase B — preparar destino em staging

1. Criar um banco de destino novo, separado e versionado; nunca reutilizar o banco legado.
2. Inicializar o cofre com frase-senha solicitada localmente, sem transmitir ou registrar a credencial.
3. Gravar um estado de migração `staging` autenticado, com identificador de execução e versão do protocolo.
4. Converter e gravar registros em lotes limitados, aguardando confirmação transacional de cada lote.
5. Manter um journal autenticado de progresso, com cursor lógico, contagens e digest parcial. O journal não deve conter plaintext nem dados pessoais.
6. Tornar a rotina idempotente: ao retomar, verificar a revisão e o hash de cada registro já gravado; não duplicar nem substituir conteúdo divergente.
7. Se o limite de catálogo, quota, memória ou tempo for excedido, interromper com estado de staging recuperável; nunca ativar parcialmente.

### Fase C — verificar a cópia

1. Fechar a instância de escrita e abrir uma instância nova do destino.
2. Desbloquear com a frase-senha fornecida localmente.
3. Ler novamente todos os registros pelo caminho estrito do cofre.
4. Comparar estado lógico, contagens, IDs, relações, datas, MIME, tamanhos e bytes dos anexos com o snapshot de origem.
5. Recalcular hashes do conteúdo descriptografado e comparar com o manifesto de origem.
6. Confirmar que todos os registros esperados estão presentes, não existem registros extras e não existem entradas órfãs.
7. Repetir a leitura após reload do documento.
8. Qualquer divergência cancela a ativação e mantém a origem intacta.

### Fase D — commit de ativação

1. Depois da verificação integral, gravar como última operação um recibo autenticado de migração com estado `ready`/ativo, digest do manifesto, contagens, schema de origem/destino e ID da execução.
2. O recibo deve ser gravado no mesmo banco do cofre e protegido pela autenticação do catálogo/revisão.
3. A aplicação só poderá considerar o cofre ativo se autenticar o recibo e confirmar que o manifesto e os registros correspondem ao digest declarado.
4. Não usar um booleano simples em `localStorage` como fonte de verdade para ativação.
5. Se o commit do recibo falhar, o app permanece no modo legado e a migração é considerada não ativada.
6. Após ativação, não fazer fallback silencioso para o snapshot legado: ele estará desatualizado assim que o usuário fizer novas alterações no cofre.

### Fase E — pós-ativação e retenção

1. Manter a origem legada intacta e sem novas gravações durante o período de observação.
2. Permitir exportação de backup MHBK independente a partir do estado lógico descriptografado.
3. Testar restauração desse backup em perfil de navegador separado.
4. Manter procedimento explícito de recuperação se o cofre não puder ser aberto; nunca apontar automaticamente para dados legados possivelmente desatualizados.
5. Não apagar os bancos/chaves legados nesta versão. Qualquer limpeza futura exigirá backup restaurado e aprovação explícita do usuário.

## 6. Estados e recuperação

| Estado | Significado | Comportamento seguro |
|---|---|---|
| `legacy` | Nenhuma migração iniciada/ativada | App usa armazenamento atual |
| `preparing` | Origem congelada e snapshot em preparação | Não permitir novas gravações |
| `staging` | Destino parcial em construção | Origem continua autoritativa; permitir retomar ou descartar staging após verificação |
| `verifying` | Cópia completa, em comparação | Não ativar nem gravar na origem |
| `ready` | Recibo autenticado foi confirmado | Cofre pode ser ativado |
| `active` | Aplicação usa exclusivamente o cofre | Não voltar automaticamente para legado |
| `recovery_required` | Falha após ativação ou divergência | Bloquear gravações, preservar destino e origem, orientar restauração explícita |

**Rollback pré-ativação:** abandonar staging e continuar usando a origem, que não foi alterada.  
**Falha pós-ativação:** bloquear e recuperar a partir de backup validado ou de procedimento de recuperação; não reverter para uma cópia legada antiga e perder alterações novas.

## 7. Matriz mínima de falhas

Testar interrupção/crash:
- antes de congelar a origem;
- durante snapshot de cada fonte;
- após criação do destino;
- após cada lote e cada registro;
- após gravação do journal;
- durante leitura de verificação;
- após verificação completa e antes do recibo;
- durante gravação do recibo;
- imediatamente após o recibo;
- durante primeiro boot usando o cofre;
- durante exportação e restauração MHBK pós-ativação.

Para cada ponto, provar por teste:
- qual cópia é autoritativa;
- que nenhum dado foi apagado ou sobrescrito;
- que o estado de migração é detectável;
- que retomar não duplica nem corrompe;
- que o app não anuncia sucesso antes do commit;
- que o rollback pré-ativação preserva integralmente a origem.

## 8. Compatibilidade e backup

- Continuar aceitando MHBK1, MHBK2 e JSON legado.
- A exportação de backup deve produzir o formato lógico independente do armazenamento interno.
- O backup completo deve incluir estado, documentos, holerites/anexos e assinatura, com contagens e hashes de integridade.
- O round-trip deve ser testado em perfil limpo e com fixtures históricas.
- Não converter nem descartar arquivos de backup antigos durante a migração.
- Não armazenar frase-senha do cofre ou do backup em qualquer banco, arquivo, log ou variável persistente.

## 9. Critérios de liberação

A migração só pode ser considerada pronta quando:
- todos os chamadores usarem persistência assíncrona com resultado explícito;
- todas as gravações entre abas estiverem coordenadas;
- origem e destino forem comparados integralmente;
- falhas injetadas em cada checkpoint preservarem a origem;
- staging for retomável e idempotente;
- o recibo autenticado for a única condição de ativação;
- MHBK1/MHBK2/JSON legado continuarem restauráveis;
- CI, E2E e CodeQL passarem;
- Android físico e desktop forem testados;
- o usuário tiver backup restaurável e aprovar explicitamente a ativação.

## 10. Pendências não resolvidas

1. Benchmark real do custo de PBKDF2 e do manifesto autenticado em Android.
2. Decisão sobre ocultação de IDs/metadados de roteamento em produção.
3. Estratégia de journal e lotes compatível com os limites atuais do catálogo autenticado.
4. API de escrita transacional multi-registro no adaptador; hoje `commit` é por registro e atualiza revisão/catálogo a cada chamada.
5. Coordenação entre transações de estado e anexos, hoje distribuídos em bancos distintos.
6. Política de retenção e recuperação de assinatura digital opaca.
7. Testes de quota física, suspensão real, crash do processo do navegador e restauração em outro perfil.

**Conclusão:** este protocolo é uma especificação de segurança, não uma migração implementada. O cofre experimental permanece isolado, não deve receber dados reais e não autoriza alterações na `main`.
