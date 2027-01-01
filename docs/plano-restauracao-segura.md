# Plano de restauração segura — Meu Hub

**Status:** especificação técnica para orientar a próxima implementação.  
**Escopo:** branch `work/evolucao-visual-seguranca-2027-01`; ambiente de testes; dados sintéticos.  
**Regra:** nenhuma restauração deve começar antes de a pessoa entender exatamente o que será substituído e o que será preservado.

## 1. Modos de restauração e alcance

### Backup unificado criptografado (.mhbk)
Substitui, como uma única operação lógica:
- estado principal serializado (incluindo empresas, ponto e módulos financeiros presentes no arquivo);
- documentos e páginas/anexos no IndexedDB;
- holerites e respectivos dados/anexos no IndexedDB;
- assinatura digital criptografada, quando incluída no arquivo.

Não é mesclagem. O conteúdo atual dessas áreas é substituído pelo conteúdo validado do arquivo.

### Backup JSON legado
Substitui somente o estado principal após validação e migração.
- Documentos e holerites armazenados no IndexedDB são preservados.
- Não deve ser apresentado como restauração completa.
- A prévia deve indicar explicitamente que anexos e holerites atuais não serão alterados e que o JSON não os recupera.

## 2. Prévia obrigatória antes da confirmação final

A prévia deve ser construída somente depois da leitura e validação do arquivo. Para .mhbk, isso significa solicitar a senha, descriptografar em memória, validar AES-GCM/SHA-256, estrutura, IDs, manifesto, metadados e bytes dos anexos antes de mostrar a tela de impacto. A senha/chave não deve ser persistida nem enviada a qualquer serviço.

A tela deve apresentar, separadamente:

| Área | Conteúdo do backup | Estado atual | Efeito |
|---|---:|---:|---|
| Empresas | quantidade | quantidade | substituir |
| Registros de ponto | quantidade | quantidade | substituir |
| Dados financeiros | contagens por coleção presente | contagens atuais | substituir |
| Documentos | quantidade e páginas/anexos | quantidade e páginas/anexos | substituir somente em .mhbk |
| Holerites | quantidade | quantidade | substituir somente em .mhbk |
| Assinatura digital | presente/ausente | presente/ausente | substituir somente se o arquivo trouxer o campo |
| Outros dados principais | resumo das coleções conhecidas | resumo atual | substituir |

Regras:
- Não exibir conteúdo pessoal sensível na prévia; usar nomes de categorias e contagens.
- Mostrar nome, formato, data de exportação quando disponível e tamanho do arquivo.
- Indicar schema do arquivo e se será necessária migração.
- Mostrar diferenças como “12 no arquivo / 15 atuais”; não chamar isso de conflito quando a operação for substituição.
- Destacar em linguagem direta que itens atuais ausentes do arquivo serão removidos/substituídos no escopo daquele modo.
- Se não for possível calcular uma contagem com segurança, mostrar “não verificado”, nunca zero.
- Se a prévia falhar, cancelar sem qualquer escrita.

## 3. Bloqueios preventivos

Cancelar antes da primeira escrita quando:
- documentos ou holerites estiverem em fallback temporário/degradado;
- não for possível ler snapshots estritos do IndexedDB;
- arquivo, autenticação, hash, manifesto, estrutura, IDs, MIME, tamanhos ou bytes forem inválidos;
- não for possível determinar o alcance do formato;
- em backup `.mhbk`, os campos `docs` e `payslips` não estiverem presentes como arrays explícitos (inclusive quando vazios); campo ausente nunca será interpretado como autorização para apagar a store atual;
- não for possível criar e verificar a cópia de segurança de recuperação definida na etapa 4.

O cancelamento deve preservar o arquivo selecionado, os dados atuais e os fallbacks em memória; informar a causa e o próximo passo seguro.

## 4. Proteção recuperável do estado atual

Antes de substituir dados, criar uma cópia de segurança de recuperação do estado atual:
1. Capturar estado principal, documentos, holerites e assinatura por leituras estritas.
2. Validar consistência, contagens e bytes dos anexos.
3. Serializar em formato versionado, criptografado localmente com mecanismo compatível com o backup unificado.
4. Exigir senha ou derivação de chave com política explícita; não persistir senha/chave.
5. Persistir a cópia local em destino separado do armazenamento operacional, sem sobrescrever backups existentes.
6. Reabrir e validar a cópia antes de permitir a restauração solicitada.
7. Se qualquer etapa falhar, abortar a restauração original sem alterar dados.

A cópia de recuperação não substitui o backup externo do usuário e não deve ser automaticamente apagada após sucesso. Definir política de retenção e gerenciamento de espaço antes de automatizar limpeza.

## 5. Mesclagem — recurso futuro e separado

Não implementar mesclagem como concatenação genérica de arrays. Cada coleção exige política explícita:
- chave de identidade estável;
- regra para mesmo ID com conteúdo diferente;
- tratamento de registros excluídos (tombstones);
- relacionamentos e integridade referencial;
- ordenação e datas;
- origem e trilha de auditoria;
- comportamento para campos ausentes em backups antigos.

Até essas regras serem implementadas e testadas, oferecer somente substituição claramente identificada. Não sugerir que “mesclar” está disponível.

## 6. Requisitos de interface

- Fluxo em etapas: selecionar arquivo → validar/descriptografar → prévia de impacto → confirmação explícita → proteção do estado atual → restaurar → verificar resultado.
- A confirmação final deve nomear o modo e o escopo: “Substituir dados principais, documentos e holerites” (.mhbk) ou “Substituir somente dados principais; preservar documentos e holerites atuais” (JSON).
- Botão de continuar desabilitado enquanto validação ou cópia de recuperação estiver em andamento.
- Mostrar progresso por etapa, sem declarar sucesso antes da verificação pós-gravação.
- Em falha parcial, informar precisamente quais áreas foram restauradas, revertidas ou permanecem em estado incerto; nunca exibir sucesso genérico.
- Acessível em telas pequenas e com linguagem simples.

## 7. Testes de aceitação

1. Prévia .mhbk mostra contagens corretas e escopo completo sem gravar nada.
2. Prévia JSON mostra apenas estado principal e avisa que documentos/holerites atuais serão preservados.
3. Senha incorreta, arquivo truncado, hash inválido, IDs duplicados e manifesto divergente não alteram dados.
4. Fallback temporário de documentos ou holerites bloqueia antes de qualquer gravação.
5. Falha ao capturar snapshot ou criar/verificar cópia de recuperação bloqueia antes de qualquer gravação.
6. Falha em cada etapa de escrita aciona recuperação e deixa resultado verificável.
7. Após sucesso, reabrir os dados e comparar metadados e bytes de anexos.
8. Cancelar na prévia não altera estado, stores, assinatura ou metadados.
9. Testes de regressão cobrem backup antigo sem campos opcionais e versões de schema suportadas.
10. E2E móvel valida legibilidade, navegação por teclado/leitor de tela e prevenção de toque acidental.

## 8. Sequência de implementação

1. Inventariar coleções efetivamente serializadas em `state` e stores IndexedDB, sem inferir categorias apenas pelos nomes dos módulos.
2. Criar funções puras para resumir impacto dos payloads .mhbk e JSON.
3. Cobrir essas funções com testes unitários e fixtures sintéticas.
4. Integrar a prévia ao fluxo de senha e confirmação para .mhbk e JSON, sem alterar a lógica de gravação. (Implementado; validar na suíte e em Android.)
5. Implementar cópia de recuperação independente e validar restauração dessa cópia.
6. Somente então integrar proteção de recuperação ao fluxo principal.
7. Fazer revisão de segurança e teste manual Android antes de qualquer promoção para o repositório oficial.

## 9. Estado atual conhecido

- O fluxo .mhbk já valida autenticação, integridade, estrutura, IDs, manifesto e bytes dos anexos; captura snapshots estritos e tenta rollback.
- A restauração e a prévia `.mhbk` exigem `docs` e `payslips` como arrays explícitos; payload incompleto é rejeitado antes de qualquer escrita, evitando que campo ausente seja convertido em lista vazia e apague dados atuais.
- Testes de regressão foram ampliados para verificar o resumo legível da prévia e comprovar que a restauração `.mhbk` não grava nada antes da confirmação explícita. Os testes de falha existentes chamam a rotina em modo confirmado para isolar a lógica transacional.
- O fluxo .mhbk bloqueia quando os indicadores de documentos/holerites temporários estão ativos.
- O fluxo JSON valida e migra o estado principal; documentos e holerites no IndexedDB permanecem fora do escopo da substituição.
- A interface `.mhbk` agora solicita a senha, valida/descriptografa o arquivo, captura snapshots estritos e apresenta uma confirmação de impacto antes de qualquer gravação. O resumo inclui nome/formato/data/tamanho/versão do arquivo, contagens das coleções principais e financeiras, documentos/páginas, holerites, assinatura e aviso de substituição. Cancelar não grava dados.
- O fluxo JSON já integra a prévia ao caminho real de restauração e informa que documentos, holerites e assinatura atuais serão preservados; essa integração está coberta pelos testes automatizados, mas ainda requer validação manual no Android.
- A cópia de recuperação independente ainda não foi implementada.
- Nenhum provedor de nuvem está integrado. O Google Drive permanece uma etapa posterior, opcional e sujeita a validação de custo e segurança.


## 10. Projeto da cópia independente de recuperação (decisão técnica para implementação)

A cópia de recuperação será criada **depois da confirmação explícita da prévia e imediatamente antes da primeira escrita** da restauração solicitada.

### 10.1 Armazenamento

- Usar um banco IndexedDB dedicado, separado dos bancos operacionais de documentos e holerites e do `localStorage` principal.
- Nome proposto: `meu_hub_testes_recovery_db_v1`; store: `recoveryCopies`.
- Cada cópia recebe ID único e é criada com operação `add`, nunca `put`, para impedir sobrescrita acidental.
- Guardar somente o arquivo MHBK criptografado e metadados mínimos: ID, data, versão, tamanho, hash do arquivo e status/instante de verificação.
- Não guardar senha nem chave derivada. Para restauração MHBK, usar a senha já informada para abrir o arquivo de origem; a interface deve avisar que a cópia local usará essa mesma senha. Para JSON legado, que não possui senha, solicitar uma senha de recuperação e confirmação antes de criar a cópia.
- Não apagar cópias automaticamente. Implementar uma área de gerenciamento que liste data, tamanho e status, permita exportar uma cópia e só permita excluí-la após confirmação explícita. Se houver cópia anterior, preservá-la e criar novo ID; nunca sobrescrever.

### 10.2 Verificação obrigatória

1. Capturar novamente, por leitura estrita, estado principal, documentos, holerites e assinatura; bloquear se houver fallback temporário ou leitura inconsistente.
2. Gerar um MHBK completo criptografado do estado atual, sem iniciar download nem alterar os metadados de backup externo.
3. Persistir a cópia no banco dedicado usando uma nova chave.
4. Fechar e reabrir o banco; ler a cópia persistida.
5. Comparar tamanho e SHA-256 do arquivo lido com o artefato recém-gerado.
6. Descriptografar e validar autenticação, hash interno, estrutura, manifesto, metadados e bytes dos anexos, sem executar qualquer escrita operacional.
7. Marcar como verificada somente depois de concluir todas as etapas e reler o registro marcado.
8. Só então permitir a primeira escrita da restauração solicitada. Qualquer falha aborta antes de alterar estado principal, documentos, holerites ou assinatura.

### 10.3 Limites e falhas

- O banco dedicado é independente dos bancos operacionais, mas continua no armazenamento local do mesmo navegador/origem. Não protege contra limpeza de dados do site, perda do dispositivo, falha física ou comprometimento da conta/dispositivo.
- A cópia local não substitui o arquivo MHBK externo do usuário nem sincronização em nuvem.
- Consultar `navigator.storage.estimate()` quando disponível e bloquear se a margem estimada for insuficiente; tratar quota excedida, transação abortada, banco bloqueado, indisponibilidade de IndexedDB e falha de leitura como bloqueios preventivos.
- Não presumir que estimativa de quota garante gravação: a transação e a leitura posterior são a confirmação real.
- Não remover cópias anteriores para liberar espaço. Se não houver espaço, a restauração solicitada deve ser cancelada e a interface deve explicar que o usuário precisa exportar/gerenciar cópias existentes por um fluxo próprio.
- Se o estado principal já estiver marcado como corrompido, não serializar o estado em memória como se fosse confiável. Preservar a evidência bruta do estado corrompido em um artefato separado, criptografado com a senha de recuperação e claramente rotulado como evidência não restaurável; se isso não puder ser feito e verificado, bloquear a restauração e explicar a limitação.

### 10.4 Testes obrigatórios

- Persistência e leitura após fechar/reabrir o banco dedicado.
- IDs distintos e prevenção de sobrescrita.
- Corrupção/truncamento do blob, hash divergente, senha incorreta e payload inválido.
- Falha de quota, transação abortada, banco bloqueado e IndexedDB indisponível.
- Fallback temporário de documentos/holerites e falha em qualquer snapshot: zero escritas operacionais.
- Provar que a ordem é: cópia persistida e verificada → primeira escrita da restauração.
- Falha ao criar/verificar a cópia deve deixar estado, documentos, holerites e assinatura inalterados.
- Após restauração bem-sucedida, a cópia anterior continua disponível e verificável.
- JSON legado solicita senha de recuperação; a cópia resultante deve ser validável e restaurável pelo fluxo próprio, sem incluir dados em claro.
- A área de gerenciamento exporta a cópia original sem descriptografá-la e exclui somente o ID escolhido, após confirmação.

**Status:** arquitetura especificada; ainda não implementada. A cópia não deve ser considerada ativa até testes de falha e E2E demonstrarem o bloqueio preventivo.
