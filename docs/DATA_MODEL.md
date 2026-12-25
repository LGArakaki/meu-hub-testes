# Modelo de dados — Meu Hub

## 1. Estado raiz

O estado persistido usa schema `3.8`. Os domínios principais ficam na raiz do objeto:

- `companies`: cadastro de empresas e snapshots usados pelos registros.
- `records`: registros de ponto e jornadas.
- `history`: histórico de alterações/recuperação.
- `dependents`, `payments`, `paymentConferences`: dependentes, pagamentos e conferências.
- `payslipStatements`: demonstrativos de holerite cadastrados manualmente.
- `expenses`, `trash`: dados auxiliares e lixeira.
- `finance`: contas, transações, investimentos, ativos, dívidas, metas, cartões, cotações e histórico financeiro.

**Importante:** `payslipStatements` fica na raiz, e não dentro de `finance`. A operação de zerar o módulo financeiro substitui `state.finance`; manter os holerites fora dele evita apagar o histórico salarial ao limpar finanças.

## 2. Registro manual de holerite

Cada item de `state.payslipStatements` segue a estrutura:

```js
{
  id: "ps_<identificador>",
  companyId: "empresa-id",
  companyNameSnapshot: "Nome da empresa no momento do cadastro",
  employmentTypeSnapshot: "direct" | "outsourced",
  staffingAgencySnapshot: "Nome da empreiteira ou vazio",
  currency: "JPY" | "BRL" | "USD" | "EUR",
  referenceMonth: "YYYY-MM",
  paymentDate: "YYYY-MM-DD" | null,
  earnings: [
    { id: "linha-id", description: "Salário base", amount: 250000 }
  ],
  deductions: [
    { id: "linha-id", description: "Seguro", amount: 15000 }
  ],
  grossTotal: 250000,
  deductionsTotal: 15000,
  netTotal: 235000,
  notes: "",
  createdAt: "ISO-8601",
  updatedAt: "ISO-8601"
}
```

### Regras

- Valores são armazenados como números em unidade monetária principal, com precisão de centavos.
- Proventos e descontos são listas independentes.
- `grossTotal` é a soma dos proventos.
- `deductionsTotal` é a soma dos descontos.
- `netTotal` é bruto menos descontos; pode ser negativo para que divergências sejam visíveis.
- Nome da empresa, modalidade de contratação e empreiteira são snapshots históricos. Alterações futuras no cadastro da empresa não reescrevem holerites antigos.
- O cadastro manual não depende de anexar um PDF ou foto. Anexos e PDF gerado a partir do registro podem ser adicionados em etapa futura.

## 3. Persistência e backup

O estado raiz, incluindo `payslipStatements`, é incluído no backup unificado. A validação do backup verifica:
- formato do mês de referência;
- empresa e moeda;
- listas de proventos e descontos;
- descrição e valor de cada linha;
- coerência matemática dos totais;
- limites de quantidade de linhas.

## 4. Compatibilidade e migração

O schema atual permanece em `3.8`; o array `payslipStatements` já é previsto pelo modelo e pode estar vazio em estados antigos. A ausência do campo deve ser migrada para uma lista vazia sem apagar os demais dados.
