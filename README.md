# Craude Ultra Farm

Ferramentas locais em volta do Claude.

- **`Craude Ultra Farm`** — distribui as chamadas da API entre várias chaves, em round-robin, com cooldown
  automático, dentro de uma mini janela quadrada no tema escuro do Claude.
- **`Cloudflare_WARP_2026.8.2115.0.msi`** — instalador do cliente Cloudflare WARP (Windows), guardado na raiz
  do repositório e servido para a tela de boot.

---

## Rodízio

Um servidor local (Node puro, sem dependências) que:

- expõe um **proxy compatível com a API de Mensagens** (`POST /v1/messages`) e alterna as chaves a cada chamada;
- coloca uma chave em **cooldown** em `429`/`5xx` e a **aposenta** em `401`/`403`;
- faz **failover**: se a chave da vez estourar o limite, a requisição é repetida na próxima;
- mostra tudo numa **mini janela** (408 px, quadrada) com a marca **CRAUDE ULTRA FARM**, o mostrador do rodízio,
  o toggle de pausar/ativar e a chuva de ícones no fundo.

### Rodar

```bash
npm start            # http://localhost:3000
npm run dev          # com --watch
```

Sem chaves configuradas o app entra em **modo demonstração** com quatro chaves fictícias — o rodízio gira
de verdade, para você ver a janela funcionando antes de plugar as reais.

### Configurar chaves

A janela não tem tela de configuração: as chaves entram por arquivo ou por ambiente.

**Arquivo** — crie `keys.json` na raiz (já está no `.gitignore`):

```json
{
  "keys": [
    { "label": "Principal", "key": "sk-ant-api03-..." },
    { "label": "Reserva", "key": "sk-ant-api03-..." }
  ]
}
```

**Ambiente**:

```bash
ANTHROPIC_KEYS="sk-ant-1,sk-ant-2" npm start
ANTHROPIC_API_KEY="sk-ant-..." npm start
```

`keys.example.json` mostra o formato. Também dá para gravar pela API, sem interface:

```bash
curl localhost:3000/api/keys -H 'content-type: application/json' \
  -d '{"keys":"Principal = sk-ant-...\nReserva = sk-ant-..."}'
```

### Usar o rodízio

```bash
curl http://localhost:3000/v1/messages \
  -H 'content-type: application/json' \
  -d '{"model":"claude-sonnet-4-5","max_tokens":64,"messages":[{"role":"user","content":"oi"}]}'
```

A resposta traz `x-rodizio-key` com o rótulo da chave usada. Para ver a distribuição:

```bash
npm run demo          # 12 pedidos, mostrando qual chave atendeu cada um
```

Ou aponte o SDK para `http://localhost:3000` via `ANTHROPIC_BASE_URL`.

## A tela de verificação e instalação

Uma tela de entrada no **mesmo estilo da janela do farm** — o mesmo cartão quadrado de 408 px, o mesmo fundo em
gradiente, a mesma chapa creme (agora com a marca do Claude) e a mesma tipografia — só que dedicada a conferir e
instalar o Cloudflare. Ela faz duas coisas:

1. **Verifica se o cliente Cloudflare já foi baixado** neste navegador (memória de 30 dias em
   `localStorage['craude:cloudflare']`). Se já foi, passa reto para a janela do farm — sem barra, sem download.
2. **Se não tiver, baixa** o `Cloudflare_WARP_2026.8.2115.0.msi` que está no repositório, em streaming, com a
   **barra**: a parte baixada fica no **tom do Claude** com **listrinhas verticais** correndo, a ponta é uma
   **bolinha creme com a marca**, a **porcentagem** viaja logo acima dela e a **luz cresce** até o fim
   (`--p` / `--glow`, atualizados a cada bloco lido). Em 100% as listras aceleram, uma luz varre o trilho e a
   bolinha pulsa enquanto o arquivo é conferido contra o `content-length`.

Aí a **janela do Craude Ultra Farm aparece por cima da tela do Cloudflare**, exatamente no mesmo lugar (mesmo
cartão, mesmo tamanho, mesmo fundo) — e a tela de baixo é descartada em seguida. Nada desliza e **não existe
rolagem**: as duas telas são camadas do tamanho da janela (`position: fixed`, `body` sem `overflow`).

**O layout não se mexe em momento nenhum.** O espaço da barra já está reservado no cartão desde o começo: quando o
download começa, a barra simplesmente aparece ali, sem empurrar a chapa, o título nem o texto de status para
cima ou para baixo. O aviso de erro também não muda o layout (o `tentar de novo` fica ancorado no rodapé do
cartão).

Se falhar (rede, bytes divergentes ou MSI ausente), a barra sai, o texto fica em vermelho e aparece um
**tentar de novo** — o farm só abre depois de um download inteiro e conferido.

O servidor entrega `index.html`, `styles.css` e `app.js` com **`cache-control: no-store`** e injeta
`?v=<mtime>` nas tags do HTML — recarregar a página sempre traz a versão que está no disco, sem cache antigo
prendendo a tela.

Para ver a tela de novo depois do primeiro acesso:

```js
localStorage.removeItem('craude:cloudflare')
```

## App de desktop (.exe)

O mesmo servidor + a mesma janela, agora dentro de um executável do Windows — sem barra de navegador, sem
aba, sem `localhost` na barra de endereço.

```bash
npm install         # electron + electron-builder (só na primeira vez)
npm run app         # abre como app de desktop (qualquer sistema, para testar)

npm run build:win   # gera os .exe em dist/ (rodando no Windows)
```

O build gera dois arquivos:

| arquivo | o que é |
| --- | --- |
| `dist/Craude-Ultra-Farm-<versão>-portable.exe` | um único `.exe` portátil, sem instalar nada |
| `dist/Craude-Ultra-Farm-<versão>-setup.exe` | instalador (escolhe a pasta, cria atalho) |

Sem Windows à mão? O workflow **`.github/workflows/windows-exe.yml`** empacota em `windows-latest` a cada push e
anexa os dois `.exe` em **[Releases](https://github.com/Eliene-byte/Craude-ultra/releases)** (também ficam como
artifact da execução, na aba **Actions**). Baixar de lá é o caminho mais curto: nenhum build na sua máquina.

**O que muda no desktop**

- janela **460×540 sem moldura**, fundo transparente, o cartão flutua no meio; arrastar pelo cartão move a janela;
- `Esc` ou o **×** no canto fecham o app;
- o servidor sobe numa porta livre em `127.0.0.1` (nada exposto na rede);
- **a verificação do Cloudflare passa a ser real da máquina**: o processo principal procura o
  `warp-svc.exe` em `C:\Program Files\Cloudflare\Cloudflare WARP` (e nos outros caminhos padrão). Se o cliente
  já estiver instalado, a tela do Cloudflare nem aparece — o farm abre direto;
- as chaves ficam em `%APPDATA%\Craude Ultra Farm\keys.json` (a pasta do programa é somente leitura);
- a integridade do download agora é **sha256**: o servidor calcula o hash do `.msi` em disco (cacheado por
  mtime) em `/api/boot`, o app calcula o hash do que chegou e só libera o farm se os dois baterem.

## Marca

- **Símbolo** (`public/assets/claude-mark.svg`) — o PNG enviado foi vetorizado por contorno subpixel,
  simplificação e curvas quadráticas. Preenchido com `currentColor`, escala sem serrilhado.
- **Wordmark** — "CRAUDE / ULTRA FARM" desenhado como alfabeto geométrico monolinear, com a diagonal terracota no lugar
  do espaço, na mesma linguagem do wordmark da Anthropic. Três variantes, todas geradas por `brand/wordmark.py`
  (ajuste `W`, `GAP` ou os desenhos das letras e rode o script de novo):
  - `craude-ultra-farm-black.svg` — **a usada no app** (letras pretas `#141413` sobre a chapa creme);
  - `craude-ultra-black.svg` — sem o sufixo FARM, mesma chapa;
  - `craude-ultra.svg` — letras creme, para fundos escuros;
  - `craude-ultra-mono.svg` — versão de uma cor só;
  - `craude-ultra-farm.svg` — letras creme com FARM, para fundos escuros.
- `brand/claude-mark-source.png` guarda a imagem original usada para vetorizar.

## Interface

- **Rodízio ativo** — tudo colorido: creme, terracota, brilho na borda, brilho pulsando atrás da marca no
  mostrador, shimmer na chave da vez. O cabeçalho é só a marca — sem legenda, sem chip de modo.
- **Rodízio pausado** — o cartão inteiro fica **sem cor** (`grayscale`), inclusive as logos; o brilho apaga e a
  chuva de ícones fica cinza. Tudo volta com transição ao religar.
- **Chuva de fundo** — um único `<canvas>` desenhando de 6 a 16 estrelas por frame (sem DOM extra), pausada
  quando a aba está oculta e desligada para quem usa `prefers-reduced-motion`.
- Micro-interações: ripple no toggle, mola no botão, agulha do mostrador, pulso do núcleo a cada requisição,
  linhas entrando em cascata e shimmer varrendo a chave ativa.

## API interna

| Rota | O que faz |
| --- | --- |
| `GET /api/state` | snapshot do rodízio (chaves, contadores, cooldowns) |
| `GET /api/events` | mesma informação por SSE, ao vivo |
| `GET /api/boot` | dados do instalador que a tela de boot baixa |
| `GET /installers/cloudflare-warp.msi` | o MSI em streaming (com `content-length`) |
| `POST /api/rotation` | `{ "enabled": true \| false }` — liga/pausa o rodízio |
| `POST /api/keys` | `{ "keys": "Rótulo = sk-ant-…\n…" }` — salva as chaves |
| `POST /api/reset` | zera contadores e cooldowns |
| `POST /v1/messages` | proxy real, com rodízio |
| `GET /health` | status simples |

Com o rodízio **pausado**, tudo vai para a primeira chave saudável.

## Estrutura

```
public/               mini janela (HTML/CSS/JS puro)
  assets/             símbolo vetorizado e wordmark
server/index.js       rodízio + proxy + API + instalador + estáticos
scripts/demo.js       teste de distribuição
brand/                imagem original + gerador do wordmark
keys.example.json     formato do keys.json
```

## Limites conhecidos

- **Streaming (`"stream": true`) ainda não é suportado** — o proxy devolve um erro explicativo.
- Contadores e cooldowns são em memória (as chaves salvas permanecem).
- Qualquer pessoa com acesso à porta usa suas chaves: escute em `0.0.0.0` só na sua rede de confiança
  (`HOST=127.0.0.1` para uso estritamente local). Não exponha na internet.
