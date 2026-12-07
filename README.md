# Design Board `v2.6`

Spatial **1440 + 390 px** design canvas, live `Properties | Code | Tweaks` inspector, 8-format Retina `PNG 2x` export, and numbered pin review — built as an MCP App inside **Antigravity IDE**.

[![Interactive Case Study](https://img.shields.io/badge/Interactive_Case_Study-plugins--case.pages.dev-0b1224?style=flat-square&logo=cloudflarepages&logoColor=8fbcff)](https://plugins-case.pages.dev)
[![Akronim Studio](https://img.shields.io/badge/Akronim_Studio-akronim--studio.pages.dev-0b1224?style=flat-square)](https://akronim-studio.pages.dev)
[![License: MIT](https://img.shields.io/badge/License-MIT-0b1224?style=flat-square)](./LICENSE)

![Design Board live inspector and 1440 + 390 frames](./docs/preview.webp)

---

## Why it exists

AI coding agents write UI blind — you only discover broken mobile wraps, spacing drift, or weak hierarchy after opening a browser tab. **Design Board** gives the agent a live spatial desk right beside the code:

- **0 → 1 zero-lag canvas (`60 FPS`):** Idle artboards sleep as lightweight JPEG previews (`0` background iframes). Click any artboard to wake only that one live; pan and zoom stay smooth on GPU `transform`.
- **1440 + 390 side by side:** Every layout variant renders Desktop (`1440`) and Mobile (`390`) together so responsive wraps are verified immediately.
- **Direct manipulation + `Properties | Code | Tweaks`:** Click any element on the board, tweak typography/colors/spacing visually or jump straight to code with unified `⌘Z` undo.
- **Numbered review pins (`#1`, `#2`, `#3`):** Drop pins directly on broken elements and send structured coordinates + comments straight back to the AI agent via MCP.
- **8 formats & Retina `PNG 2x` export:** Websites (`1440 + 390`), 16:9 slides, 4:5 posts, 9:16 Reels, mobile apps, YouTube covers, UI components, and batch ZIP export.
- **Cross-chat `Design-Library`:** Save approved brand kits and UX patterns (`save_kit_or_pattern`) so every new chat starts with your real design tokens instead of generic AI defaults.

![Design Board multi-variant overview](./docs/overview.webp)

---

## Quick Install (Antigravity IDE)

Prebuilt `dist/` bundles are included, so you can install with **one command**:

```bash
git clone https://github.com/akronimstudio69-byte/design-board.git ~/.gemini/config/plugins/design-board
```

Restart **Antigravity** (or reload plugins in the Plugins Manager), then ask your agent:

> *"Open Design Board for this project and show 1440 + 390 variants side by side."*

### Manual MCP Server Config (any MCP client)

```json
{
  "mcpServers": {
    "design-board": {
      "command": "node",
      "args": [
        "/path/to/design-board/dist/server.mjs",
        "--data_dir=/path/to/design-board-data",
        "--version=2.6.0"
      ]
    }
  }
}
```

### Build from Source

Requires **Node.js 20+**:

```bash
npm install
npm run build
```

---

## MCP Tools (`7`)

| Tool | Purpose |
| :--- | :--- |
| `list_library` | Read saved cross-chat brand kits & UX patterns (`INDEX.md`) |
| `create_or_open_project` | Initialize or open `.board/` manifest for a project |
| `save_kit_or_pattern` | Persist approved design tokens or reusable UI patterns |
| `open_board` | Launch the interactive canvas UI (`http://127.0.0.1:4580`) |
| `upsert_variant` | Mount or update a variant (`html` or `url` mode, Desktop + Mobile) |
| `list_variants_and_comments` | Fetch active variants, inspector edits, and numbered pins |
| `resolve_comments` | Mark pins resolved after applying fixes in code |

---

## По-русски

**Design Board** — живой холст макетов `1440 + 390 px` внутри редактора Antigravity с инспектором `Properties | Code | Tweaks`, экспортом `PNG 2x` в 8 форматах, пронумерованными пинами для ИИ-агента и кросс-чатовой библиотекой токенов `Design-Library`.

**Установка за 1 команду:**
```bash
git clone https://github.com/akronimstudio69-byte/design-board.git ~/.gemini/config/plugins/design-board
```

Интерактивный разбор и живое демо: **[plugins-case.pages.dev/?lang=ru](https://plugins-case.pages.dev/?lang=ru)** · Сделано в **[Akronim Studio](https://akronim-studio.pages.dev)**.
