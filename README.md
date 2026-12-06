# claude-wallpapers

Fondos animados para la app de escritorio de Claude (pestaña Code): un paisaje en SVG detrás del chat, con nubes y luz en movimiento, y los colores de la app ajustados a cada fondo.

> Plugin no oficial. No está afiliado a Anthropic.

## Qué trae

- **Plugin** (`.claude-plugin/`, `hooks/`): registra los comandos `/paisaje` y `/paisajes` y un panel lateral para elegir el fondo.
- **Una escena de ejemplo**, `cielo`, original y libre de usar.
- **Herramientas** (`herramientas/`): scripts en Python para convertir tus propias imágenes en escenas SVG animadas, y una guía (`herramientas/GUIA.md`).

## Instalación

1. Clona el repo:
   ```
   git clone https://github.com/AxelDGG/claude-wallpapers.git
   ```
2. Carga la carpeta como plugin. Por ejemplo, en `~/.claude/settings.json`:
   ```json
   { "env": { "CLAUDE_CODE_PLUGIN_DIRS": "C:\\ruta\\a\\claude-wallpapers" } }
   ```
3. Abre una sesión nueva en la app de escritorio.

## Uso

| Comando | Qué hace |
|---|---|
| `/paisajes` | Abre el panel para elegir fondo |
| `/paisaje list` | Lista los fondos |
| `/paisaje <nombre>` | Pone un fondo |
| `/paisaje aleatorio` / `siguiente` | Cambia de fondo |
| `/paisaje global` / `chat` | Aplica la elección a todos los chats o solo a este |
| `/paisaje seguir` | Este chat vuelve al fondo global |
| `/paisaje off` | Quita el fondo |

## Crear tus propios fondos

1. Pon tu imagen y su `meta.json` en `lote/<grupo>-<NN>/` (mira `herramientas/lote-meta-ejemplo.json`).
2. Vectorízala siguiendo `herramientas/GUIA.md` (necesitas Python con `pillow`, `vtracer` y `opencv-python-headless`).
3. Ejecuta `python herramientas/integrar.py`: copia las escenas a `hooks/scenes/lote/` y regenera `hooks/lote.ts`.
4. Agrega el nombre del grupo a `ANIMES` en `hooks/register.tsx`.

Las carpetas `lote/` y `hooks/scenes/lote/` no se suben a git. Usa imágenes tuyas o con licencia que permita adaptarlas; las escenas hechas con arte de otras personas son solo para uso personal.

## Reglas de una escena

- SVG puro: sin `<image>`, `data:`, `href` ni fuentes.
- Máximo ~105,000 caracteres.
- Animación lenta con CSS, y una pose quieta para quien usa movimiento reducido.
