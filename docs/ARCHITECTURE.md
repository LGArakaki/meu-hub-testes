# Arquitetura atual — Meu Hub

## 1. Visão geral

O Meu Hub é uma aplicação web progressiva (PWA) local-first. A interface é servida por arquivos estáticos; o processamento principal ocorre no navegador e os dados do usuário permanecem no armazenamento local do perfil do navegador.

Não existe, na arquitetura atual, uma API própria ou sincronização remota de dados pessoais.

## 2. Módulos

| Arquivo | Responsabilidade |
|---|---|
| `index.html` | Estrutura da interface, formulários, modais e pontos de entrada dos módulos |
| `app.js` | Inicialização, navegação, tema, bloqueio por PIN e ciclo de atualização |
| `storage.js` | Estado principal, migrações de schema, localStorage, IndexedDB e histórico |
| `calculations.js` | Cálculos de jornada, remuneração e consolidação financeira |
| `ponto.js` | Empresas, registros de ponto, relatórios, holerites e conferências |
| `financas.js` | Contas, transações, investimentos, patrimônio, cartões, metas, conciliação e cadastro manual de holerites |
| `documentos.js` | Scanner, imagens/PDF, OCR, categorias, validade e vínculo com holerites |
| `dashboard.js` | Indicadores, alertas e atividade recente |
| `backup.js` | Exportação/restauração criptografada MHBK1/MHBK2, JSON legado e recuperação |
| `vault.js` | Primitives isolados do envelope criptográfico local MHBV V1; ainda não integrado ao armazenamento |
| `sw.js` | Cache offline, atualização do PWA e tratamento de recursos |
| `fallbacks.js` | Fallbacks para bibliotecas opcionais quando não carregam |

## 3. Persistência atual

- Estado estruturado: `localStorage`, chave `meu_hub_testes_state_v1`, incluindo `payslipStatements` na raiz do estado.
- Holerites e fotos: IndexedDB, banco `meu_hub_testes_files_db_v1`, store `payslips`.
- Documentos digitalizados: IndexedDB, banco `meu_hub_testes_docs_db_v1`, store `docs`.
- Metadados de backup: `localStorage`, chave `meu_hub_testes_backup_meta_v1`.
- PIN e contadores de bloqueio: chaves `meu_hub_testes_pin_v1`, `meu_hub_testes_pin_err_v1` e `meu_hub_testes_pin_wait_v1`.
- Assinatura digital criptografada: chave `meu_hub_testes_sig_v1`.
- Migração de dados antigos: chaves e bancos legados `meu_ponto_*` são copiados para o namespace de testes uma única vez, com verificação e sem apagar a origem.

**Isolamento:** a branch de testes usa chaves, bancos IndexedDB e caches próprios. A origem antiga é preservada; a cópia de dados é não destrutiva e idempotente.

## 4. Segurança atual — distinções importantes

- O PIN usa PBKDF2-SHA-256 para verificar a credencial e controla o bloqueio da interface.
- O PIN não criptografa o estado principal nem os blobs do IndexedDB.
- Os backups MHBK usam AES-GCM e derivação PBKDF2-SHA-256; MHBK2 também inclui verificação SHA-256 do conteúdo.
- A CSP da branch de auditoria bloqueia scripts inline e permite os scripts locais e o CDN necessário ao OCR. A hospedagem estática atual não permite configurar todos os cabeçalhos HTTP de segurança por arquivo no repositório.

## 5. Bibliotecas locais

- Tailwind CSS 3.4.17 compilado para CSS local.
- Chart.js 4.4.1.
- Lucide 0.460.0.
- SheetJS 0.18.5 (exportação XLSX).
- Tesseract.js 5.1.1 é carregado sob demanda para OCR a partir do CDN jsDelivr.

As versões fixadas reduzem variação entre builds, mas não substituem auditoria de vulnerabilidades, hashes e atualização planejada.

## 6. Fluxo de backup e recuperação

1. O estado principal é serializado.
2. Registros de documentos e holerites são lidos dos respectivos bancos IndexedDB.
3. Os metadados e blobs são reunidos no payload.
4. O arquivo MHBK é criptografado com AES-GCM.
5. Na restauração, o arquivo é autenticado, validado e aplicado com snapshots de rollback para estado e bancos.

A restauração JSON é um caminho legado separado e requer validação adicional de campos internos e limites de conteúdo.

## 7. Cofre local — estado da implementação

O módulo `vault.js` implementa primitives de AES-256-GCM/PBKDF2 e autenticação de metadados, mas não é carregado pelo HTML e não lê nem grava dados. O estado principal e os anexos permanecem sem criptografia em repouso. A migração assíncrona e a ativação do cofre dependem da conversão coordenada dos chamadores, persistência transacional, recuperação e rollback.

## 8. Testes

- `test_calculations.js`: cálculos de ponto e consolidação financeira.
- `test_storage_history.js`: falhas de armazenamento, rollback e histórico.
- `test_backup_sw_concurrency.js`: concorrência entre abas, backup/restauração e ciclo do Service Worker.
- `test_security_rendering.js`: regressões de escapamento HTML, CSP e namespace de cache.
- `e2e_browser_test.py`: suíte de navegador offline com cenários de interface, backup, recuperação e concorrência.

O workflow `.github/workflows/ci.yml` executa validações e testes em push e pull request. O status final do E2E deve ser conferido no próprio GitHub Actions.

## 9. Preparação para a próxima evolução

A interface atual concentra aproximadamente 201 KB de HTML em `index.html`, com navegação repetida entre views e módulos de domínio carregados como scripts globais. A próxima evolução deve usar um shell único e módulos com contratos explícitos, mas a extração de código e o redesign visual ficam bloqueados até a conclusão das etapas de segurança e persistência.

Plano detalhado e critérios de saída: `docs/PRE_LAYOUT_READINESS.md`.

Inventário inicial de sinks candidatos para revisão XSS: `docs/SECURITY_SINK_INVENTORY.md`.

Ordem técnica:
1. Concluir inventário e auditoria de renderização, URLs e importações.
2. Projetar e implementar cofre local criptografado com Web Crypto, persistência assíncrona e migração reversível.
3. Preservar compatibilidade MHBK1/MHBK2 e planejar formato futuro versionado sem quebrar backups antigos.
4. Definir contratos entre shell e módulos, mapear dependências e só então extrair componentes.
5. Modernizar navegação e layout incrementalmente, validando mobile, tablet, desktop e offline.
