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
    let shade = [];               // set, level and boosted level for each cell
    let levels = null;            // each cell's level, 0..5, from its brightness
    const boosted = new Uint8Array(N * N);
    const BOOST = 2;              // lowest level a boosted cell shows
    let paper = '#fff';
    let frame = 0;
    const cells = [];             // { from, to, start, dur }
    for (let k = 0; k < N * N; k++) cells.push({ from: 0, to: 0, start: 0, dur: 1 });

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
      levels = Array.from(lum, (L) => Math.min(5, Math.floor((dark ? L : 1 - L) * 6)));
      shade = [set, levels.map((l) => set[l]), levels.map((l) => set[Math.max(l, BOOST)])];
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
        if (now < c.start + c.dur) busy = true;
        if (p <= 0) continue;
        const x = i * cell, y = j * cell;
        // 1) erase the photo under this cell with the page colour
        ctx.globalAlpha = Math.min(1, p * 2.2);
        ctx.fillStyle = paper;
        ctx.fillRect(x - 0.25, y - 0.25, cell + 0.5, cell + 0.5);
        // 2) the swatch pops in from the cell centre
        const s = Math.max(0, (cell - GAP) * (reduce.matches ? 1 : pop(p)));
        ctx.globalAlpha = Math.min(1, p * 1.6);
        ctx.fillStyle = shade[boosted[j * N + i] ? 2 : 1][j * N + i];
        ctx.beginPath();
        ctx.roundRect(x + (cell - s) / 2, y + (cell - s) / 2, s, s, Math.min(1.4, s / 3));
        ctx.fill();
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
        cells[j * N + i] = { from, to: target, start: now + delay, dur: dur * Math.max(0.35, Math.abs(target - from)) };
      }
      if (!frame) frame = requestAnimationFrame(draw);
    };

    // Turn the given cells to the graph: [column, row, delay in ms] each.
    // Boosted cells show at least a middle shade, so a pattern reads even
    // over the brightest or darkest parts of the photo.
    const reveal = (list, boost = false) => {
      if (!lum) return;
      const now = performance.now();
      for (const [i, j, d] of list) {
        if (i < 0 || j < 0 || i >= N || j >= N) continue;
        const k = j * N + i;
        boosted[k] = boost ? 1 : 0;
        cells[k] = {
          from: valueAt(cells[k], now), to: 1,
          start: now + (reduce.matches ? 0 : d), dur: reduce.matches ? 180 : 300,
        };
      }
      if (!frame) frame = requestAnimationFrame(draw);
    };

    // Boosted cells take their true shade, each with a small pulse:
    // [column, row, delay in ms] each.
    const settle = (list) => {
      if (!lum) return;
      for (const [i, j, d] of list) {
        const k = j * N + i;
        if (!boosted[k]) continue;
        setTimeout(() => {
          if (!boosted[k]) return;   // cleared meanwhile
          boosted[k] = 0;
          if (!reduce.matches) cells[k] = { from: .4, to: 1, start: performance.now(), dur: 260 };
          if (!frame) frame = requestAnimationFrame(draw);
        }, reduce.matches ? 0 : d);
      }
    };

    // The photo rests as it is; Clawd (assets/js/clawd.js) drives the graph:
    // his commits stamp patterns of it into the photo until the portrait is
    // whole, and it sweeps back as he leaves.
    tile.contribMosaic = { size: N, reveal, settle, clear: () => { boosted.fill(0); go(0); } };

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
