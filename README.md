# ValueBet Tracker

Dashboard para análise de odds de futebol, estimativa de probabilidades e
acompanhamento de resultados de apostas. A aplicação agrega dados de mercado,
histórico de jogos e ratings Elo para apoiar a análise; não garante resultados
nem lucro.

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)
![React](https://img.shields.io/badge/React-19-149eca?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript)
![Prisma](https://img.shields.io/badge/Prisma-ORM-2d3748?logo=prisma)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-database-4169e1?logo=postgresql)

> **Estado:** em desenvolvimento ativo. Ligas, fontes de dados e modelos de
> análise podem mudar.

## Índice

- [Funcionalidades](#funcionalidades)
- [Páginas](#páginas)
- [Arquitetura](#arquitetura)
- [Estimativa de probabilidades](#estimativa-de-probabilidades)
- [Tecnologias e serviços](#tecnologias-e-serviços)
- [Configuração local](#configuração-local)
- [Comandos úteis](#comandos-úteis)
- [Configuração de produção](#configuração-de-produção)
- [Notas operacionais](#notas-operacionais)

## Funcionalidades

- Consulta e filtragem de odds 1X2 (`h2h`) em 15 competições de futebol.
- Cache PostgreSQL de odds e histórico de jogos, com validade de 30 minutos.
- Estimativa de probabilidades de vitória da equipa da casa, empate e vitória
  da equipa visitante.
- Análise contextual assistida por Gemini na página principal, se
  `GEMINI_API_KEY` estiver configurada.
- Probabilidades de mercado sem margem, ratings Elo e forma recente, quando
  existe histórico suficiente.
- Registo de previsões pré-jogo acima de 50% e acompanhamento da taxa de acerto.
- Dashboard de banca com resultados, ROI, desempenho mensal e filtros por tipo.
- Registo manual, importação de ficheiros `.xlsx` e `.csv`, resolução e remoção
  de apostas.
- Acesso público de leitura à banca e acesso de administrador para operações de
  escrita.

As competições configuradas são: Premier League, La Liga, Bundesliga, Serie A,
Ligue 1, Primeira Liga, Eredivisie, First Division A, Championship,
Allsvenskan, Eliteserien, Süper Lig, Liga dos Campeões, Liga Europa e Liga
Conferência.

## Páginas

| Rota | Descrição |
| --- | --- |
| `/` | ValueBet Engine e análise de jogos |
| `/odds` | Seleção de competições, consulta de odds e confiança estimada |
| `/probability` | Taxa de acerto por intervalo de probabilidade, competição e equipa |
| `/bankroll` | Resumo público da banca e histórico de apostas |
| `/login` | Acesso do administrador à banca |

### Acesso à banca

A banca é pública para consulta. Registar, importar, resolver ou apagar apostas
exige uma sessão de administrador. Não existe registo público: o acesso é
configurado por uma palavra-passe única no servidor. A sessão usa um cookie
`HttpOnly`, `SameSite=Lax` e validade de sete dias.

Os visitantes conseguem ver os valores e o histórico da banca. Este modo
protege as operações de escrita, mas **não torna os dados privados**.

## Arquitetura

```text
The Odds API ───────┐
Fontes de jogos ───┼─> rotas Next.js ─> cache PostgreSQL ─> páginas e filtros
API-Football ─ cron ┘                         │
                                              ├─> previsões e taxa de acerto
Administrador ─ sessão ─> APIs de escrita da banca
```

- **Interface:** Next.js App Router, React, TypeScript e Tailwind CSS.
- **Persistência:** PostgreSQL através do Prisma ORM.
- **Odds:** The Odds API, consultada apenas no servidor.
- **Análise contextual:** Google Gemini com ferramenta de Google Search; a saída
  é gerada por IA e deve ser confirmada independentemente.
- **Resultados e histórico:** football-data.org quando a chave e a competição
  são suportadas; TheSportsDB como alternativa para as competições configuradas;
  API-Football para o processo diário de resultados, previsões e Elo.
- **Cache:** odds e histórico externo são guardados no PostgreSQL durante
  30 minutos para reduzir pedidos aos fornecedores.
- **Ratings:** `EloTeam` guarda ratings por equipa; `EloMatch` mantém o histórico
  processado. As tabelas Elo são distintas dos registos de apostas.

### Fluxo de odds

1. Selecionar competições e atualizar odds em `/odds`.
2. O servidor consulta a cache e só pede novas odds quando a entrada expirou.
3. Alterar filtros de data, liga ou número de resultados trabalha sobre os
   dados já carregados no browser.
4. As previsões elegíveis são guardadas uma única vez por jogo. A seleção e a
   probabilidade ficam fixas para permitir comparar a previsão original com o
   resultado final.
5. O cron diário sincroniza resultados da API-Football, resolve previsões
   correspondentes e atualiza o histórico Elo. Os resultados Elo são
   reaplicados cronologicamente para preservar a sequência de ratings.

### API principal

| Método e endpoint | Acesso | Função |
| --- | --- | --- |
| `GET /api/matches` | Público | Devolve jogos futuros, odds e probabilidades quando disponíveis |
| `POST /api/analyze-bet` | Público | Pede análise contextual ao serviço Gemini configurado |
| `GET /api/odds` | Público | Devolve os jogos e odds em cache |
| `POST /api/odds` | Público | Atualiza a cache das competições selecionadas |
| `GET /api/probability-tracking` | Público | Devolve estatísticas, com filtros opcionais de liga e equipa |
| `POST /api/probability-tracking` | Público | Regista previsões elegíveis para IDs de jogos presentes na cache |
| `GET /api/bankroll` | Público | Devolve o resumo, desempenho e histórico da banca |
| `POST /api/bankroll` | Administrador | Regista uma aposta manual |
| `POST /api/bankroll/import` | Administrador | Importa apostas de `.xlsx` ou `.csv` |
| `POST /api/bankroll/from-odds` | Administrador | Guarda uma seleção como aposta pendente |
| `PATCH /api/bankroll/:id` | Administrador | Atualiza o resultado de uma aposta |
| `DELETE /api/bankroll/:id` | Administrador | Apaga uma aposta manual |
| `GET`, `POST`, `DELETE /api/admin/session` | Público / administrador | Consulta estado, inicia e termina a sessão |
| `GET /api/cron/elo-update` | Cron autenticado | Sincroniza resultados e atualiza o histórico Elo |

As operações administrativas da banca exigem o cookie de sessão emitido pelo
endpoint de login. A API valida a sessão no servidor; esconder controlos na
interface não é usado como mecanismo de autorização. A rota pública de registo
de previsões apenas recebe IDs e calcula os dados a partir dos jogos já em
cache; não altera apostas nem lucros.

## Estimativa de probabilidades

Para cada resultado, a probabilidade implícita na odd decimal `oᵢ` é
`qᵢ = 1 / oᵢ`. Como a soma das probabilidades de uma casa inclui normalmente a
margem do mercado, a aplicação calcula uma estimativa sem margem pelo método
proporcional:

```text
overround = Σ qᵢ - 1
pᵢ       = qᵢ / Σ qⱼ
odd justa = 1 / pᵢ
EV       = (p × odd oferecida) - 1
```

Para cada jogo, o código calcula primeiro a média das odds disponíveis entre as
casas e aplica a remoção proporcional da margem a essas odds médias. Quando
existe um modelo histórico utilizável, a estimativa final combina 65% da
probabilidade de mercado com 35% da probabilidade do modelo. O modelo usa os
ratings Elo atuais quando disponíveis para ambas as equipas. Se houver pelo
menos dez jogos anteriores para cada equipa, calcula também ratings a partir
dos jogos recentes e, quando os dois modelos estão disponíveis, combina os
resultados Elo atual e Elo de forma em partes iguais antes de aplicar o peso de
35%. Se não existir Elo para as duas equipas nem histórico suficiente, mantém
apenas a estimativa de mercado.

O valor esperado (EV) positivo é uma indicação teórica baseada nas
probabilidades estimadas, não uma previsão certa. A estimativa de confiança
1X2 descrita acima não incorpora lesões nem alinhamentos. A análise contextual
assistida por Gemini é uma funcionalidade separada: depende de `GEMINI_API_KEY`,
usa a ferramenta Google Search e pode produzir informação incompleta ou
incorreta; confirma os dados nas fontes originais antes de os usar.

## Tecnologias e serviços

- Node.js 20.9 ou superior e npm
- Next.js 16.4.1, React 19 e TypeScript 5 (conforme `package.json`)
- PostgreSQL e Prisma 5
- Google Gemini (opcional, para análise contextual)
- [The Odds API](https://the-odds-api.com/) para mercados e odds
- [API-Football](https://www.api-football.com/) para o cron de resultados e Elo
- [football-data.org](https://www.football-data.org/) e TheSportsDB para
  histórico de jogos, conforme cobertura
- Vercel Cron para a execução diária quando alojado na Vercel

> **Aviso de dependência:** a versão de Next.js declarada neste checkout é
> `16.4.1`. A compilação deste projeto reportou uma vulnerabilidade de segurança
> conhecida nessa versão e recomendou a atualização. Atualiza para uma versão
> corrigida antes de expor a aplicação em produção.

## Configuração local

### 1. Instalar dependências

```powershell
npm ci
```

### 2. Criar e preencher o `.env`

Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Configura as variáveis no `.env`:

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `DATABASE_URL` | Sim | URL de ligação à base de dados PostgreSQL |
| `ODDS_API_KEY` | Para atualizar odds | Chave da The Odds API |
| `API_FOOTBALL_KEY` | Para o cron Elo | Chave da API-Football |
| `CRON_SECRET` | Para o cron Elo | Segredo enviado no cabeçalho de autorização do cron |
| `FOOTBALL_DATA_API_KEY` | Não | Chave opcional de football-data.org |
| `GEMINI_API_KEY` | Não | Chave Google Gemini para análise contextual na página principal |
| `BANKROLL_ADMIN_PASSWORD` | Para escrever na banca | Palavra-passe do administrador; mínimo de 12 caracteres |
| `BANKROLL_SESSION_SECRET` | Para escrever na banca | Segredo de sessão aleatório; mínimo de 32 caracteres |

Usa valores fortes, únicos e privados para a palavra-passe e para os segredos.
Não os coloques no código, no README, em variáveis `NEXT_PUBLIC_*` nem em
commits. A banca permanece pública para leitura, mesmo sem sessão; sem as duas
variáveis de administrador válidas, as APIs de escrita ficam desativadas.

### 3. Preparar a base de dados

O projeto não tem histórico de migrations Prisma versionado. Para aplicar o
schema atual à base de dados configurada:

```powershell
npx prisma db push
npx prisma generate
```

Faz uma cópia de segurança antes de aplicar alterações a uma base de dados com
dados existentes.

### 4. Importar ratings Elo iniciais

O primeiro comando valida e simula a importação sem escrever na base de dados.
Depois de rever o resultado, aplica a importação:

```powershell
npm run import:elo
npm run import:elo -- --apply
```

O modo `--apply` só cria equipas Elo em falta; não atualiza nem apaga ratings
existentes e não altera apostas.

### 5. Iniciar a aplicação

```powershell
npm run dev
```

Abre a URL local apresentada pelo Next.js. As páginas principais são `/odds`,
`/probability` e `/bankroll`. Para administrar a banca, inicia sessão em
`/login`.

## Comandos úteis

| Comando | Utilização |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Gera o Prisma Client e compila a aplicação |
| `npm start` | Inicia a aplicação já compilada |
| `npm run lint` | Executa ESLint |
| `npm run test:engine` | Testes do motor de apostas |
| `npm run test:elo` | Testes dos cálculos Elo |
| `npm run test:api-football` | Testes de integração e parsing API-Football |
| `npm run test:match-confidence` | Testes da confiança estimada |
| `npm run test:probability-tracking` | Testes da taxa de acerto |
| `npm run test:bankroll-api` | Testes das APIs da banca e autenticação |
| `npm run test:bankroll-import` | Testes do parser de importação |
| `npm run import:elo` | Simula a importação inicial de ratings |
| `npm run report:team-names` | Gera um relatório local de nomes de equipas |

Os testes que usam a base de dados requerem `DATABASE_URL` configurada.

## Configuração de produção

1. Configura uma base de dados PostgreSQL acessível pela aplicação.
2. Define as variáveis necessárias na plataforma de alojamento como variáveis
   **privadas do servidor**. Nunca uses o prefixo `NEXT_PUBLIC_` para segredos.
3. Configura `BANKROLL_ADMIN_PASSWORD` e `BANKROLL_SESSION_SECRET` para ativar
   as operações de escrita da banca.
4. Aplica o schema ao ambiente correto com `npx prisma db push` e gera o cliente
   Prisma durante o build.
5. Importa os ratings iniciais uma única vez, depois de rever a simulação.
6. Confirma que as variáveis `API_FOOTBALL_KEY` e `CRON_SECRET` estão definidas
   se quiseres ativar a sincronização diária Elo.

O [ficheiro `vercel.json`](./vercel.json) agenda
`/api/cron/elo-update` diariamente às 03:00 UTC. A execução depende da
plataforma e não deve ser assumida como pontual ao minuto. O endpoint requer
`CRON_SECRET`; não o exponhas ao browser nem partilhes o valor.

## Notas operacionais

### Página de odds

As odds são consultadas por competição e podem consumir quota do fornecedor
quando a cache de 30 minutos expira. Atualizar novamente dentro desse período
normalmente reutiliza a cache. Seleciona apenas as competições necessárias para
controlar o consumo da API.

### Banca e importação

- O saldo inicial de referência é **€500**.
- O ROI é calculado como lucro líquido dividido pelo total apostado.
- Apostas pendentes não entram no lucro, ROI nem resultados concluídos até serem
  resolvidas.
- A importação aceita `.xlsx` ou `.csv` até 10 MB. Usa a data na coluna A, tipo
  na coluna E, stake na coluna F e resultado líquido na coluna G.
- A lista de métodos personalizados e alguns filtros ocultos são guardados no
  armazenamento local do browser; não são sincronizados entre dispositivos.

### Auditoria de nomes de equipas

Para gerar um CSV local com os nomes existentes na cache de odds e no Elo, sem
chamar fornecedores nem alterar a base de dados:

```powershell
node --env-file=.env --import tsx scripts/report-team-name-matches.ts |
  Set-Content -Encoding utf8 "$env:TEMP\team-name-report.csv"
Invoke-Item "$env:TEMP\team-name-report.csv"
```

Os candidatos do relatório são sugestões de correspondência e não são aplicados
automaticamente.

### Corrigir datas importadas de 2024

O importer normaliza certas datas de 2024 para 2026. Para corrigir registos já
guardados, faz primeiro uma cópia de segurança e executa:

```powershell
npm run fix:bankroll-2024-dates
```

O script só altera datas de apostas que ainda estejam em 2024; preserva mês,
dia e hora UTC. Registos já corrigidos não são alterados numa nova execução.

## Aviso

As estimativas e estatísticas são ferramentas de análise, não garantias de
retorno financeiro. A qualidade dos resultados depende da disponibilidade,
atualidade e cobertura das fontes externas.
