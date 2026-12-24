/* 답안지 배치, 판독, 채점. 브라우저와 Node(시험용)에서 함께 쓴다. */
(function (root) {
  const PAGE = { w: 850, h: 1202 };          // A4 비율
  const MARK = 34;                            // 모서리 검은 사각형
  const CORNERS = [[50, 50], [800, 50], [800, 1152], [50, 1152]]; // TL TR BR BL
  const ORIENT = { x: 385, y: 42, w: 80, h: 16 };                // 위쪽 방향 막대
  const CODE = [560, 600, 640];               // 답안지 크기 표시 칸 (20/50/100)
  const SIZES = [20, 50, 100];
  const LETTERS = 'ABCDE';
  const VERSIONS = 'ABCDE';
  const R = 10;
  const ID_DIGITS = 10;
  // 위치 보정용 기준점 격자 (3열 x 5행). 네 모서리는 큰 사각형, 위쪽 가운데는 방향 막대, 나머지는 작은 사각형.
  const NX = [50, 425, 800], NY = [50, 256, 462, 807, 1152], MINI = 18;
  const isCorner = (i, j) => i !== 1 && (j === 0 || j === NY.length - 1);
  const isBarNode = (i, j) => i === 1 && j === 0;

  function layout(size) {
    const id = [];
    for (let c = 0; c < ID_DIGITS; c++) {
      const col = [];
      for (let d = 0; d < 10; d++) col.push({ x: 100 + c * 28, y: 200 + d * 25 });
      id.push(col);
    }
    const version = [...VERSIONS].map((_, i) => ({ x: 420 + i * 40, y: 215 }));
    const conf = {
      20: { cols: 2, rows: 10, x: [150, 500], y: 500, dy: 52, dx: 40 },
      50: { cols: 2, rows: 25, x: [150, 500], y: 490, dy: 26, dx: 36 },
      100: { cols: 4, rows: 25, x: [102, 287, 472, 657], y: 490, dy: 26, dx: 26 },
    }[size];
    const q = [];
    for (let i = 0; i < size; i++) {
      const c = Math.floor(i / conf.rows), r = i % conf.rows;
      q.push([...LETTERS].map((_, k) => ({ x: conf.x[c] + k * conf.dx, y: conf.y + r * conf.dy })));
    }
    return { size, id, version, q };
  }

  function sheetSVG(size, title) {
    const L = layout(size);
    const esc = s => String(s).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
    let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE.w} ${PAGE.h}" width="${PAGE.w}" height="${PAGE.h}" font-family="sans-serif">` +
      `<rect width="${PAGE.w}" height="${PAGE.h}" fill="#fff"/>`;
    const rect = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#000"/>`;
    const text = (x, y, t, fs = 14, anchor = 'start', fill = '#000') =>
      `<text x="${x}" y="${y}" font-size="${fs}" text-anchor="${anchor}" fill="${fill}">${esc(t)}</text>`;
    const bubble = (p, label) =>
      `<circle cx="${p.x}" cy="${p.y}" r="${R}" fill="none" stroke="#555" stroke-width="1.2"/>` +
      text(p.x, p.y + 3.5, label, 10, 'middle', '#999');
    for (const [x, y] of CORNERS) s += rect(x - MARK / 2, y - MARK / 2, MARK, MARK);
    s += rect(ORIENT.x, ORIENT.y, ORIENT.w, ORIENT.h);
    NX.forEach((x, i) => NY.forEach((y, j) => { if (!isCorner(i, j) && !isBarNode(i, j)) s += rect(x - MINI / 2, y - MINI / 2, MINI, MINI); }));
    s += rect(CODE[SIZES.indexOf(size)] - 9, 41, 18, 18);
    s += text(425, 100, title || '답안지', 22, 'middle');
    const line = (x1, x2) => `<line x1="${x1}" y1="145" x2="${x2}" y2="145" stroke="#000" stroke-width="1"/>`;
    s += text(90, 140, '이름') + line(128, 330) + text(350, 140, '반') + line(375, 480) + text(505, 140, '날짜') + line(545, 720);
    s += text(90, 175, '학번 (10자리, 남는 앞칸은 0)', 13);
    L.id.forEach(col => col.forEach((p, d) => (s += bubble(p, d))));
    s += text(400, 195, '시험 유형', 13);
    L.version.forEach((p, i) => (s += bubble(p, VERSIONS[i])));
    s += text(400, 290, '● 처럼 진하게 칠하세요.', 13);
    s += text(400, 312, '고칠 때는 깨끗이 지우세요.', 13);
    s += text(400, 334, '검은 사각형은 하나도 가리지 마세요.', 13);
    L.q.forEach((bs, i) => {
      s += text(bs[0].x - 17, bs[0].y + 4, i + 1, 11, 'end');
      bs.forEach((p, k) => (s += bubble(p, LETTERS[k])));
    });
    return s + '</svg>';
  }

  /* ---------- 영상 처리 ---------- */
  function toGray(rgba, w, h) {
    const g = new Uint8ClampedArray(w * h);
    for (let i = 0; i < w * h; i++) g[i] = (rgba[4 * i] * 77 + rgba[4 * i + 1] * 150 + rgba[4 * i + 2] * 29) >> 8;
    return g;
  }

  // 주변보다 확실히 어두운 픽셀 (그림자에 강한 지역 평균 기준)
  function binarize(g, w, h) {
    const sum = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        row += g[y * w + x];
        sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
      }
    }
    const k = Math.max(20, Math.round(Math.max(w, h) / 16));
    const bin = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - k), y1 = Math.min(h, y + k + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - k), x1 = Math.min(w, x + k + 1);
        const m = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) /
          ((x1 - x0) * (y1 - y0));
        bin[y * w + x] = g[y * w + x] < m * 0.68 ? 1 : 0;
      }
    }
    return bin;
  }

  // 어두운 덩어리 (무게중심, 넓이, 사각형 채움 정도)
  function blobs(bin, w, h) {
    const seen = new Uint8Array(w * h), out = [], stack = new Int32Array(w * h);
    const long = Math.max(w, h), minA = Math.pow(long * 0.008, 2), maxA = Math.pow(long * 0.07, 2);
    for (let start = 0; start < w * h; start++) {
      if (!bin[start] || seen[start]) continue;
      let top = 0, n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
      stack[top++] = start; seen[start] = 1;
      while (top) {
        const p = stack[--top], x = p % w, y = (p / w) | 0;
        n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
        if (x > 0 && bin[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[top++] = p - 1; }
        if (x < w - 1 && bin[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[top++] = p + 1; }
        if (y > 0 && bin[p - w] && !seen[p - w]) { seen[p - w] = 1; stack[top++] = p - w; }
        if (y < h - 1 && bin[p + w] && !seen[p + w]) { seen[p + w] = 1; stack[top++] = p + w; }
      }
      if (n < minA || n > maxA) continue;
      const cx = sx / n, cy = sy / n;
      const a = sxx / n - cx * cx, c = syy / n - cy * cy, b = sxy / n - cx * cy;
      const d = Math.sqrt((a - c) * (a - c) / 4 + b * b), l1 = (a + c) / 2 + d, l2 = (a + c) / 2 - d;
      // 꽉 찬 사각형: n ≈ 12*sqrt(l1*l2)
      const fill = n / (12 * Math.sqrt(Math.max(l1 * l2, 1e-6)));
      if (l2 <= 0 || fill < 0.8 || fill > 1.2) continue;
      out.push({ x: cx, y: cy, area: n, fill, ratio: l1 / l2 });
    }
    return out;
  }

  function findCorners(g, w, h, all) {
    const sq = (all || blobs(binarize(g, w, h), w, h)).filter(s => s.ratio <= 2.6 && s.fill >= 0.85 && s.fill <= 1.15);
    const corners = [[0, 0], [w, 0], [w, h], [0, h]];
    const cand = corners.map(([cx, cy]) => sq
      .filter(s => Math.abs(s.x - cx) < w * 0.5 && Math.abs(s.y - cy) < h * 0.5)
      .sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))
      .slice(0, 6));
    if (cand.some(c => !c.length)) return null;
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const want = 1102 / 750; // 세로/가로
    let best = null, bestScore = 0;
    for (const a of cand[0]) for (const b of cand[1]) for (const c of cand[2]) for (const d of cand[3]) {
      const ar = [a.area, b.area, c.area, d.area];
      if (Math.max(...ar) > 2.2 * Math.min(...ar)) continue;
      const top = dist(a, b), bot = dist(d, c), left = dist(a, d), right = dist(b, c);
      const ratio = (left + right) / (top + bot);
      if (ratio < want * 0.78 || ratio > want * 1.25) continue;
      if (Math.min(top, bot) / Math.max(top, bot) < 0.8 || Math.min(left, right) / Math.max(left, right) < 0.8) continue;
      // 표시 크기와 답안지 너비의 비율 (34/750)
      const side = Math.sqrt(ar.reduce((x, y) => x + y) / 4) / ((top + bot) / 2);
      if (side < 0.032 || side > 0.062) continue;
      const score = (top + bot) * (left + right);
      if (score > bestScore) { bestScore = score; best = [a, b, c, d]; }
    }
    return best;
  }

  // 페이지 좌표 → 영상 좌표 사영 변환
  function homography(src, dst) {
    const A = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], u = dst[i].x, v = dst[i].y;
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
    }
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      for (let r = 0; r < 8; r++) {
        if (r === c) continue;
        const f = A[r][c] / A[c][c];
        for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
      }
    }
    const H = A.map((row, i) => row[8] / row[i]);
    return (x, y) => {
      const d = H[6] * x + H[7] * y + 1;
      return [(H[0] * x + H[1] * y + H[2]) / d, (H[3] * x + H[4] * y + H[5]) / d];
    };
  }

  // 기준점을 하나씩 찾아, 휜 종이만큼의 어긋남을 구역별로 보정하는 좌표 변환을 만든다
  function meshWarp(all, order) {
    const H = homography(CORNERS, order);
    const res = NX.map(() => NY.map(() => null));
    for (const i of [0, 2]) for (const j of [0, NY.length - 1]) res[i][j] = [0, 0];
    const near = (i, j) => [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].map(([a, b]) => res[a] && res[a][b]).filter(Boolean);
    const avg = list => list.length ? [0, 1].map(k => list.reduce((s, v) => s + v[k], 0) / list.length) : [0, 0];
    let missing = 0, bar = false;
    for (const i of [0, 2, 1]) for (let j = 0; j < NY.length; j++) {
      if (isCorner(i, j)) continue;
      const x = NX[i], y = NY[j], [u, v] = H(x, y), [du, dv] = avg(near(i, j));
      const [u1, v1] = H(x + 1, y), [u2, v2] = H(x, y + 1);
      const unit = Math.sqrt(Math.abs((u1 - u) * (v2 - v) - (v1 - v) * (u2 - u)));  // 페이지 1단위의 픽셀 수
      const want = (isBarNode(i, j) ? ORIENT.w * ORIENT.h : MINI * MINI) * unit * unit;
      let best = null, bd = 35 * unit;
      for (const b of all) {
        if (b.area < want * 0.55 || b.area > want * 1.8 || (isBarNode(i, j) ? b.ratio < 6 : b.ratio > 2.6)) continue;
        const d = Math.hypot(b.x - u - du, b.y - v - dv);
        if (d < bd) { bd = d; best = b; }
      }
      if (best) { res[i][j] = [best.x - u, best.y - v]; if (isBarNode(i, j)) bar = true; }
      else missing++;
    }
    for (let i = 0; i < NX.length; i++) for (let j = 0; j < NY.length; j++) if (!res[i][j]) res[i][j] = avg(near(i, j));
    const T = (x, y) => {
      const i = x < NX[1] ? 0 : 1;
      let j = 0;
      while (j < NY.length - 2 && y >= NY[j + 1]) j++;
      const a = (x - NX[i]) / (NX[i + 1] - NX[i]), b = (y - NY[j]) / (NY[j + 1] - NY[j]);
      const [u, v] = H(x, y);
      const mix = k => (1 - a) * (1 - b) * res[i][j][k] + a * (1 - b) * res[i + 1][j][k] +
        (1 - a) * b * res[i][j + 1][k] + a * b * res[i + 1][j + 1][k];
      return [u + mix(0), v + mix(1)];
    };
    return { T, missing, bar };
  }

  // 반지름 r(페이지 단위) 원 안의 밝기들
  function sample(g, w, h, T, x, y, r) {
    const v = [];
    for (let dy = -r; dy <= r; dy += r / 5) for (let dx = -r; dx <= r; dx += r / 5) {
      if (dx * dx + dy * dy > r * r) continue;
      const [u, t] = T(x + dx, y + dy), i = Math.round(u), j = Math.round(t);
      if (i >= 0 && j >= 0 && i < w && j < h) v.push(g[j * w + i]);
    }
    return v;
  }
  const mean = a => a.reduce((s, x) => s + x, 0) / (a.length || 1);

  function darkness(g, w, h, T, p, black, rad = R) {
    const around = sample(g, w, h, T, p.x, p.y, rad * 1.9).sort((a, b) => a - b);
    const paper = around[Math.floor(around.length * 0.85)] || 255;
    const inner = mean(sample(g, w, h, T, p.x, p.y, rad * 0.72));
    return Math.max(0, Math.min(1, (paper - inner) / Math.max(40, paper - black)));
  }

  function marks(d) {
    const max = Math.max(...d);
    const on = d.map(x => x >= 0.27 && x >= max * 0.55);
    const unsure = d.some((x, i) => (x > 0.18 && x < 0.34) || (!on[i] && x >= 0.27));
    return { on, unsure };
  }

  // 반환: {ok, size, id, version, answers[], flags[], corners} 또는 {ok:false, reason}
  function readSheet(g, w, h) {
    const own = readOwn(g, w, h);
    if (own.ok || !api.readZip) return own;
    return api.readZip(g, w, h) || own;      // 기존 50문항 답안지
  }
  function readOwn(g, w, h) {
    const all = blobs(binarize(g, w, h), w, h);
    const c = findCorners(g, w, h, all);
    if (!c) return { ok: false, reason: '네 모서리를 찾지 못했습니다' };
    let order = c, m = meshWarp(all, order);
    if (!m.bar) {                          // 거꾸로 찍은 경우
      order = [c[2], c[3], c[0], c[1]];
      m = meshWarp(all, order);
      if (!m.bar) return { ok: false, reason: '답안지 방향 표시를 찾지 못했습니다' };
    }
    if (m.missing) return { ok: false, reason: '기준점이 가려졌거나 종이가 많이 휘었습니다' };
    const T = m.T;
    const paperAt = () => mean(sample(g, w, h, T, ORIENT.x - 25, ORIENT.y + 8, 7));
    const black = mean(CORNERS.map(([x, y]) => mean(sample(g, w, h, T, x, y, 9))));
    const paper = paperAt();
    const code = CODE.map(x => (paper - mean(sample(g, w, h, T, x, 50, 6))) / Math.max(40, paper - black));
    const si = code.indexOf(Math.max(...code));
    if (code[si] < 0.5) return { ok: false, reason: '답안지 종류를 읽지 못했습니다' };
    const L = layout(SIZES[si]);
    const flags = [];
    const read = (bubbles) => marks(bubbles.map(p => darkness(g, w, h, T, p, black)));

    let id = '';
    for (const col of L.id) {
      const m = read(col), idx = m.on.map((v, i) => (v ? i : -1)).filter(i => i >= 0);
      id += idx.length === 1 ? idx[0] : '?';
    }
    if (id.includes('?')) flags.push('학번');
    const vm = read(L.version), vi = vm.on.map((v, i) => (v ? VERSIONS[i] : '')).join('');
    if (vi.length > 1) flags.push('유형');
    const answers = L.q.map((bs, i) => {
      const m = read(bs);
      if (m.unsure) flags.push(i + 1);
      return m.on.map((v, k) => (v ? LETTERS[k] : '')).join('');
    });
    // 사진 위 표시와 손글씨 이름 오려내기에 쓰는 영상 좌표
    const pos = L.q.map(bs => bs.map(p => T(p.x, p.y)));
    const u = T(L.q[0][0].x + R, L.q[0][0].y), v = pos[0][0];
    const radius = Math.hypot(u[0] - v[0], u[1] - v[1]);
    const NW = 200, NH = 38, nameImg = new Uint8ClampedArray(NW * NH);
    for (let y = 0; y < NH; y++) for (let x = 0; x < NW; x++) {
      const [px, py] = T(129 + x, 105 + y), i = Math.round(px), j = Math.round(py);
      nameImg[y * NW + x] = i >= 0 && j >= 0 && i < w && j < h ? g[j * w + i] : 255;
    }
    return { pos, radius, nameImg: { w: NW, h: NH, data: nameImg }, ok: true, size: SIZES[si], id, version: vi.length === 1 ? vi : (vi ? '?' : 'A'), answers, flags, corners: order };
  }

  /* ---------- 채점 ---------- */
  const norm = s => [...new Set(String(s).toUpperCase().replace(/[^A-E]/g, ''))].sort().join('');

  // "AC" 또는 "AC, A:0.5" → [{m:'AC',p:1},{m:'A',p:.5}]
  function parseKey(str, defPts) {
    return String(str || '').split(',').map(t => {
      const [m, p] = t.split(':');
      return { m: norm(m), p: p === undefined || isNaN(parseFloat(p)) ? defPts : parseFloat(p) };
    }).filter(a => a.m);
  }

  function grade(quiz, paper) {
    const key = quiz.keys[paper.version];
    if (!key || !key.slice(0, quiz.n).some(k => parseKey(k, 1).length)) return null; // 해당 유형 정답 없음
    let score = 0, max = 0;
    const items = [];
    const pts_ = (quiz.pts && quiz.pts[paper.version]) || [];   // 문항별 배점
    for (let i = 0; i < quiz.n; i++) {
      const alts = parseKey(key[i], pts_[i] >= 0 && pts_[i] !== null && pts_[i] !== '' ? Number(pts_[i]) : (quiz.points ?? 1));
      if (!alts.length) { items.push(null); continue; }   // 정답이 빈 문항은 채점 제외
      const got = norm(paper.answers[i] || '');
      const hit = alts.find(a => a.m === got);
      const pts = hit ? hit.p : 0;
      score += pts; max += alts[0].p;
      items.push({ got, pts, full: !!hit && pts >= alts[0].p, right: alts[0].m, max: alts[0].p });
    }
    return { score: Math.round(score * 100) / 100, max: Math.round(max * 100) / 100, items };
  }

  // 문항별 정답률, 변별도(상위27% - 하위27%), 응답 분포. 문항 순서는 유형별로 따로 계산.
  function analyze(quiz, papers, version) {
    const g = papers.filter(p => p.version === version).map(p => ({ p, r: grade(quiz, p) })).filter(x => x.r);
    g.sort((a, b) => b.r.score - a.r.score);
    const k = Math.max(1, Math.round(g.length * 0.27));
    const rate = (set, i) => set.filter(x => x.r.items[i] && x.r.items[i].full).length / set.length;
    const out = [];
    for (let i = 0; i < quiz.n && g.length; i++) {
      if (!g[0].r.items[i]) continue;
      const dist = {};
      for (const x of g) { const a = x.r.items[i].got || '무응답'; dist[a] = (dist[a] || 0) + 1; }
      out.push({ q: i + 1, correct: rate(g, i), disc: g.length >= 4 ? rate(g.slice(0, k), i) - rate(g.slice(-k), i) : null, dist });
    }
    return { count: g.length, items: out };
  }

  const api = { blobs, binarize, sample, darkness, marks, PAGE, CORNERS, SIZES, LETTERS, VERSIONS, ID_DIGITS, layout, sheetSVG, toGray, findCorners, homography, readSheet, parseKey, grade, analyze, norm };
  if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(this);
