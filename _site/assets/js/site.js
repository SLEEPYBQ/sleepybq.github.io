(() => {
  const root = document.documentElement;

  /* Light / dark switch, as on the HCI site. The initial theme is set inline
     in <head>; an explicit choice is remembered, otherwise the system
     setting is followed, including when it changes. */
  const toggle = document.getElementById('theme-toggle');
  const system = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  const saved = () => { try { return localStorage.getItem('theme'); } catch (e) { return null; } };
  const apply = (theme) => {
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    if (toggle) {
      const dark = theme === 'dark';
      toggle.setAttribute('aria-checked', String(dark));
      toggle.title = dark ? 'Switch to day mode' : 'Switch to night mode';
    }
  };
  apply(root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
  if (toggle) {
    toggle.addEventListener('click', () => {
      const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      apply(next);
      try { localStorage.setItem('theme', next); } catch (e) {}
    });
  }
  if (system && system.addEventListener) {
    system.addEventListener('change', (e) => { if (!saved()) apply(e.matches ? 'dark' : 'light'); });
  }

  /* Avatar: the photo can turn, cell by cell, into a contribution graph of
     itself. Columns are weeks and rows are days, so the cells flip left to
     right, and top to bottom within a column, with a little fixed jitter.
     Each cell's shade comes from the photo's brightness there. Clawd
     (assets/js/clawd.js) builds it with his commits and sweeps it away. */
  const tile = document.querySelector('[data-contrib-mosaic]');
  const photo = tile && tile.querySelector('img');
  if (tile && photo) {
    const N = 24;                 // cells per side
    const GAP = 1.2;              // px between cells
    const PALETTE = {
      // lightest to darkest; a pixel's darkness picks the shade
      light: ['#f1f3f7', '#d3dae6', '#a7b5cd', '#7a8eb1', '#53698f', '#34455f'],
      // darkest to lightest; a pixel's brightness picks the shade
      dark:  ['#1c1f26', '#26314a', '#354a6e', '#50698f', '#7f95bc', '#b7c5df'],
    };
    const reduce = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    const canvas = document.createElement('canvas');
    canvas.className = 'avatar-mosaic';
    canvas.setAttribute('aria-hidden', 'true');
    tile.appendChild(canvas);
    const ctx = canvas.getContext('2d');

    let lum = null;               // per-cell brightness, 0..1 after a contrast stretch
    let size = 0;
    let colors = [];
    let paper = '#fff';
    let frame = 0;
    const STEP = 30;              // ms per step of a falling piece
    const FLASH = 240;            // ms of the flash when a piece locks
    // Per cell: a value 0 (photo) .. 1 (graph) easing from -> to; a falling
    // cell also drops `fall` cells in steps of two, then flashes at `flash`.
    const still = () => ({ from: 0, to: 0, start: 0, dur: 1, until: 0, fall: 0, flash: 0 });
    const cells = [];
    for (let k = 0; k < N * N; k++) cells.push(still());

    const jitter = (i, j) => {
      const v = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };

    // Average the photo over each cell (from a 4x denser sample), then
    // stretch the contrast so the face reads at this size.
    const sample = () => {
      const S = N * 4;
      const c = document.createElement('canvas');
      c.width = S; c.height = S;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.imageSmoothingQuality = 'high';
      const side = Math.min(photo.naturalWidth, photo.naturalHeight);
      x.drawImage(photo, (photo.naturalWidth - side) / 2, (photo.naturalHeight - side) / 2, side, side, 0, 0, S, S);
      const d = x.getImageData(0, 0, S, S).data;
      const raw = new Float32Array(N * N);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        let sum = 0;
        for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) {
          const p = ((j * 4 + v) * S + (i * 4 + u)) * 4;
          sum += (0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]) / 255;
        }
        raw[j * N + i] = sum / 16;
      }
      const sorted = Array.from(raw).sort((a, b) => a - b);
      const lo = sorted[Math.floor(sorted.length * 0.03)];
      const hi = sorted[Math.floor(sorted.length * 0.97)];
      lum = raw.map((v) => Math.min(1, Math.max(0, (v - lo) / (hi - lo || 1))));
    };

    const readTheme = () => {
      const dark = root.getAttribute('data-theme') === 'dark';
      const set = dark ? PALETTE.dark : PALETTE.light;
      colors = Array.from(lum, (L) => set[Math.min(5, Math.floor((dark ? L : 1 - L) * 6))]);
      paper = getComputedStyle(root).getPropertyValue('--paper').trim() || (dark ? '#111113' : '#ffffff');
    };

    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      size = tile.clientWidth;
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const valueAt = (c, now) => {
      if (now <= c.start) return c.from;
      const r = Math.min(1, (now - c.start) / c.dur);
      return c.from + (c.to - c.from) * r;
    };

    // easeOutBack: the swatch overshoots a touch, then settles.
    const pop = (t) => { const k = 1.55; const u = t - 1; return 1 + (k + 1) * u * u * u + k * u * u; };

    const draw = (now) => {
      ctx.clearRect(0, 0, size, size);
      const cell = size / N;
      let busy = false;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const c = cells[j * N + i];
        const p = valueAt(c, now);
        if (now < c.until) busy = true;
        if (p <= 0) continue;
        // a falling cell is still `left` cells above its place
        const left = c.fall ? Math.max(0, c.fall - 2 * Math.floor((now - c.start) / STEP)) : 0;
        const x = i * cell, y = (j - left) * cell;
        if (y + cell <= 0) continue;
        // 1) erase the photo under this cell with the page colour
        ctx.globalAlpha = Math.min(1, p * 2.2);
        ctx.fillStyle = paper;
        ctx.fillRect(x - 0.25, y - 0.25, cell + 0.5, cell + 0.5);
        // 2) the swatch: pops in from the cell centre, or arrives whole
        const s = Math.max(0, (cell - GAP) * (reduce.matches || c.fall ? 1 : pop(p)));
        ctx.globalAlpha = Math.min(1, p * 1.6);
        ctx.fillStyle = colors[j * N + i];
        ctx.beginPath();
        ctx.roundRect(x + (cell - s) / 2, y + (cell - s) / 2, s, s, Math.min(1.4, s / 3));
        ctx.fill();
        // 3) a flash when it locks into place
        const f = c.flash ? (now - c.flash) / FLASH : 1;
        if (f >= 0 && f < 1) {
          ctx.globalAlpha = 0.55 * (1 - f) * (1 - f);
          ctx.fillStyle = '#fff';
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      frame = busy ? requestAnimationFrame(draw) : 0;
    };

    const go = (target) => {
      if (!lum) return;
      const now = performance.now();
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const c = cells[j * N + i];
        const from = valueAt(c, now);
        let delay, dur;
        if (reduce.matches) { delay = 0; dur = 180; }
        else if (target) { delay = (i / (N - 1)) * 460 + j * 6 + jitter(i, j) * 90; dur = 320; }
        else { delay = (i / (N - 1)) * 300 + j * 4 + jitter(i, j) * 60; dur = 240; }
        const d = dur * Math.max(0.35, Math.abs(target - from));
        cells[j * N + i] = { ...still(), from, to: target, start: now + delay, dur: d, until: now + delay + d };
      }
      if (!frame) frame = requestAnimationFrame(draw);
    };

    const kick = () => { if (!frame) frame = requestAnimationFrame(draw); };

    // Drop pieces of the graph into the photo: each piece is a list of
    // [column, row] cells and falls from just above the tile, two cells a
    // step, landing whole. `delays` gives each piece's start in ms.
    const drop = (pieces, delays) => {
      if (!lum) return;
      const now = performance.now();
      pieces.forEach((cellsOf, n) => {
        const start = now + delays[n];
        const fall = Math.max(...cellsOf.map(([, j]) => j)) + 1;
        const land = start + Math.ceil(fall / 2) * STEP;
        for (const [i, j] of cellsOf) {
          cells[j * N + i] = reduce.matches
            ? { ...still(), to: 1, start, dur: 180, until: start + 180 }
            : { ...still(), to: 1, start, dur: 1, fall, flash: land, until: land + FLASH };
        }
      });
      kick();
    };

    // A flash over the given cells: [column, row, delay in ms] each.
    const flash = (list) => {
      if (!lum || reduce.matches) return;
      const now = performance.now();
      for (const [i, j, d] of list) {
        const c = cells[j * N + i];
        c.flash = now + d;
        c.until = Math.max(c.until, now + d + FLASH);
      }
      kick();
    };

    // The photo rests as it is; Clawd (assets/js/clawd.js) drives the graph:
    // his commits drop it into the photo, piece by piece, part by part, and
    // it sweeps back as he leaves.
    tile.contribMosaic = { size: N, drop, flash, clear: () => go(0) };

    const start = () => {
      try { sample(); } catch (e) { return; }   // a cross-origin photo cannot be read; keep the plain photo
      readTheme();
      fit();
      draw(performance.now());
      // Redraw now unless an animation loop is already running (it will pick
      // up the change on its next frame); never start a second loop.
      const redraw = () => { if (!frame) draw(performance.now()); };
      new MutationObserver(() => { readTheme(); redraw(); })
        .observe(root, { attributes: true, attributeFilter: ['data-theme'] });
      if ('ResizeObserver' in window) new ResizeObserver(() => { fit(); redraw(); }).observe(tile);
    };
    if (photo.complete && photo.naturalWidth) start();
    else photo.addEventListener('load', start, { once: true });
  }

  /* Mark the nav link for the section being read. */
  const links = [...document.querySelectorAll('.topnav a[href^="#"]')];
  const sections = links
    .map((a) => document.querySelector(a.getAttribute('href')))
    .filter(Boolean);
  if (sections.length) {
    let queued = false;
    const mark = () => {
      queued = false;
      let current = null;
      sections.forEach((s) => { if (s.getBoundingClientRect().top <= 140) current = s; });
      // At the very bottom, the last section wins even if its heading is low.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
        current = sections[sections.length - 1];
      }
      links.forEach((a) => {
        const on = current !== null && a.getAttribute('href') === '#' + current.id;
        a.classList.toggle('is-active', on);
        if (on) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
      });
    };
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(mark); } };
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    mark();
  }
})();
