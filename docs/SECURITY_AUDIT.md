# Auditoria de segurança — Meu Hub

**Escopo:** revisão estática do código e das automações do repositório `LGArakaki/meu-hub-testes`, na branch `audit/consolidacao-documentacao-2026-12-25`.
**Objetivo:** registrar evidências, correções aplicadas e riscos que ainda exigem projeto, migração ou validação em navegador.
**Regra de preservação:** esta auditoria não altera a branch `main` nem o repositório oficial `LGArakaki/meu-hub`.

## 1. Correções aplicadas nesta branch

- Escapamento HTML de identificadores de documentos usados em atributos `data-*`, nomes/IDs de empresas no seletor de vínculo com ponto e categoria de documento.
- Escapamento dos IDs de metas/depósitos e de contas inseridas em opções HTML.
- Escapamento de iniciais de empresa e da data usada no atributo do calendário.
- Política CSP adicionada ao documento HTML, com execução de scripts inline bloqueada; o pequeno fallback de bibliotecas foi movido para `fallbacks.js`.
- Namespace do cache do Service Worker separado do app oficial: `meu-hub-testes-v53` e `meu-hub-testes-cdn-v3`. A rotina de limpeza agora remove apenas caches com prefixo `meu-hub-testes-`.
- URLs versionadas dos scripts da aplicação atualizadas para `v48`, evitando reutilização deliberada das URLs antigas.
- Workflow `.github/workflows/ci.yml` adicionado para validar sintaxe JavaScript e executar testes em push e pull request.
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
**Gravidade:** alta.

Foram corrigidos sinks específicos identificados nesta rodada. Ainda é necessário revisar sistematicamente todas as atribuições de `innerHTML`, atributos dinâmicos, URLs, SVG/ícones e conteúdo importado em todos os módulos. Os testes adicionados protegem os pontos corrigidos, mas não provam ausência global de XSS.

### SEC-05 — Validação de backups e importações
**Gravidade:** alta.

A validação JSON verifica estrutura superior e tipos de algumas listas, mas não valida todos os campos e limites de cada entidade. É necessário estabelecer limites de tamanho, tipos, datas, números finitos, identificadores únicos, MIME real dos anexos e limites de páginas/itens antes da restauração.

### SEC-06 — Parâmetros criptográficos do backup
**Gravidade:** média/alta.

O formato MHBK2 usa AES-GCM e PBKDF2-SHA-256 com 310.000 iterações. O número de iterações está fixo no código e não é registrado como parâmetro no cabeçalho do arquivo. Alterá-lo diretamente quebraria a leitura de backups existentes.

**Correção planejada:** criar um formato posterior versionado que registre KDF, iterações, salt, IV e versão, mantendo leitura de MHBK1/MHBK2.

### SEC-07 — Dependências e cadeia de fornecimento
**Gravidade:** média/alta.

As bibliotecas locais têm versões fixadas, o que ajuda na reprodutibilidade. Ainda é necessária revisão de avisos de segurança, hashes de origem, atualização planejada e testes de compatibilidade. Não atualizar bibliotecas isoladamente sem executar os testes de exportação/importação.

### SEC-08 — Automação de testes
**Gravidade:** média.

Foi criado CI para push e pull request, com permissões mínimas `contents: read`. O resultado do workflow deve ser acompanhado após cada lote. A suíte E2E com navegador ainda precisa de uma execução automatizada própria; testes Node não substituem testes reais de navegador.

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
