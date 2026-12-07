---
name: design-board
description: Дизайн-доска уровня Claude Design в Antigravity с кросс-чатовой библиотекой знаний Design-Library: универсальные артефакты (сайты 1440+390, слайды 16:9, посты 4:5, Reels 9:16, UI-блоки), бренд-киты, проверенные UX-паттерны, инспектор Properties | Code | Tweaks, мобильные мокапы и чистый экспорт HTML/JPG.
---

# Design Board v2.3 + Knowledge Architecture (`Design-Library`)

`Design Board` объединяет интерактивный холст уровня **Claude Design** и прогрессивную архитектуру знаний (`Progressive Disclosure`), которая работает **в любом чате Antigravity** — как внутри кодового проекта, так и вообще без папки кода.

## 1. Progressive Disclosure (с чего всегда начинать)

Глобальная библиотека хранится в `~/Documents/Antigravity/Design-Library/`:
1. **Сначала вызови `list_library`** (или прочитай `~/Documents/Antigravity/Design-Library/INDEX.md` — ~60 строк). Никогда не читай все проекты и паттерны сразу.
2. **Точечно открой только нужные знания:**
   - Выбери подходящий бренд-кит в `kits/<slug>.md` (`akronim-editorial`, `dark-craft` и др.) — бери оттуда `:root` токены, шрифтовую пару и сетку `8 px`.
   - Если в макете нужна проверенная механика (например квиз в 3 шага с выводом в WhatsApp), прочитай готовый блок из `patterns/<slug>.html` и адаптируй под нишу.
   - Если продолжаешь проект — прочитай его `PROJECT.md` (обещание, страхи покупателя, таблица «Блок → Какую работу делает → Механика»).
3. **Где хранить доску:**
   - **Без папки кода** (быстрый макет До/После для холодного письма, слайд YouTube, пост Instagram, UI-блок): вызови `create_or_open_project({ title, slug, niche, preset })`. Проект создастся в `~/Documents/Antigravity/Design-Library/projects/<slug>/` прямо с `PROJECT.md`, `board.json` и `boards/*.html`.
   - **Внутри папки кода** (живой Vite/Next/Astro сайт): передавай `projectDir` репозитория в `open_board` / `upsert_variant` — данные доски лягут в `<projectDir>/.board/`, а сам проект автоматически появится в переключателе проектов `Design-Library`.
4. **Накопление опыта:** когда пользователь одобряет сильный новый стиль или конверсионный блок, сохрани его через `save_kit_or_pattern` — он сразу попадёт в `INDEX.md` для будущих чатов.

## 2. Универсальные форматы фреймов (`preset`)

При вызове `create_or_open_project` или `upsert_variant` выбирай точный формат:
- `'site'` *(по умолчанию)* — пара `1440 × 900` (Desktop) + `390 × 844` (Mobile) рядом + отдельный просмотр в титановых мокапах смартфонов (`/__db/mobile-preview/<variantId>`).
- `'slide-16x9'` — одиночный фрейм `1600 × 900` (презентации, обложки YouTube / Mechanics).
- `'social-4x5'` — одиночный фрейм `1080 × 1350` (посты и карусели Instagram).
- `'reels-9x16'` — одиночный фрейм `1080 × 1920` (Reels / Stories / Shorts).
- `'component'` — одиночный фрейм `800 × 600` (изолированный UI-виджет, карточка или игровой юнит).
- `'mobile-app'` — одиночный мобильный экран `390 × 844` (приложение, без десктопа рядом).
- `'youtube-16x9'` — одиночный фрейм `1280 × 720` (обложка YouTube).
- `'custom'` — свой размер: передай `width` и `height` (`240..3840 px`), например `1080 × 1080`.

## 3. Возможности холста и экспорта

- **Верхняя левая панель:** переключатель всех проектов `Design-Library` + `+ Новый проект`, меню страниц (`Main`, `Lab`, `Archive`), кнопка `+` для добавления нового макета любого формата, режимы `⊞ Все на столе` / `▢ Фокус`.
- **Верхняя правая панель:** `Play`, инспектор `Properties | Code | Tweaks`, меню **`Экспорт ▾`** (скачивание чистого самодостаточного `.html` без служебных атрибутов и снимков `.jpg` для отправки клиенту в WhatsApp/Telegram), масштаб и открытие на весь экран.
- **Нижний док (строгие контурные SVG 1.5 px, без эмодзи):** `V` (Выбор), `H` (Рука / Пробел), `T` (Текст в 1 клик), `N` (Заметка с ресайзом), `C` (Пин-комментарий) и `Чат`. Картинки-референсы вставляются прямо через `⌘V` или Drag & Drop и растягиваются за угол.

## 4. Инструменты MCP (`design-board_design-board`)

- `list_library()` — читает `INDEX.md`, список проектов, китов (`kits/`) и паттернов (`patterns/`).
- `create_or_open_project({ title, slug?, niche?, preset?, width?, height?, promise? })` — создаёт/открывает универсальный проект в `Design-Library/projects/<slug>/`.
- `save_kit_or_pattern({ kind, slug, title, niche?, summary, content })` — сохраняет бренд-кит или HTML-паттерн в библиотеку и обновляет `INDEX.md`.
- `open_board({ projectDir?, focusVariantId?, pageId? })` — открывает доску проекта и возвращает ссылку на полный экран.
- `upsert_variant({ variantId, title, preset?, width?, height?, projectDir?, pageId?, kind?, url?, htmlContent?, notes?, devices? })` — создаёт или обновляет макет.
- `list_variants_and_comments({ projectDir?, onlyOpenComments? })` — читает варианты, открытые пины `#1, #2...` и накопленные CSS/текстовые правки из `Properties` и `Tweaks`.
- `resolve_comments({ projectDir?, pinNumbers?, resolutions?, variantId?, clearAppliedOverrides?, refreshPreviews? })` — закрывает выполненные пины и переснимает превью. В `resolutions: [{ pin: 3, note: "Увеличил отступ до 24px" }]` передавай по одной короткой строке о том, что изменено, — она покажется на зелёном пине.
