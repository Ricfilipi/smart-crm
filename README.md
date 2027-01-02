<div align="center">

# ✦ Smart CRM Studio

[![Abrir a demo online](https://img.shields.io/badge/%E2%96%B6%20Abrir%20a%20demo%20online-clique%20aqui-2ea44f?style=for-the-badge)](https://ricfilipi.github.io/smart-crm/)

<!-- real-dashboard-screenshot:start -->
![Smart CRM Studio — funil de vendas](docs/dashboard.png)

Interface real — dados fictícios de demonstração, capturados da aplicação em execução.
<!-- real-dashboard-screenshot:end -->

**CRM comercial inteligente • Full-stack portfolio project**

![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-persistence-003B57?logo=sqlite&logoColor=white)
![License MIT](https://img.shields.io/badge/license-MIT-5756db)
![Tests](https://img.shields.io/badge/tested-7%20integration%20tests-159873)

[▶ Demo online / Live demo](https://ricfilipi.github.io/smart-crm/) · [Português](#português) · [English](#english)

</div>

---

## Português

**Smart CRM Studio** demonstra uma solução comercial de ponta a ponta: organização de contatos, gerenciamento de oportunidades, tarefas, histórico de relacionamento e recomendações de próxima ação assistidas por regras ou por inteligência artificial externa opcional.

É um projeto independente de portfólio com dados fictícios; o servidor completo roda localmente e não envia mensagens nem executa ações em nome de clientes.

### Demonstração online

Abra **[a demo interativa](https://ricfilipi.github.io/smart-crm/)** no navegador. A versão pública oferece funil, contatos, tarefas, interações e o assistente de regras locais. As alterações ficam apenas no armazenamento local do visitante (`localStorage`), sem banco compartilhado. Não há chamadas à IA externa, credenciais ou backend na demo; não insira dados pessoais reais. Execute o projeto localmente para usar SQLite e configurar a integração de IA opcional. A demo é servida por GitHub Pages a partir de `docs/`.

### Funcionalidades

- **Funil de vendas:** Kanban com seis etapas, atualização por arrastar e soltar ou seletor acessível, busca e filtro por etapa.
- **Dashboard:** valor do pipeline ativo, receita ganha, conversão entre negócios encerrados e tarefas pendentes/com atraso.
- **Contatos:** criação, consulta, edição e exclusão; empresa, canal de aquisição, telefone e e-mail.
- **Tarefas:** associação a oportunidades, prazo, status, indicadores e filtros.
- **Interações:** histórico manual de e-mail, ligação, reunião, WhatsApp e outros canais.
- **Assistente:** sugestão explicável baseada em etapa comercial e tarefas; **IA generativa real opcional** com OpenAI no servidor, após uma prévia e consentimento explícito.
- **Persistência:** banco SQLite local, dados de demonstração inicializados apenas uma vez, chaves estrangeiras e exclusões em cascata.
- **Interface:** responsiva, sem bibliotecas de frontend, recursos externos ou dependências de runtime.

### Executar localmente

Requisitos: Node.js 24 ou superior. A API SQLite nativa do Node é usada diretamente.

```bash
# Clone o repositório e entre na pasta do projeto.
npm start
# http://127.0.0.1:3002
```

Não é necessário executar `npm install` para usar o aplicativo. O banco é criado em `data/crm.sqlite`, ignorado pelo Git. A porta e o caminho podem ser alterados com `PORT` e `CRM_DB_PATH`. Para recomeçar um ambiente de demonstração, encerre o servidor e faça backup/renomeie o arquivo do banco; o próximo início criará um novo banco com dados fictícios.

### IA externa (opcional)

O modo padrão é o **assistente local**, que gera recomendações determinísticas sem rede. Ele não é anunciado como um LLM.

Para ativar o modo generativo:

1. Obtenha uma chave de API OpenAI na sua própria conta, com um modelo disponível para Chat Completions.
2. Copie `.env.example` para `.env` e preencha **`OPENAI_API_KEY`** e **`OPENAI_MODEL`**. Nunca publique a chave.
3. Execute:

```bash
node --env-file=.env server.js
```

4. No Assistente IA, escolha uma oportunidade, revise o JSON de prévia e marque o consentimento. O botão IA externa realiza uma chamada HTTPS para a API. O contexto padrão contém etapa, valor, datas, contagem de tarefas e último canal de contato; nomes, e-mails e telefones não são enviados por padrão. Observações e resumo da interação exigem uma opção adicional — revise o texto, pois ele pode conter informações pessoais. A prévia gera um hash para detectar mudanças antes do envio.
5. Se a API não responder adequadamente, o sistema sinaliza o erro e utiliza **fallback local identificado**. Resultados são rascunhos e devem ser revisados; não há envio automático de mensagens. O uso da API pode gerar cobranças conforme a conta do usuário.

A chave e o modelo ficam no servidor. Este repositório não inclui credenciais e não testa uma API ao vivo; o teste automatizado injeta um provedor simulado.

### Arquitetura

```
Browser (HTML + CSS + ES modules)
       │ JSON / HTTP
       ▼
server.js (Node HTTP · roteamento · validação · cabeçalhos)
       │
       ├── src/crm.js ── SQLite
       │                contacts ── deals ── tasks
       │                    └──────── interactions
       └── src/assistant.js
             ├── regras locais
             └── OpenAI (opcional, opt-in explícito)
```

- `GET /api/snapshot`: registros e estado geral do workspace.
- `GET /api/{contacts|deals|tasks|interactions}`: listar; `GET /api/{recurso}/{id}`: consultar.
- `POST /api/{recurso}`: criar; `PATCH /api/{recurso}/{id}`: alterar; `DELETE /api/{recurso}/{id}`: excluir.
- `POST /api/assistant/preview`: prévia do contexto (não chama provedor).
- `POST /api/assistant`: recomendação local ou IA externa, quando há consentimento e token de prévia válido, de uso único e com expiração após 10 minutos.

O backend valida campos, estados, valores e datas, usa parâmetros SQL, rejeita Host não-loopback e escrita entre origens como defesa contra DNS rebinding, e envia cabeçalhos CSP. O servidor expõe somente assets conhecidos, não arquivos secretos.

### Testes

```bash
npm run check
npm test
```

O conjunto automatizado inclui testes do adaptador da demo online (CRUD, persistência e bloqueio de IA externa) e cobre CRUD, validações, integridade referencial, persistência, prévia sem identificação, ausência de chamada externa sem autorização, integração externa simulada, stale preview, bloqueio de reuso concorrente do token de consentimento, fallback e o ponto de entrada HTTP.

Um teste de navegador opcional está em `test/smoke.browser.cjs` (requer Playwright e Chromium local; veja [docs/TESTING.md](docs/TESTING.md)). Ele testa navegação, pesquisa, formulários, troca de etapas, fluxo do assistente, persistência, viewport mobile e screenshots.

### Limitações e próximos passos

- Demonstração de usuário único, sem autenticação ou autorização multiusuário. **Não expor à internet nem usar com dados pessoais reais.**
- Interações são registradas manualmente; não há integração com e-mail, WhatsApp ou envio de campanhas.
- Não possui importação em massa, multiempresa, histórico de auditoria ou backups automáticos.
- IA externa requer configuração no servidor, acesso à API e revisão humana; não substitui decisões de negócio.
- Próximas evoluções: autenticação e RBAC, isolamento por workspace, exportação segura, integração autorizada de canais, testes E2E em CI e telemetria.

### Licença

MIT. Consulte [LICENSE](LICENSE).

---

## English

**Smart CRM Studio** is an independently developed portfolio application showcasing a complete local CRM workflow: contacts, pipeline management, tasks, interaction history and next-step recommendations with a transparent rule-based assistant and optional real generative AI.

**[Open the interactive live demo](https://ricfilipi.github.io/smart-crm/)**. This browser-only version stores fictional demo records locally in the visitor's browser and supports the pipeline, contacts, tasks, interactions, and the rule-based assistant. It does not use a server, shared database or external AI. Do not enter real personal data. Run the server below for SQLite and optional AI.

**Run locally:** Node.js 24+, then `npm start`. Open `http://127.0.0.1:3002`. No runtime dependencies or npm install required. Demo records are fictional, created once, and stored in the local SQLite database under `data/`.

### Features

- Six-stage Kanban sales pipeline with drag/drop and an accessible stage selector; search and stage filters.
- Sales dashboard: open pipeline, won value, closed-deal conversion rate and pending/overdue tasks.
- Persistent contact, deal, task and interaction CRUD with foreign keys and parameterized SQL.
- Mobile-friendly interface.
- Rule-based local recommendations; optional OpenAI-backed assistant with an explicit data preview and per-request consent. Suggestions are drafts, not sent communications.

### Optional AI configuration

Copy `.env.example` to `.env`, set your own `OPENAI_API_KEY` and a supported `OPENAI_MODEL`, then run `node --env-file=.env server.js`. Review and approve the context in the assistant. No provider is called in local mode; contact names, e-mails and phone numbers are omitted by default, and free-text notes require a separate choice. The server detects changes to the preview, issues a one-use consent token that expires after ten minutes, and failed provider responses return an explicitly labeled rule-based fallback. External calls may incur account charges. Never commit your key.

### Technical design & verification

Node's native HTTP and SQLite APIs, modern browser ES modules, HTML/CSS. Server-side validation and SQL parameters; known static assets only; CSP, loopback Host allowlist and origin checks. Run `npm run check` and `npm test`. The integration suite verifies CRUD, relational integrity, persistence, server entry point and AI consent/fallback using a mocked provider. Optional browser smoke test documented in [docs/TESTING.md](docs/TESTING.md).

**Not production-ready:** single-user local demo without accounts or role-based access, no live messaging integrations, no production backend hosting or backup automation. Do not use real personal data or publicly expose the server without access-control and security improvements. External AI is not live-tested; its request/response path is covered by mocks.

Licensed under MIT.
