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
| `financas.js` | Contas, transações, investimentos, patrimônio, cartões, metas e conciliação |
| `documentos.js` | Scanner, imagens/PDF, OCR, categorias, validade e vínculo com holerites |
| `dashboard.js` | Indicadores, alertas e atividade recente |
| `backup.js` | Exportação/restauração criptografada MHBK1/MHBK2, JSON legado e recuperação |
| `sw.js` | Cache offline, atualização do PWA e tratamento de recursos |
| `fallbacks.js` | Fallbacks para bibliotecas opcionais quando não carregam |

## 3. Persistência atual

- Estado estruturado: `localStorage`, chave `meu_ponto_empresas_v1`.
- Holerites e fotos: IndexedDB, banco `meu_ponto_files_db`, store `payslips`.
- Documentos digitalizados: IndexedDB, banco `meu_ponto_docs_db`, store `docs`.
- Metadados de backup: `localStorage`, chave `meu_hub_backup_meta`.
- PIN: chaves `meu_ponto_pin`, `meu_ponto_pin_err` e `meu_ponto_pin_wait` no `localStorage`.
- Assinatura digital criptografada: chave `meu_ponto_sig` no `localStorage`.

**Atenção:** esses identificadores ainda são compartilhados com o repositório oficial quando os dois aplicativos são abertos no mesmo perfil/origem do GitHub Pages. A separação dos caches do Service Worker foi iniciada, mas a separação de dados e bancos ainda está pendente. Não tratar os dois endereços como ambientes isolados até concluir SEC-02.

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

## 7. Testes

- `test_calculations.js`: cálculos de ponto e consolidação financeira.
- `test_storage_history.js`: falhas de armazenamento, rollback e histórico.
- `test_backup_sw_concurrency.js`: concorrência entre abas, backup/restauração e ciclo do Service Worker.
- `test_security_rendering.js`: regressões de escapamento HTML, CSP e namespace de cache.
- `e2e_browser_test.py`: suíte de navegador offline com cenários de interface, backup, recuperação e concorrência.

O workflow `.github/workflows/ci.yml` executa validações e testes em push e pull request. O status final do E2E deve ser conferido no próprio GitHub Actions.

## 8. Próximas mudanças arquiteturais

1. Separar dados locais e IndexedDB entre o app oficial e o app de testes, com migração não destrutiva.
2. Projetar e implementar cofre local criptografado com Web Crypto e migração transacional.
3. Validar profundamente os dados importados e restaurados.
4. Concluir auditoria dos pontos de inserção HTML e validar CSP no navegador.
5. Planejar atualização do formato de backup sem perder compatibilidade MHBK1/MHBK2.
