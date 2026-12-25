# Inventário inicial de sinks HTML candidatos

**Baseline analisada:** `314825123a7ed1a92d35ed7d6f2c24da34bbf5ea`  
**Método:** busca estática por `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` e alguns usos de atributos DOM.  
**Status:** triagem inicial; não é laudo de vulnerabilidade nem prova de ausência de XSS.

## Contagem inicial

| Arquivo | Linhas candidatas |
|---|---:|
| `dashboard.js` | 4 |
| `documentos.js` | 7 |
| `financas.js` | 44 |
| `ponto.js` | 41 |
| `backup.js` | 1 |
| `app.js` | 0 |
| `storage.js` | 0 |
| **Total** | **97** |

A contagem representa linhas que precisam de revisão contextual. Inclui templates de conteúdo estático, ícones e placeholders; portanto, não significa que existam 97 vulnerabilidades.

## Priorização da revisão

1. **Conteúdo vindo de dados persistidos ou importados:** nomes, descrições, observações, categorias, empresas, histórico, registros, metas, contas, documentos, holerites e dados de backup.
2. **Atributos e navegação:** valores interpolados em `data-*`, `id`, `href`, `src`, `value`, estilos e handlers.
3. **Conteúdo externo:** OCR, metadados de arquivos, imagens, SVG e dados obtidos de fontes externas.
4. **HTML estático:** templates constantes e ícones; confirmar que não recebem interpolação variável ou conteúdo não confiável.

## Amostras de locais identificados

- `dashboard.js`: renderização de KPIs, alertas e atividade recente (linhas 130, 214 e 249, além do botão de privacidade).
- `documentos.js`: chips de categoria, documentos vencendo, grade de documentos e opções de vínculo com empresas (linhas 82, 95, 153, 158, 892, 898 e 1221).
- `financas.js`: contas, transações, investimentos, metas, calendário, cartões, reserva, histórico e importação (44 linhas candidatas; revisar arquivo integral).
- `ponto.js`: cartões de empresa, avatar, calendário, relatórios, reconciliação, pagamentos e dependentes (41 linhas candidatas; revisar arquivo integral).
- `backup.js`: construção de interface de progresso/resultado do backup (linha 749).

Os números de linha são referências da baseline e podem mudar com commits futuros. A revisão deve localizar novamente cada ocorrência no conteúdo atual antes de corrigir.

## Procedimento obrigatório por ocorrência

Para cada sink:

1. Identificar a origem de cada valor interpolado.
2. Classificar o contexto: texto HTML, atributo HTML, URL, CSS, SVG ou JavaScript.
3. Verificar se o dado pode ser alterado por usuário, importação, arquivo ou outra aba.
4. Preferir APIs DOM seguras (`textContent`, `createElement`, `setAttribute` com validação de valor) em vez de concatenar HTML.
5. Se template HTML for inevitável, aplicar proteção específica ao contexto e validar URLs por allowlist/protocolo.
6. Criar teste de regressão com payloads adversariais e confirmar que não há execução nem alteração de atributos.
7. Atualizar este inventário e `docs/SECURITY_AUDIT.md` com evidência e status.

## Limitações conhecidas

- Uma busca textual não acompanha fluxo de dados nem distingue automaticamente HTML constante de interpolação perigosa.
- A ausência de hits em `app.js` ou `storage.js` não prova que não existam sinks indiretos ou APIs equivalentes.
- Os testes atuais cobrem pontos específicos já corrigidos; não demonstram cobertura integral.
- A CSP reduz superfície de ataque, mas não substitui codificação contextual, validação de URL e eliminação de sinks inseguros.

## Critério de conclusão

A auditoria XSS só poderá ser marcada como concluída quando todas as ocorrências forem classificadas, os sinks perigosos forem corrigidos, testes negativos cobrirem os fluxos relevantes e a suíte completa passar. Até lá, o status correto é **auditoria parcial em andamento**.


## Revisão contextual complementar — 2026-12-26

A revisão foi refeita nos arquivos atuais da branch, não apenas nas linhas da baseline. As 97 linhas candidatas da triagem inicial foram tratadas como **pontos de inspeção**, não como 97 falhas. A classificação contextual desta rodada foi:

| Módulo | Classificação das ocorrências revisadas |
|---|---|
| `dashboard.js` | Indicadores são números/formatadores; alertas são templates internos; títulos e descrições originados de empresas/transações passam por `esc()`; ícones vêm de valores internos. |
| `documentos.js` | Categorias e rótulos são listas internas; nomes, IDs e categorias persistidos são escapados; miniaturas e páginas de digitalização usam URLs `blob:` criadas localmente a partir de Blob; links de compartilhamento usam esquemas fixos e parâmetros codificados. A mensagem de validade derivada de dados persistidos também passou a usar `esc(valWarnTxt)`. |
| `financas.js` | Descrições, nomes, categorias, observações, IDs e notas nos templates revisados usam `esc()`; valores monetários são produzidos por formatadores; classes/ícones de estado vêm de ramificações ou mapas internos. Foram adicionados escapes para taxa e rentabilidade de investimentos, data de avaliação, dia de vencimento, dias de fechamento/vencimento de cartões, competência/vencimento de faturas, parâmetros da reserva e valor importado da conciliação. |
| `ponto.js` | Nomes, agência, observações, IDs e notas interpolados são escapados; datas e totalizadores são formatados; rótulos/classes de jornada são derivados de enums/condições internas. Imagens de empresa passam por validação de URL HTTPS ou assinatura de imagem raster; fotos diárias exigem MIME raster e assinatura binária; PDFs anexados passam por verificação de assinatura PDF. A busca externa de imagens restringe o host ao Wikimedia. |
| `backup.js` | O timestamp exibido é escapado; o estado de armazenamento é selecionado por booleanos internos. |

### Revisão adicional de APIs de DOM, URLs e execução

- A busca atual não encontrou uso de `outerHTML`, `insertAdjacentHTML`, `document.write`, `srcdoc`, `eval()` ou `new Function()` nos módulos examinados.
- Os usos de `setAttribute` encontrados alteram estado ARIA; os handlers encontrados são atribuídos a funções internas, não a strings importadas.
- URLs de miniaturas/documentos são criadas por `URL.createObjectURL()`; imagens persistidas do Ponto passam por validadores específicos; URLs de compartilhamento usam destinos fixos (`https`/ `mailto`) e parâmetros codificados; o script OCR usa URL constante do CDN já previsto na CSP.
- Os escapes adicionais foram cobertos por novas asserções em `test_security_rendering.js`. O teste verifica também que as pré-visualizações de documentos usam URLs Blob locais.

### Resultado e limite de conclusão

**Resultado desta rodada:** a classificação estática contextual dos sinks candidatos foi concluída para os módulos listados, e os pontos de interpolação de dados persistidos/importados identificados nesta revisão receberam proteção adicional. Não foi confirmado um caminho de execução XSS nesta leitura.

**Resultado atualizado após os testes de navegador:** os fluxos principais de Finanças, Documentos e Ponto agora têm testes E2E com payloads adversariais. O teste 47 exercita a restauração de backup JSON para os dados financeiros e a leitura de registro de documento persistido no IndexedDB; o teste 48 exercita a restauração JSON de empresa/registros e verifica Dashboard, cartões de empresa, jornada e relatório individual. Ambos passaram no CI. O CodeQL também terminou com sucesso para o commit final desta rodada.

**Status:** etapa estática e automatizada de SEC-04 concluída nesta branch. Ainda é recomendável a validação manual em dispositivos Android e desktop antes de qualquer publicação, além de teste independente se o risco justificar. A revisão estática e os testes E2E não provam ausência global de XSS nem substituem teste de penetração.
