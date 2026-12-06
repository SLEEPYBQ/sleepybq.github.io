/* Clawd, Claude Code's mascot, lives behind the avatar.

   He rests half hidden at the tile's lower right, blinking now and then.
   Point at him (or tap him) and he drops to the floor, leaps onto the
   tile's top edge and opens a laptop. The photo can turn into a
   contribution graph of itself (the mosaic in assets/js/site.js), and
   each of his commits stamps a pixel pattern of that graph into it: his
   own silhouette, Claude's spark, a GitHub star, a diff plus, a passing
   check, a pointer, a smiley, a heart, an infinity loop. The last commit
   is the push: the rest of the graph grows out from the patterns until
   the portrait is whole. Then he closes the laptop, hops for joy and heads
   home while the photo sweeps back, ready to be poked again. With reduced
   motion he fades between his spot and the tile instead of jumping.
   Styles: _sass/minimal-light.scss. */
(() => {
  const tile = document.querySelector('.avatar-stage > [data-contrib-mosaic]');
  if (!tile || !window.matchMedia || !('animate' in Element.prototype)) return;

  const stage = tile.parentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  const W = 54, H = 30;      // sprite box in px (18 x 10 units of 3px)
  const LEGS = 6;            // px of leg below the body's base

  // His commits: pixel patterns stamped into the portrait, each in one
  // block of a 3 x 3 layout (column, row), in this order; then the push.
  const STAMPS = [
    { at: [0, 0], art: [   // Claude's spark
      '...#...',
      '.#.#.#.',
      '..###..',
      '#######',
      '..###..',
      '.#.#.#.',
      '...#...'] },
    { at: [2, 2], art: [   // a heart
      '.##.##.',
      '#######',
      '#######',
      '.#####.',
      '..###..',
      '...#...'] },
    { at: [1, 1], art: [   // Clawd himself, eyes open
      '.#####.',
      '.#.#.#.',
      '.#.#.#.',
      '#######',
      '#######',
      '.#####.',
      '.##.##.'] },
    { at: [2, 0], art: [   // a pointer
      '#......',
      '##.....',
      '###....',
      '####...',
      '#####..',
      '###....',
      '#.##...'] },
    { at: [0, 2], art: [   // a smiley
      '.#####.',
      '#######',
      '##.#.##',
      '#######',
      '#.###.#',
      '##...##',
      '.#####.'] },
    { at: [1, 0], art: [   // a GitHub star
      '...#...',
      '..###..',
      '#######',
      '.#####.',
      '..###..',
      '.##.##.',
      '.#...#.'] },
    { at: [1, 2], art: [   // infinity: people and AI, co-evolving
      '.##.##.',
      '#..#..#',
      '#..#..#',
      '.##.##.'] },
    { at: [0, 1], art: [   // a passing check
      '......#',
      '.....##',
      '#...##.',
      '##.##..',
      '.###...',
      '..#....'] },
    { at: [2, 1], art: [   // a diff plus
      '..###..',
      '..###..',
      '#######',
      '#######',
      '#######',
      '..###..',
      '..###..'] },
  ];
  const COMMITS = STAMPS.length + 1;   // the patterns, then the push

  // The sprite, unit by unit, from the glyphs Claude Code prints:
  //    ▐▛███▜▌
  //   ▝▜█████▛▘
  //     ▘▘ ▝▝
  // Each glyph is 2 x 2 quadrants and a quadrant is 1 unit wide, 2 tall.
  const SPRITE = `
    <svg class="clawd-sprite" viewBox="0 0 18 10" width="${W}" height="${H}">
      <g class="clawd-legs">
        <rect class="clawd-leg" x="4" y="7" width="1" height="3"/>
        <rect class="clawd-leg" x="6" y="7" width="1" height="3"/>
        <rect class="clawd-leg" x="11" y="7" width="1" height="3"/>
        <rect class="clawd-leg" x="13" y="7" width="1" height="3"/>
      </g>
      <rect class="clawd-shell" x="3" y="0" width="12" height="8"/>
      <rect class="clawd-arm clawd-arm--l" x="1" y="4" width="2" height="2"/>
      <rect class="clawd-arm clawd-arm--r" x="15" y="4" width="2" height="2"/>
      <g class="clawd-eyes">
        <rect class="clawd-eye" x="5" y="2" width="1" height="2"/>
        <rect class="clawd-eye" x="12" y="2" width="1" height="2"/>
      </g>
      <rect class="clawd-glow" x="3" y="3.6667" width="12" height=".6667"/>
      <g class="clawd-lid">
        <rect class="clawd-lid-face" x="3" y="4.3333" width="12" height="2.6667"/>
        <rect class="clawd-lid-edge" x="3" y="4.3333" width="12" height=".3333"/>
        <rect class="clawd-lid-logo" x="8.6667" y="5.3333" width=".6667" height=".6667"/>
      </g>
      <rect class="clawd-base" x="3" y="7" width="12" height="1"/>
    </svg>`;

  // --- build ----------------------------------------------------------------

  const layer = document.createElement('div');
  layer.className = 'clawd-layer';
  layer.setAttribute('aria-hidden', 'true');
  const el = document.createElement('div');
  el.className = 'clawd';
  el.innerHTML = `<div class="clawd-body">${SPRITE}</div>`;
  const body = el.firstElementChild;
  layer.appendChild(el);
  stage.appendChild(layer);

  // The portrait mosaic; without it (a photo that cannot be read) his
  // commits simply change nothing.
  const mosaic = () => tile.contribMosaic || { size: 0, reveal() {}, clear() {} };
  let lit = null;            // which squares of the portrait are already turned

  let phase = 'intro';       // intro | rest | busy
  let armed = true;          // false while the pointer is still on him after a visit
  let pointer = null;        // last pointer position, to tell if he came home under it
  let run = 0;               // bumped to abandon whatever sequence is running
  let ticker = 0, sparker = 0, sparks = 0;
  let pos = { x: 0, y: 0 };

  // Where he is, relative to the tile's top-left corner. At rest half of him
  // shows past the tile's right edge, low but clear of the rounded corner.
  // The floor is the tile's bottom edge; on the tile his body rests on its
  // top edge with his legs hanging over the front.
  const spots = () => {
    const s = tile.offsetWidth;
    const low = s - H - 22;
    return {
      hide: { x: s - W - 12, y: low },
      rest: { x: s - W / 2, y: low },
      out:  { x: s + 6, y: s - H },
      seat: { x: Math.round((s - W) / 2), y: -(H - LEGS) },
    };
  };

  const alive = (id) => id === run;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const settle = (a) => a.finished.then(() => true, () => false);
  const front = (on) => layer.classList.toggle('is-front', on);

  const over = (p) => {
    if (!p) return false;
    const r = el.getBoundingClientRect();
    return p.x >= r.left - 6 && p.x <= r.right + 6 && p.y >= r.top - 6 && p.y <= r.bottom + 6;
  };

  const place = (p) => {
    pos = p;
    el.style.transform = `translate(${p.x}px, ${p.y}px)`;
  };

  // Slide, or with `arc` jump: x moves evenly and y follows a parabola, so
  // the flight reads as a real throw.
  const move = (to, dur, arc = 0, easing = 'cubic-bezier(.25,.7,.35,1)') => {
    const from = pos, frames = [], K = arc ? 24 : 1;
    for (let k = 0; k <= K; k++) {
      const t = k / K;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t - arc * 4 * t * (1 - t);
      frames.push({ transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)` });
    }
    place(to);
    return settle(el.animate(frames, { duration: dur, easing: arc ? 'linear' : easing }));
  };

  // Crouch, stretch in the air, squash on landing. `k` scales all three.
  const jump = async (id, to, dur, arc, k = 1) => {
    const sq = (a, b) => `scale(${(1 + a * k).toFixed(3)}, ${(1 - b * k).toFixed(3)})`;
    const crouch = body.animate([{ transform: 'none' }, { transform: sq(.14, .2) }],
      { duration: Math.round(110 * Math.sqrt(k)), easing: 'cubic-bezier(.3,0,.5,1)', fill: 'forwards' });
    if (!(await settle(crouch)) || !alive(id)) return false;
    body.animate([
      { transform: sq(.14, .2) },
      { transform: sq(-.1, -.14), offset: .22 },
      { transform: 'none', offset: .6 },
      { transform: sq(-.05, -.08) },
    ], { duration: dur });
    crouch.cancel();
    if (!(await move(to, dur, arc)) || !alive(id)) return false;
    return settle(body.animate([
      { transform: sq(.2, .24) },
      { transform: sq(-.05, -.06), offset: .45 },
      { transform: sq(.02, .02), offset: .75 },
      { transform: 'none' },
    ], { duration: Math.round(300 * Math.sqrt(k)), easing: 'ease-out' }));
  };

  const fade = (to, dur) => settle(el.animate(
    [{ opacity: to ? 0 : 1 }, { opacity: to ? 1 : 0 }],
    { duration: dur, easing: to ? 'ease-out' : 'ease-in', fill: 'forwards' }));

  const blink = () => {
    el.querySelectorAll('.clawd-eye').forEach((e) =>
      e.animate([{ transform: 'none' }, { transform: 'scaleY(.17)', offset: .5 }, { transform: 'none' }],
        { duration: 150 }));
  };

  // Something lands on your head: the tile gives a little.
  const nudge = () => {
    tile.animate([{ transform: 'none' }, { transform: 'translateY(2px)', offset: .3 }, { transform: 'none' }],
      { duration: 280, easing: 'ease-out' });
  };

  const noise = (i, j) => {
    const v = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };

  // A pattern blooms from its middle outwards.
  const stamp = ({ at: [bx, by], art }) => {
    const m = mosaic(), N = m.size, B = Math.floor(N / 3);
    if (!N) return;
    const h = art.length, w = art[0].length;
    const x0 = bx * B, y0 = by * B + Math.floor((B - 1 - h) / 2);
    const cx = (w - 1) / 2, cy = (h - 1) / 2;
    const list = [];
    art.forEach((row, v) => [...row].forEach((ch, u) => {
      if (ch !== '#') return;
      const i = x0 + u, j = y0 + v;
      lit[j * N + i] = 1;
      list.push([i, j, (Math.abs(u - cx) + Math.abs(v - cy)) * 32 + noise(i, j) * 30]);
    }));
    m.reveal(list, true);
  };

  // The push: the rest grows out from the patterns, ring by ring, until
  // they meet and the portrait is whole, while the patterns themselves
  // settle into the portrait's true shades.
  const push = () => {
    const m = mosaic(), N = m.size;
    if (!N) return;
    const dist = new Int16Array(N * N).fill(-1);
    let ring = [];
    const own = [];
    for (let k = 0; k < N * N; k++) {
      if (!lit[k]) continue;
      dist[k] = 0;
      ring.push(k);
      own.push([k % N, Math.floor(k / N), noise(k % N, k) * 120]);
    }
    const list = [];
    for (let d = 1; ring.length; d++) {
      const next = [];
      for (const k of ring) {
        const i = k % N, j = (k - i) / N;
        for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
          if (a < 0 || b < 0 || a >= N || b >= N) continue;
          const q = b * N + a;
          if (dist[q] !== -1) continue;
          dist[q] = d;
          next.push(q);
          list.push([a, b, (d - 1) * 85 + noise(a, b) * 70]);
        }
      }
      ring = next;
    }
    lit.fill(1);
    m.settle(own);
    m.reveal(list);
  };

  const commit = (n) => {
    if (n < STAMPS.length) stamp(STAMPS[n]);
    else push();
    if (reduce.matches) return;
    body.animate([{ transform: 'none' }, { transform: 'scale(1.04, .94)', offset: .35 }, { transform: 'none' }],
      { duration: 220, easing: 'ease-out' });
  };

  // A bit of code flies off a hand.
  const spark = () => {
    if (sparks >= 4) return;
    sparks++;
    const right = Math.random() < .5;
    const b = document.createElement('i');
    b.className = 'clawd-bit';
    b.dataset.l = String(2 + Math.floor(Math.random() * 3));
    b.style.left = `${right ? 46 + Math.random() * 4 : 4 + Math.random() * 4}px`;
    b.style.top = `${9 + Math.random() * 4}px`;
    el.appendChild(b);
    const dx = (right ? 1 : -1) * (7 + Math.random() * 11);
    const dy = -(5 + Math.random() * 10);
    b.animate([
      { transform: 'translate(0, 0) scale(.4)', opacity: 0 },
      { transform: `translate(${dx * .35}px, ${dy * .5}px) scale(1)`, opacity: 1, offset: .2 },
      { transform: `translate(${dx}px, ${dy}px) scale(.7)`, opacity: 0 },
    ], { duration: 800 + Math.random() * 300, easing: 'cubic-bezier(.2,.6,.4,1)' })
      .finished.catch(() => {}).then(() => { b.remove(); sparks--; });
  };

  const stopWork = () => {
    clearTimeout(ticker);
    clearTimeout(sparker);
    el.classList.remove('is-typing');
  };

  // Back in his spot, waiting to be poked.
  const rest = () => {
    front(false);
    place(spots().rest);
    el.className = 'clawd is-on is-resting';
    phase = 'rest';
    // If he comes home right under a resting pointer, wait for it to move
    // off him before a hover counts again; otherwise he would go round forever.
    armed = !over(pointer);
  };

  // --- the visit --------------------------------------------------------------

  const play = async () => {
    if (phase !== 'rest') return;
    const id = ++run;
    phase = 'busy';
    el.classList.remove('is-resting');
    lit = new Uint8Array(Math.max(1, mosaic().size ** 2));
    const s = spots();

    if (reduce.matches) {
      if (!(await fade(0, 200)) || !alive(id)) return;
      place(s.seat);
      front(true);
      el.classList.add('is-seated');
      if (!(await fade(1, 320)) || !alive(id)) return;
      work(id);
      return;
    }

    // Startled blink, drop to the floor, look up, leap.
    blink();
    await wait(160); if (!alive(id)) return;
    if (!(await jump(id, s.out, 380, 14, .6)) || !alive(id)) return;
    front(true);
    el.classList.add('is-looking-up');
    await wait(340); if (!alive(id)) return;
    el.classList.remove('is-looking-up');
    await wait(80); if (!alive(id)) return;
    const landed = jump(id, s.seat, 620, 50);
    setTimeout(() => { if (alive(id)) nudge(); }, 110 + 620);
    if (!(await landed) || !alive(id)) return;
    el.classList.add('is-seated');
    await wait(180); if (!alive(id)) return;
    work(id);
  };

  const work = async (id) => {
    el.classList.add('is-open');
    await wait(reduce.matches ? 200 : 320); if (!alive(id)) return;
    el.classList.add('is-typing');

    let n = 0;
    const step = reduce.matches ? 1100 : 720;
    const tick = () => {
      if (!alive(id)) return;
      commit(n++);
      if (n >= COMMITS) { finish(id); return; }
      ticker = setTimeout(tick, step + Math.random() * 160);
    };
    ticker = setTimeout(tick, 380);

    if (!reduce.matches) {
      const fly = () => {
        if (!alive(id)) return;
        spark();
        sparker = setTimeout(fly, 220 + Math.random() * 260);
      };
      sparker = setTimeout(fly, 200);
    }
  };

  // Portrait done: let the push land, close the laptop, a happy hop, then
  // home while the photo sweeps back.
  const finish = async (id) => {
    stopWork();
    await wait(reduce.matches ? 600 : 1100); if (!alive(id)) return;
    el.classList.remove('is-open');
    await wait(360); if (!alive(id)) return;
    const s = spots();

    if (reduce.matches) {
      await wait(500); if (!alive(id)) return;
      mosaic().clear();
      if (!(await fade(0, 300)) || !alive(id)) return;
      rest();
      await fade(1, 320);
      return;
    }

    if (!(await jump(id, s.seat, 300, 9, .6)) || !alive(id)) return;
    await wait(260); if (!alive(id)) return;
    mosaic().clear();
    el.classList.remove('is-seated');
    if (!(await jump(id, s.out, 620, 64, .8)) || !alive(id)) return;
    front(false);
    await wait(60); if (!alive(id)) return;
    if (!(await jump(id, s.rest, 380, 12, .6)) || !alive(id)) return;
    rest();
  };

  // Drop whatever he is doing and put him back in his spot.
  const reset = () => {
    run++;
    stopWork();
    el.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    el.querySelectorAll('.clawd-bit').forEach((b) => b.remove());
    sparks = 0;
    mosaic().clear();
    rest();
  };

  // Hover with a mouse; a tap on touch screens.
  const track = (e) => {
    pointer = { x: e.clientX, y: e.clientY };
    if (!armed && phase === 'rest' && !over(pointer)) armed = true;
  };
  ['pointermove', 'pointerover', 'pointerdown'].forEach((type) =>
    window.addEventListener(type, track, { capture: true, passive: true }));
  el.addEventListener('pointerenter', () => { if (armed) play(); });
  el.addEventListener('click', play);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && phase === 'busy') reset();
  });

  // On load he slides out from behind the tile into his spot.
  place(spots().hide);
  el.classList.add('is-on');
  if (reduce.matches) {
    rest();
  } else {
    setTimeout(async () => {
      if (phase !== 'intro') return;
      const ok = await move(spots().rest, 520, 0, 'cubic-bezier(.2,.8,.3,1)');
      if (ok && phase === 'intro') { rest(); blink(); }
    }, 900);
  }
})();
