# Fontes de cotações — avaliação inicial

**Revisão:** 31/12/2026  
**Escopo:** uso pessoal no Meu Hub, prioridade absoluta a fontes gratuitas, sem redistribuição de dados e sem comprometer chaves de API.

## 1. Conclusão executiva

Não há, entre as opções oficiais avaliadas, uma única fonte gratuita que forneça cotações atuais e licenciadas para B3, TSE/Japão e bolsas dos Estados Unidos.

A arquitetura deve ser independente do fornecedor. Cada adaptador declara mercado, moeda, cobertura, frequência, atraso, limites, licença e qualidade temporal. O núcleo não presume que uma cotação é atual apenas porque uma consulta HTTP foi bem-sucedida.

## 2. Fontes avaliadas

### B3 — brapi

- Plano gratuito anunciado: 1.000 requisições por mês.
- Limite de um ticker por requisição no plano gratuito.
- Atualização anunciada a cada 30 minutos; a própria documentação informa atraso mínimo de 15 minutos.
- Histórico gratuito limitado a três meses.
- Dados de dividendos não incluídos no plano gratuito.
- A documentação descreve o plano gratuito como adequado a testes, projetos pessoais e prototipagem.
- Para cobertura ampla, é necessário criar conta e usar token. Não colocar token no JavaScript público, no repositório ou no armazenamento local sem proteção.

**Avaliação:** candidato inicial para protótipo B3, com atualização conservadora e respeito à cota mensal. Antes de habilitar, confirmar os termos de uso aplicáveis ao tipo de uso e a política de armazenamento.

Referências:
- https://brapi.dev/faq/quais-as-limitacoes
- https://brapi.dev/faq/api-e-gratis-mesmo

### Japão — J-Quants API

- Plano gratuito: ¥0.
- Inclui histórico de dois anos, mas os dados de preços são atrasados em 12 semanas.
- O plano gratuito é cancelado automaticamente após um ano, sendo possível reinscrever-se.
- A documentação oficial esclarece que o plano gratuito não fornece o preço do dia.
- A cobertura principal é de instrumentos listados na Tokyo Stock Exchange.
- Os dados podem incluir preços ajustados e não ajustados para eventos como desdobramentos e grupamentos.
- A documentação de uso restringe a utilização do plano individual gratuito; não tratar como licença de redistribuição ou uso comercial.

**Avaliação:** útil para histórico, validação de cálculos e pesquisa de eventos; inadequado como única fonte de cotação atual. Para preço atual, será necessário outro fornecedor autorizado ou uma opção paga explicitamente aprovada.

Referências:
- https://jpx-jquants.com/en
- https://jpx-jquants.com/en/spec/data-spec
- https://jpx-jquants.com/en/help/plan
- https://jpx-jquants.com/en/spec/eq-bars-daily

### Estados Unidos — Alpha Vantage

- A maioria dos conjuntos de dados tem acesso gratuito com limite padrão de 25 requisições por dia.
- Cotações em tempo real e com atraso de 15 minutos para ações dos EUA são recursos premium, por exigências de licenciamento de bolsas e entidades reguladoras.
- O plano gratuito pode servir para protótipos e dados históricos, respeitando os limites e a disponibilidade de cada endpoint.

**Avaliação:** candidato para dados históricos ou de fechamento em protótipo. Não prometer cotação intradiária atual no plano gratuito.

Referências:
- https://www.alphavantage.co/support/
- https://www.alphavantage.co/premium/

### Japão — API de dados atrasados da JPX

A JPX também publica uma API de último negócio com atraso de pelo menos 15 minutos. Porém, ela está no catálogo de serviços de informação pagos e exige procedimentos/licenciamento próprios. Não deve ser tratada como alternativa gratuita.

Referências:
- https://www.jpx.co.jp/english/markets/paid-info-equities/realtime/06.html
- https://www.jpx.co.jp/english/markets/paid-info-equities/realtime/02.html

## 3. Decisões técnicas

1. Manter um contrato de cotação único e adaptadores independentes por mercado/fornecedor.
2. Salvar preço, moeda, mercado, fonte, horário observado, horário consultado, atraso conhecido e estado da cotação.
3. Distinguir `available`, `delayed`, `stale`, `manual`, `unavailable` e `error`; resposta HTTP 200 não significa cotação atual.
4. Nunca sobrescrever uma cotação válida anterior com resposta inválida, moeda incompatível ou erro de rede.
5. Deduplicar consultas por ticker e limitar atualização automática para respeitar cotas mensais/diárias.
6. Não armazenar tokens em arquivos públicos, JavaScript entregue ao navegador, backups ou localStorage sem proteção. Segredos devem ficar em ambiente de servidor, se e quando houver backend aprovado.
7. Não redistribuir cotações nem assumir licença comercial com base apenas na existência de um endpoint acessível.
8. Permitir valor manual claramente identificado enquanto não houver fonte autorizada para aquele mercado.

## 4. Ordem sugerida para o MVP

- **Primeiro:** validar o adaptador B3 com um conjunto pequeno de tickers e atualização pouco frequente.
- **Depois:** avaliar Alpha Vantage para dados históricos/fechamento dos EUA.
- **Japão:** usar J-Quants gratuito apenas para histórico e validação; não exibir esses dados como atuais. Deixar cotação atual manual ou aguardar fornecedor autorizado.
- **Eventos corporativos e dividendos:** manter fluxo de conferência pelo usuário até haver fonte com cobertura e licença adequadas.

## 5. Fora de escopo sem aprovação

- Contratar plano, assinatura, API paga ou licença de bolsa.
- Publicar serviço de cotação em produção.
- Inserir tokens ou credenciais em código público ou em dados exportados.
- Redistribuir dados de mercado.
- Prometer tempo real, execução de ordens ou sincronização com corretoras.

Esta avaliação é técnica e informativa; os limites e termos dos fornecedores podem mudar e devem ser revistos imediatamente antes da ativação de cada adaptador.
