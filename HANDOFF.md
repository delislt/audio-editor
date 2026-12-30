# HANDOFF

Estado do projeto em 30/12/2026, até o commit `08c0c08`. Tudo está na `main` e publicado.

- Site: https://delislt.github.io/audio-editor/
- Editor: https://delislt.github.io/audio-editor/painel/
- Antes de mexer no código, leia `AGENTS.md` (regras e mapa dos arquivos) e `README.md` (recursos, arquitetura e limites).

## 1. Objetivo

Transformar o Audio Editor em um editor com dois ambientes, sem perder a identidade visual (Liquid Glass, paleta, luzes de fundo, tipografia e temas):

- **Modo simples:** o editor de antes, uma música por vez. Só melhorias de desempenho, estabilidade e uso no celular, sem mudar radicalmente o layout.
- **Modo estúdio:** editor multipista com linha do tempo, mixer, efeitos, automação, gravação e projetos. A mudança estrutural fica só aqui.

Regras que valem sempre:

- Site estático no GitHub Pages, sem servidor e sem etapa de build. Nenhum áudio sai do aparelho, e a IA roda localmente.
- Commit direto na `main`. **Não abrir pull request.**
- O endereço do editor continua `/painel/`.
- Idioma detectado pelo navegador, com inglês como reserva. Todo texto novo precisa de tradução em `locales/`.
- A landing page fica sempre no visual completo.
- Sem botões, modelos ou medições falsos.

## 2. O que já foi feito

### Modo estúdio
- Faixas, clipes não destrutivos, corte, fades, crossfade, encaixe, marcadores, repetição, minimapa, desfazer e refazer.
- Mixer com medidores, LUFS, envios, bus, grupos e limitador do master.
- Efeitos por clipe, faixa, bus e master. Os 25 presets funcionam aqui, e dá para salvar cadeias.
- Automação, análise de áudio, editor de clipe e remoção de silêncio.
- Gravação em faixa com ajuste de atraso, congelar, renderizar e juntar clipes.
- IA: separação em faixas sincronizadas e remoção de ruído.
- Projetos salvos no navegador e em arquivo `.aepj`.
- Exportação de projeto, trecho, faixas e clipes em WAV, MP3, FLAC, M4A e MP4.

### Modo simples e site
- Barra de ferramentas embaixo no celular, com botão de tocar.
- O player não é redesenhado quando está fora da tela.
- Primeira visita com idioma, ambiente e desempenho. Gerenciador de modelos de IA e diagnóstico nas Configurações.
- Uso sem internet depois da primeira visita.
- Landing page com os dois ambientes. Links `#mode=simple` e `#mode=studio`.

### Correções pedidas depois da reformulação
- **Tom no estúdio:** muda na hora com um efeito rápido, e a versão fina entra depois. Só o último valor é processado.
- **Nome do projeto:** Enter salva. O nome também pode ser editado no Inspetor, com o Master selecionado.
- **Rack de efeitos:** barra horizontal, e cada cartão rola sozinho.
- **Tela vazia:** os textos não se sobrepõem ao apagar as faixas.
- **Modo desempenho:** cores sólidas, sem camadas do Liquid Glass.
- **Shift ao arrastar uma barra:** movimento dez vezes mais fino, nos dois modos.
- **Fundo no celular:** passa da tela em cima e embaixo (falta confirmar, ver seção 4).

## 3. Arquivos modificados

Comparado com `beb6287`, a versão anterior à reformulação: 52 arquivos.

### Novos

| Arquivo | Função |
| --- | --- |
| `studio/model.js` | Dados do projeto e todas as edições, sem áudio |
| `studio/dsp.js`, `studio/dsp-worker.js` | Tom, duração, reamostragem e análises fora da página |
| `studio/fx.js`, `studio/worklets.js` | Efeitos, medidores e gravador |
| `studio/engine.js` | Reprodução e renderização com o mesmo grafo (`Mix`) |
| `studio/assets.js` | Áudio decodificado e versões com outro tom ou duração |
| `studio/store.js`, `studio/zip.js` | Projetos no navegador, `.aepj` e ZIP |
| `studio/ui.js`, `studio/icons.js`, `studio/studio.css` | Componentes, ícones e estilo |
| `studio/timeline.js`, `studio/panels.js` | Linha do tempo e painéis |
| `studio/export.js`, `studio/studio.js` | Exportação e o aplicativo com os comandos |
| `locales/pt-BR.studio.js` | Traduções usadas só no estúdio |
| `fine-drag.js` | Controle fino com Shift |
| `sw.js`, `offline.js` | Uso sem internet |
| `tests/studio-model`, `studio-dsp`, `studio-assets`, `studio-app`, `offline`, `fine-drag` (`.test.js`) | Testes novos |

### Alterados

- **Editor:** `painel/index.html`, `script.js`, `styles.css`, `settings.js`, `tour.js`, `device.js`, `loader.js`, `icons.js`
- **Áudio e exportação:** `audio-engine.js`, `export-engine.js`, `encode-worker.js`, `limiter-worklet.js`
- **IA:** `ai-tools.js`, `ai-worker.js`
- **Idiomas:** `i18n.js`, `locales/pt-BR.js`
- **Landing page:** `index.html`, `landing.css`, `landing.js`
- **Testes e documentação:** `tests/export`, `i18n`, `limiter`, `static-integration` (`.test.js`), `package.json`, `README.md`, `AGENTS.md`

## 4. Erros pendentes

Não há falha conhecida nos testes: 127 passam e `npm run check` passa.

### Falta confirmar
- **Fundo cortado no fim da página, no celular.** A correção está no ar, mas o corte não foi reproduzido no simulador. A causa (barra de endereço que se esconde) é uma hipótese.

### Ainda não testado
- Celular de verdade, com toque, gravação e pouca memória.
- Firefox. Os testes foram no Chrome e no WebKitGTK, que é próximo do Safari, mas não é o Safari do iPhone.
- Mel-Band RoFormer com o modelo real e placa de vídeo. Só rodou com um modelo reduzido.
- O atraso padrão da gravação com microfone real.

### Limites conhecidos
- O navegador pode apagar projetos salvos. O `.aepj` é a cópia segura.
- Durante alguns segundos após mudar o tom, o som usa o efeito rápido, de qualidade menor.
- Com o compressor, um preset pode soar até cerca de 3 dB diferente nos graves entre os dois modos.
- Shift não vale para os pontos do equalizador e da automação.
- Um bus não pode alimentar outro bus. Não há MIDI nem VST.
- O Modo simples usa cerca de 2 a 3% mais memória do que antes da reformulação.

## 5. Próximos passos

1. **Confirmar o fundo no celular.** Abrir a landing page e o editor, recarregar e rolar até o fim. Se ainda cortar, anotar aparelho, navegador e print, e revisar `.ambient` em `styles.css` e `.lava` em `landing.css`.
2. **Testar o RoFormer no PC com a RX 6600.** Configurações > Gerenciar modelos > baixar o Mel-Band RoFormer. Separar uma música curta e conferir tempo, memória e resultado. Se falhar, abrir Configurações > Diagnóstico > Copiar relatório.
3. **Testar no Firefox e em um celular real:** importar, tocar, mudar o tom, gravar, exportar em MP3 e reabrir o projeto.
4. **Decidir a próxima IA.** Nada foi iniciado e a escolha está em aberto. A recomendação é o Whisper:
   1. Escolher um modelo com tempo por palavra e fixar versão e SHA-256 em `ai-models.js`.
   2. Rodar no `ai-worker.js`, com WebGPU e WebAssembly como reserva.
   3. Mostrar a transcrição com palavras clicáveis.
   4. Adicionar o corte pelo texto e a legenda no vídeo MP4.
   5. Traduzir os textos, criar testes e atualizar a documentação.
   - Depois: Basic Pitch, que gera um arquivo `.mid`. O Dereverb usa licença GPL-3.0, então a licença precisa ser resolvida antes.
5. **Opcional:** levar o Shift para os pontos do equalizador e da automação, em `studio/panels.js`.

### Como verificar e publicar qualquer mudança

1. Rodar o site local e testar no navegador:

   ```sh
   python3 -m http.server 4173
   ```

2. Aumentar o `?v=` de cada arquivo alterado em **todos** os lugares que o chamam. O `sw.js` guarda arquivos versionados, então sem isso o visitante continua com a versão antiga.
   - Arquivos em `studio/`: aumentar `STUDIO_VERSION` em `loader.js` e a versão de `dsp.js` em `studio/dsp-worker.js`.
   - Workers, worklets e traduções: atualizar também a lista `INSIDE` em `loader.js`.
3. Rodar as verificações:

   ```sh
   npm test
   npm run check
   ```

4. Fazer commit e push direto na `main`, esperar a publicação e conferir no site.
