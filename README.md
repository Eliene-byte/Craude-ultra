# Craude-ultra

Ferramentas locais em volta do Claude.

- **`Claude Rodízio`** — distribui as chamadas da API entre várias chaves, em round-robin, com cooldown automático e uma mini janela de controle no **tema escuro do Claude**.
- **`Cloudflare_WARP_2026.8.2115.0.msi`** — instalador do cliente Cloudflare WARP (Windows), guardado na raiz do repositório.

---

## Claude Rodízio

Um servidor local (sem dependências externas, só Node) que:

- expõe um **proxy compatível com a API de Mensagens** (`POST /v1/messages`) e alterna as chaves a cada chamada;
- coloca uma chave em **cooldown** quando ela devolve `429`/`5xx`, e a **aposenta** em `401`/`403`;
- faz **failover**: se a chave da vez falhar por limite, a requisição é repetida na próxima;
- oferece a **mini janela** (quadrada, 408 px, tema escuro do Claude) com o símbolo da marca, um toggle de pausar/ativar e o mostrador do rodízio.

### Rodar

```bash
npm start            # http://localhost:3000
npm run dev          # com --watch
```

Sem chaves configuradas o app entra em **modo demonstração**: quatro chaves fictícias giram de verdade, para você ver a janela funcionando antes de plugar as reais.

### Configurar chaves

Pela própria janela: **engrenagem → cole uma chave por linha → Salvar**. As chaves ficam em `keys.json` (fora do Git — veja `.gitignore`).

Formato aceito:

```
Principal = sk-ant-api03-...
Reserva   = sk-ant-api03-...
```

Ou apenas as chaves, uma por linha (o nome é gerado automaticamente).

Alternativas por ambiente:

```bash
ANTHROPIC_KEYS="sk-ant-1,sk-ant-2" npm start
ANTHROPIC_API_KEY="sk-ant-..." npm start
```

`keys.example.json` mostra o formato do arquivo.

### Usar o rodízio

Aponte qualquer cliente compatível para o proxy:

```bash
curl http://localhost:3000/v1/messages \
  -H 'content-type: application/json' \
  -d '{"model":"claude-sonnet-4-5","max_tokens":64,"messages":[{"role":"user","content":"oi"}]}'
```

A resposta traz o cabeçalho `x-rodizio-key` com o rótulo da chave usada. Para ver a distribuição:

```bash
npm run demo         # dispara 12 pedidos e mostra qual chave atendeu cada um
```

Ou defina `ANTHROPIC_BASE_URL` no SDK apontando para `http://localhost:3000`.

### API interna (usada pela janela)

| Rota | O que faz |
| --- | --- |
| `GET /api/state` | snapshot do rodízio (chaves, contadores, cooldowns) |
| `GET /api/events` | mesma informação por SSE, ao vivo |
| `POST /api/rotation` | `{ "enabled": true \| false }` — liga/pausa o rodízio |
| `POST /api/keys` | `{ "keys": "Rótulo = sk-ant-…\n…" }` — salva as chaves |
| `POST /api/reset` | zera contadores e cooldowns |
| `POST /v1/messages` | proxy real, com rodízio |
| `GET /health` | status simples |

Com o rodízio **pausado**, tudo vai para a primeira chave saudável — útil quando você quer concentrar o uso em uma chave só.

### Estrutura

```
public/               mini janela (HTML/CSS/JS puro)
  assets/             símbolo do Claude vetorizado (SVG)
server/index.js       rodízio + proxy + API + arquivos estáticos
scripts/demo.js       teste de distribuição
brand/                imagem original da marca, usada para vetorizar
keys.example.json     formato do keys.json
```

### Marca

O símbolo em `public/assets/claude-mark.svg` foi **vetorizado** a partir de `brand/claude-mark-source.png`
(contorno subpixel + simplificação + curvas quadráticas), então escala sem serrilhado em qualquer tamanho.
Ele é preenchido com `currentColor`: no tema escuro assume o terracota `#D97757` e, em estados desligados,
o cinza quente da paleta. `claude-mark-clay.svg` é a versão já colorida, usada como favicon.

Paleta do tema escuro (a mesma linguagem do Claude): fundo `#191918`, superfície `#262624`,
elevado `#30302E`, texto `#F2F0E9`, terracota `#D97757`.

### Limites conhecidos

- **Streaming (`"stream": true`) ainda não é suportado** — o proxy devolve um erro explicativo. O rodízio precisa ver o status antes de repassar o corpo.
- O rodízio é em memória: reiniciar o servidor zera contadores e cooldowns (as chaves salvas permanecem).
- Qualquer pessoa com acesso à porta pode usar suas chaves. Escute em `0.0.0.0` só na sua rede de confiança (`HOST=127.0.0.1` para uso estritamente local).
- O servidor não implementa autenticação própria; não exponha na internet.
