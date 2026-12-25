# Especificação funcional — Ponto e Holerites

**Status:** requisitos confirmados pelo usuário; documentação preparatória, sem alteração da interface ou da persistência nesta etapa.  
**Branch:** `audit/consolidacao-documentacao-2026-12-25`

## 1. Princípios

- Ponto e Holerites são módulos independentes, com responsabilidades distintas.
- A integração entre eles é opcional e deve exigir revisão antes de reutilizar dados.
- O usuário mantém controle sobre os valores e informações inseridos.
- O Meu Hub não calcula tributos, contribuições ou obrigações legais japonesas/brasileiras. O usuário informa os valores fornecidos pela empresa; o app apenas totaliza e apresenta.
- O cadastro manual não depende de importar ou anexar o PDF/foto do holerite da empresa.
- A saída é um demonstrativo pessoal organizado em português, não uma reprodução nem substituto do documento oficial da empresa.

## 2. Módulo Ponto — controle de jornada

Responsável exclusivamente por registrar e apresentar jornada:

- entradas, saídas e intervalos;
- dias trabalhados, folgas e faltas;
- horas normais e total de horas;
- horas extras, noturnas e em feriados, quando aplicável;
- calendário mensal, relatórios e totalizadores de jornada.

O módulo Ponto não deve conter salário, proventos, impostos, contribuições ou descontos de remuneração.

## 3. Módulo Holerites — demonstrativo pessoal de remuneração

Responsável por registrar manualmente os dados de remuneração fornecidos pela empresa e gerar um demonstrativo legível em português.

### 3.1 Identificação e período

- trabalhador e identificação opcional (por exemplo, matrícula);
- empresa contratante;
- empreiteira/agência, quando houver;
- modalidade de vínculo;
- mês de referência;
- período efetivamente abrangido;
- data de pagamento.

### 3.2 Resumo de jornada

- dias trabalhados;
- horas normais;
- horas extras;
- horas noturnas;
- horas ou dias em feriados, quando informados.

Esses campos são informativos. Se houver integração com Ponto, os dados importados devem ser apresentados para conferência e edição antes de salvar o holerite. A integração não pode alterar os registros de jornada.

### 3.3 Proventos

Lista editável de itens, cada um com descrição e valor. Exemplos de categorias sugeridas, não obrigatórias:

- salário base;
- horas extras;
- adicional noturno;
- trabalho em feriados;
- bônus e outros adicionais.

O usuário pode criar descrições personalizadas. O total bruto corresponde à soma dos proventos informados.

### 3.4 Descontos

Lista independente e editável, também com descrição e valor. Exemplos de categorias sugeridas, não obrigatórias:

- imposto de renda;
- seguro saúde;
- previdência social;
- seguro-desemprego;
- imposto residencial;
- outros descontos.

O usuário pode criar descrições personalizadas. O total de descontos corresponde à soma dos itens informados.

### 3.5 Cálculos e apresentação

- total bruto = soma dos proventos;
- total de descontos = soma dos descontos;
- valor líquido = total bruto menos total de descontos;
- moeda explícita em cada demonstrativo, sem conversão cambial automática;
- revisão e edição dos dados antes de gerar o documento;
- exportação para PDF usando a área de geração de documentos já existente, após validação de compatibilidade.

O aplicativo não deve inferir ou calcular valores de tributos, taxas, contribuições, horas ou regras trabalhistas. Deve somar somente os valores informados ou explicitamente confirmados pelo usuário.

## 4. Integração opcional

- Dados cadastrais da empresa e modalidade de vínculo podem ser reutilizados como ponto de partida.
- Resumo de jornada pode ser importado do módulo Ponto mediante ação explícita do usuário.
- Valores de proventos e descontos permanecem inseridos manualmente.
- Todo dado reutilizado deve poder ser conferido e corrigido antes de salvar.
- Um demonstrativo salvo deve manter snapshots históricos: mudanças futuras no cadastro da empresa ou nos registros de Ponto não podem reescrever silenciosamente um holerite antigo.
- A exclusão ou limpeza de Finanças não deve apagar demonstrativos salariais.

## 5. Aviso de autenticidade

Todo documento gerado deve exibir, de forma legível:

> Demonstrativo pessoal de remuneração — elaborado com informações inseridas manualmente pelo usuário. Não substitui o documento oficial emitido pela empresa.

Não usar logotipos, selos, assinaturas ou linguagem que sugiram emissão ou validação pela empresa.

## 6. Limites desta especificação

- Não alterar agora o layout, os formulários ou a navegação.
- Não remover a área existente de holerites anexados nem outros fluxos de documentos sem decisão explícita.
- Não importar PDF/foto da empresa para preencher a central manual.
- Não implementar cálculos tributários ou interpretações de legislação.
- Não iniciar migração de schema sem plano de compatibilidade, backup e testes.
- Não publicar nem integrar mudanças à branch principal sem aprovação.

## 7. Critérios de aceitação futuros

1. Ponto continua utilizável sem abrir Holerites e vice-versa.
2. Limpar Finanças não apaga demonstrativos salariais.
3. Dados de jornada podem ser reutilizados apenas por ação explícita e são revisáveis.
4. Proventos e descontos aceitam múltiplas linhas e descrições personalizadas.
5. Totais são calculados de forma consistente e a moeda fica explícita.
6. O documento final apresenta identificação, período, jornada, proventos, descontos, bruto, líquido e data de pagamento.
7. O aviso de autenticidade aparece no documento exportado.
8. Registros e backups antigos continuam compatíveis; nenhuma migração descarta dados.
9. Testes cobrem valores inválidos, valores negativos conforme política definida, arredondamento, totais, exportação e restauração.
