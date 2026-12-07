export function buildMobileMockupShowcaseHtml(opts: {
  variantId: string;
  title: string;
  targetUrl: string;
  boardUrl: string;
}): string {
  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(opts.variantId)} · Мобильные мокапы — ${esc(opts.title)}</title>
  <style>
    :root {
      --bg: #101013;
      --panel: #19191e;
      --elevated: #24242b;
      --border: rgba(255, 255, 255, 0.1);
      --text: #f2f2f5;
      --muted: #9696a0;
      --blue: #3b82f6;
      /* Titanium finishes */
      --rim-outer: linear-gradient(145deg, #4b4b52 0%, #232328 45%, #3d3d44 100%);
      --rim-edge: #5c5c66;
      --bezel-bg: #08080a;
    }

    body[data-finish="natural"] {
      --rim-outer: linear-gradient(145deg, #b7b2a8 0%, #78736a 48%, #9f9a90 100%);
      --rim-edge: #d0cbc2;
    }
    body[data-finish="desert"] {
      --rim-outer: linear-gradient(145deg, #cbb59f 0%, #86715d 48%, #b39c86 100%);
      --rim-edge: #dfcabb;
    }
    body[data-finish="silver"] {
      --rim-outer: linear-gradient(145deg, #e5e6ea 0%, #9fa2aa 48%, #cfd1d7 100%);
      --rim-edge: #f5f6f8;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: var(--bg);
      background-image: radial-gradient(rgba(255, 255, 255, 0.045) 1px, transparent 1px);
      background-size: 24px 24px;
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif;
      -webkit-font-smoothing: antialiased;
    }

    body {
      display: flex;
      flex-direction: column;
    }

    /* TOP STUDIO TOOLBAR */
    .ms-topbar {
      flex-shrink: 0;
      min-height: 54px;
      background: #16161a;
      border-bottom: 1px solid var(--border);
      padding: 8px 16px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px 16px;
      z-index: 30;
    }

    .ms-group {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }

    .ms-back {
      text-decoration: none;
      color: var(--muted);
      font-size: 12px;
      font-weight: 600;
      padding: 6px 10px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--panel);
    }
    .ms-back:hover { color: var(--text); background: var(--elevated); }

    .ms-title {
      font-size: 13px;
      font-weight: 700;
      padding: 0 6px;
      white-space: nowrap;
    }

    .ms-pills {
      display: inline-flex;
      flex-wrap: wrap;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 9px;
      padding: 3px;
      gap: 2px;
    }

    .ms-btn {
      border: none;
      background: transparent;
      color: var(--muted);
      padding: 5px 10px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .ms-btn:hover { color: var(--text); background: rgba(255,255,255,0.05); }
    .ms-btn.active { background: var(--blue); color: #fff; }

    .ms-swatches {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 0 4px;
    }

    .ms-swatch {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      border: 2px solid rgba(255,255,255,0.22);
      cursor: pointer;
    }
    .ms-swatch.active { border-color: #fff; transform: scale(1.12); }

    /* STAGE */
    .ms-stage {
      flex: 1;
      min-height: 0;
      width: 100%;
      overflow: auto;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }

    .ms-phones-row {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 48px;
      transform-origin: center center;
    }

    .ms-device-unit {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
    }

    .ms-device-caption {
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
      letter-spacing: 0.01em;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .ms-dim-badge {
      background: var(--panel);
      border: 1px solid var(--border);
      padding: 2px 7px;
      border-radius: 5px;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      color: #b8b8c2;
    }

    /* REALISTIC HARDWARE CHASSIS */
    .ms-chassis {
      position: relative;
      padding: 4px;
      background: var(--rim-outer);
      box-shadow:
        0 0 0 1px var(--rim-edge),
        0 28px 65px rgba(0, 0, 0, 0.72),
        0 6px 18px rgba(0, 0, 0, 0.45);
    }

    /* Side hardware buttons */
    .ms-side-btn {
      position: absolute;
      width: 3px;
      background: var(--rim-edge);
      border-radius: 2px;
    }
    .ms-side-btn.left-action { left: -3px; top: 124px; height: 28px; }
    .ms-side-btn.left-vol-up { left: -3px; top: 174px; height: 52px; }
    .ms-side-btn.left-vol-dn { left: -3px; top: 238px; height: 52px; }
    .ms-side-btn.right-pwr { right: -3px; top: 196px; height: 74px; }

    .ms-bezel {
      position: relative;
      background: var(--bezel-bg);
      padding: 10px;
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
    }

    .ms-screen {
      position: relative;
      overflow: hidden;
      background: #0d0d10;
      display: flex;
      flex-direction: column;
    }

    .ms-iframe {
      display: block;
      width: 100%;
      flex: 1;
      min-height: 0;
      border: none;
      background: #fff;
    }

    /* SAFE-AREA STATUS BAR + DYNAMIC ISLAND / PUNCH HOLE (NEVER OVERLAPS SITE HEADER!) */
    .ms-safe-top {
      position: relative;
      flex-shrink: 0;
      height: 50px;
      background: #0d0d10;
      color: #f5f5f7;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 26px 0;
      font-size: 13px;
      font-weight: 700;
      z-index: 10;
      user-select: none;
    }

    .ms-cutout {
      position: absolute;
      top: 10px;
      left: 50%;
      transform: translateX(-50%);
      background: #020203;
      z-index: 12;
      pointer-events: none;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      padding-right: 11px;
      box-shadow: inset 0 0 0 1px rgba(255,255,255,0.1);
    }
    .ms-cutout.island {
      width: 120px;
      height: 32px;
      border-radius: 999px;
    }
    .ms-cutout.punch {
      top: 16px;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      padding: 0;
      justify-content: center;
    }
    .ms-cutout.none { display: none; }

    .ms-lens {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: radial-gradient(circle at 35% 35%, #253b6e 0%, #090d16 65%, #020203 100%);
    }

    .ms-safe-bottom {
      flex-shrink: 0;
      height: 20px;
      background: #0d0d10;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
    }

    .ms-home-bar {
      width: 134px;
      height: 5px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.45);
    }

    body[data-hide-chrome="1"] .ms-safe-top,
    body[data-hide-chrome="1"] .ms-safe-bottom {
      display: none;
    }
  </style>
</head>
<body data-finish="black">
  <header class="ms-topbar">
    <div class="ms-group">
      <a class="ms-back" href="${esc(opts.boardUrl)}">← К доске</a>
      <span class="ms-title">${esc(opts.variantId)} · ${esc(opts.title)}</span>
    </div>

    <div class="ms-group">
      <div class="ms-pills" id="device-pills">
        <button class="ms-btn active" data-dev="iphone-16-pro">iPhone 16 Pro</button>
        <button class="ms-btn" data-dev="iphone-16-pro-max">16 Pro Max</button>
        <button class="ms-btn" data-dev="galaxy-s25-ultra">Galaxy S25 Ultra</button>
        <button class="ms-btn" data-dev="pixel-9-pro">Pixel 9 Pro</button>
        <button class="ms-btn" data-dev="compact-375">Compact 375</button>
      </div>

      <div class="ms-pills">
        <button class="ms-btn active" id="btn-single">1 смартфон</button>
        <button class="ms-btn" id="btn-dual">2 рядом</button>
      </div>

      <div class="ms-pills">
        <button class="ms-btn" id="btn-rotate" title="Повернуть экран">↕ Портрет</button>
        <button class="ms-btn active" id="btn-chrome" title="Показать статус-бар 9:41 и полоску Home">9:41 UI</button>
        <button class="ms-btn active" id="btn-autofit" title="Автоматически вписывать телефон по высоте окна">Вписать</button>
      </div>

      <div class="ms-swatches" title="Цвет титанового корпуса">
        <button class="ms-swatch active" data-fin="black" style="background:#2d2d34" title="Black Titanium"></button>
        <button class="ms-swatch" data-fin="natural" style="background:#9d988e" title="Natural Titanium"></button>
        <button class="ms-swatch" data-fin="desert" style="background:#b89f88" title="Desert Titanium"></button>
        <button class="ms-swatch" data-fin="silver" style="background:#dcdee3" title="White Silver"></button>
      </div>

      <a class="ms-back" href="${esc(opts.targetUrl)}" target="_blank" rel="noopener">Чистый URL ↗</a>
    </div>
  </header>

  <main class="ms-stage" id="stage">
    <div class="ms-phones-row" id="phones-row"></div>
  </main>

  <script>
    (() => {
      const TARGET_URL = ${JSON.stringify(opts.targetUrl)};
      const DEVICES = {
        'iphone-16-pro': {
          name: 'iPhone 16 Pro',
          w: 393,
          h: 852,
          screenR: 50,
          bezelR: 58,
          outerR: 62,
          bezelPad: 10,
          cutout: 'island'
        },
        'iphone-16-pro-max': {
          name: 'iPhone 16 Pro Max',
          w: 440,
          h: 956,
          screenR: 52,
          bezelR: 60,
          outerR: 64,
          bezelPad: 10,
          cutout: 'island'
        },
        'galaxy-s25-ultra': {
          name: 'Samsung Galaxy S25 Ultra',
          w: 412,
          h: 915,
          screenR: 16,
          bezelR: 22,
          outerR: 25,
          bezelPad: 8,
          cutout: 'punch'
        },
        'pixel-9-pro': {
          name: 'Google Pixel 9 Pro',
          w: 412,
          h: 915,
          screenR: 44,
          bezelR: 52,
          outerR: 56,
          bezelPad: 10,
          cutout: 'punch'
        },
        'compact-375': {
          name: 'Compact / iPhone SE',
          w: 375,
          h: 667,
          screenR: 30,
          bezelR: 38,
          outerR: 42,
          bezelPad: 12,
          cutout: 'none'
        }
      };

      let primaryId = 'iphone-16-pro';
      let dualMode = false;
      let landscape = false;
      let autoFit = true;

      const rowEl = document.getElementById('phones-row');
      const stageEl = document.getElementById('stage');

      function buildPhoneCard(devKey) {
        const spec = DEVICES[devKey];
        const w = landscape ? spec.h : spec.w;
        const h = landscape ? spec.w : spec.h;

        const unit = document.createElement('div');
        unit.className = 'ms-device-unit';
        unit.innerHTML = \`
          <div class="ms-device-caption">
            <span>\${spec.name}</span>
            <span class="ms-dim-badge">\${w} × \${h} px</span>
          </div>
          <div class="ms-chassis" style="border-radius:\${spec.outerR}px">
            \${!landscape ? '<span class="ms-side-btn left-action"></span><span class="ms-side-btn left-vol-up"></span><span class="ms-side-btn left-vol-dn"></span><span class="ms-side-btn right-pwr"></span>' : ''}
            <div class="ms-bezel" style="border-radius:\${spec.bezelR}px;padding:\${spec.bezelPad}px">
              <div class="ms-screen" style="width:\${w}px;height:\${h}px;border-radius:\${spec.screenR}px">
                <div class="ms-safe-top">
                  <span>9:41</span>
                  <div class="ms-cutout \${landscape ? 'none' : spec.cutout}">
                    <span class="ms-lens"></span>
                  </div>
                  <span style="font-size:11px;letter-spacing:1px">5G ▮▮▮</span>
                </div>
                <iframe class="ms-iframe" src="\${TARGET_URL}" width="\${w}" title="\${spec.name}"></iframe>
                <div class="ms-safe-bottom">
                  <div class="ms-home-bar"></div>
                </div>
              </div>
            </div>
          </div>
        \`;
        return unit;
      }

      function applyScale() {
        if (!autoFit) {
          rowEl.style.transform = 'scale(1)';
          return;
        }
        rowEl.style.transform = 'scale(1)';
        const stageRect = stageEl.getBoundingClientRect();
        const rowRect = rowEl.getBoundingClientRect();
        if (rowRect.width < 10 || rowRect.height < 10) return;
        const availW = stageRect.width - 40;
        const availH = stageRect.height - 32;
        const scale = Math.min(1, availW / rowRect.width, availH / rowRect.height);
        rowEl.style.transform = \`scale(\${scale.toFixed(3)})\`;
      }

      function renderPhones() {
        rowEl.innerHTML = '';
        rowEl.appendChild(buildPhoneCard(primaryId));
        if (dualMode) {
          const secondKey = primaryId === 'galaxy-s25-ultra' ? 'compact-375' : 'galaxy-s25-ultra';
          rowEl.appendChild(buildPhoneCard(secondKey));
        }
        requestAnimationFrame(applyScale);
      }

      document.querySelectorAll('#device-pills .ms-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#device-pills .ms-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          primaryId = btn.getAttribute('data-dev') || 'iphone-16-pro';
          renderPhones();
        });
      });

      document.getElementById('btn-single').addEventListener('click', (e) => {
        dualMode = false;
        e.currentTarget.classList.add('active');
        document.getElementById('btn-dual').classList.remove('active');
        renderPhones();
      });

      document.getElementById('btn-dual').addEventListener('click', (e) => {
        dualMode = true;
        e.currentTarget.classList.add('active');
        document.getElementById('btn-single').classList.remove('active');
        renderPhones();
      });

      document.getElementById('btn-rotate').addEventListener('click', (e) => {
        landscape = !landscape;
        e.currentTarget.textContent = landscape ? '↔ Альбом' : '↕ Портрет';
        e.currentTarget.classList.toggle('active', landscape);
        renderPhones();
      });

      document.getElementById('btn-chrome').addEventListener('click', (e) => {
        const hidden = document.body.getAttribute('data-hide-chrome') === '1';
        document.body.setAttribute('data-hide-chrome', hidden ? '0' : '1');
        e.currentTarget.classList.toggle('active', hidden);
      });

      document.getElementById('btn-autofit').addEventListener('click', (e) => {
        autoFit = !autoFit;
        e.currentTarget.classList.toggle('active', autoFit);
        e.currentTarget.textContent = autoFit ? 'Вписать' : '100% 1:1';
        applyScale();
      });

      document.querySelectorAll('.ms-swatch').forEach((sw) => {
        sw.addEventListener('click', () => {
          document.querySelectorAll('.ms-swatch').forEach((s) => s.classList.remove('active'));
          sw.classList.add('active');
          document.body.setAttribute('data-finish', sw.getAttribute('data-fin') || 'black');
        });
      });

      window.addEventListener('resize', applyScale);
      renderPhones();
    })();
  </script>
</body>
</html>`;
}
