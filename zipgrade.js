/* 기존에 쓰던 50문항 답안지(ZipGrade 양식) 판독. 좌표는 실물 사진을 펴서 잰 값. */
(function (root, C) {
  // 페이지 좌표: 왼쪽 위 표시 (0,0), 오른쪽 아래 표시 (500,870)
  const CORN = [[0, 0], [500, 0], [500, 870], [0, 870]];
  const INNER = [[198, 121], [336, 121], [4, 435], [499, 432], [198, 477.5], [335.5, 477], [197, 833.5], [335.5, 833.5]];
  const CODE = [[494, 640], [488, 657], [501, 670], [488, 685], [501, 700]];   // 50문항 양식 표시
  const R = 9, ID_COLS = [83.5, 105, 127, 148.5, 170.5];
  const Y_UP = [150, 182, 214, 246.5, 280, 311.5, 344.5, 377, 409.5, 441];
  const Y_LOW = [509, 542, 574, 606.5, 640, 672, 705.5, 739, 772, 805];
  const X = [[82.5, 104.5, 126.5, 148, 169.5], [222.3, 243.3, 265.3, 287.2, 309], [360.5, 381.7, 403.7, 425.7, 448]];
  // [열, 줄 높이] : 1-10, 11-20, 21-30, 31-40, 41-50
  const BLOCKS = [[0, Y_LOW], [1, Y_UP], [1, Y_LOW], [2, Y_UP], [2, Y_LOW]];
  const VERSION_Y = [150, 190, 230.5, 271, 311.5];

  function solve(A) {
    const n = A.length;
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = A[r][c] / A[c][c];
        for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
      }
    }
    return A.map((row, i) => row[n] / row[i]);
  }

  // 표시들에서 잰 어긋남을 부드럽게 보간해 휜 종이를 보정 (thin plate spline)
  function warp(H, pts, res) {
    const U = r2 => (r2 > 0 ? r2 * Math.log(r2) : 0);
    const P = pts.map(([x, y]) => [x / 500, y / 500]), n = P.length;
    const coef = [0, 1].map(k => {
      const A = P.map((a, i) => [...P.map(b => U((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) + (a === b ? 1e-3 : 0)), 1, a[0], a[1], res[i][k]]);
      for (let j = 0; j < 3; j++) A.push([...P.map(a => [1, a[0], a[1]][j]), 0, 0, 0, 0]);
      return solve(A);
    });
    return (x, y) => {
      const u = x / 500, v = y / 500, base = H(x, y);
      const phi = P.map(a => U((u - a[0]) ** 2 + (v - a[1]) ** 2));
      return base.map((b, k) => {
        let s = coef[k][n] + coef[k][n + 1] * u + coef[k][n + 2] * v;
        for (let i = 0; i < n; i++) s += coef[k][i] * phi[i];
        return b + s;
      });
    };
  }

  const mean = a => a.reduce((s, x) => s + x, 0) / (a.length || 1);

  function locate(g, w, h, all) {
    const sq = all.filter(s => s.ratio <= 3.2 && s.fill >= 0.84 && s.fill <= 1.16);
    const cand = [[0, 0], [w, 0], [w, h], [0, h]].map(([cx, cy]) => sq
      .filter(s => Math.abs(s.x - cx) < w * 0.5 && Math.abs(s.y - cy) < h * 0.5)
      .sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy)).slice(0, 9));
    if (cand.some(c => !c.length)) return null;
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const quads = [];
    for (const a of cand[0]) for (const b of cand[1]) for (const c of cand[2]) for (const d of cand[3]) {
      const ar = [a.area, b.area, c.area, d.area];
      if (Math.max(...ar) > 2.8 * Math.min(...ar)) continue;
      const t = dist(a, b), bt = dist(d, c), l = dist(a, d), r = dist(b, c);
      if (Math.min(t, bt) / Math.max(t, bt) < 0.75 || Math.min(l, r) / Math.max(l, r) < 0.75) continue;
      const ratio = (l + r) / (t + bt), upright = ratio > 1.4 && ratio < 2.2, side = ratio > 0.45 && ratio < 0.72;
      if (!upright && !side) continue;
      quads.push({ q: [a, b, c, d], turns: upright ? [0, 2] : [1, 3], size: (t + bt) * (l + r), area: mean(ar) });
    }
    quads.sort((a, b) => b.size - a.size);
    let tries = 0;
    for (const { q, turns, size, area } of quads) {
      if (++tries > 300) break;
      for (const k of turns) {
        const order = [0, 1, 2, 3].map(i => q[(i + k) % 4]);
        const H = C.homography(CORN, order);
        const [u, v] = H(250, 435), [u1, v1] = H(251, 435), [u2, v2] = H(250, 436);
        const unit = Math.sqrt(Math.abs((u1 - u) * (v2 - v) - (v1 - v) * (u2 - u)));
        if (area < 180 * unit * unit || area > 800 * unit * unit) continue;
        const res = CORN.map(() => [0, 0]);
        let ok = true;
        for (const [x, y] of INNER) {
          const [pu, pv] = H(x, y);
          let best = null, bd = 22 * unit;
          for (const s of sq) {
            if (s.area < area * 0.45 || s.area > area * 1.9) continue;
            const d = Math.hypot(s.x - pu, s.y - pv);
            if (d < bd) { bd = d; best = s; }
          }
          if (!best) { ok = false; break; }
          res.push([best.x - pu, best.y - pv]);
        }
        if (!ok) continue;
        const T = warp(H, [...CORN, ...INNER], res);
        const paper = mean(C.sample(g, w, h, T, 468, 670, 6));
        if (CODE.every(([x, y]) => mean(C.sample(g, w, h, T, x, y, 3)) < paper * 0.6)) return { T, order, paper };
      }
    }
    return null;
  }

  function read(g, w, h) {
    const found = locate(g, w, h, C.blobs(C.binarize(g, w, h), w, h));
    if (!found) return null;
    const { T, order } = found;
    const black = mean([...CORN, ...INNER].map(([x, y]) => mean(C.sample(g, w, h, T, x, y, 3))));
    const flags = [];
    const bubble = (x, y) => C.darkness(g, w, h, T, { x, y }, black, R);
    const readRow = list => C.marks(list.map(([x, y]) => bubble(x, y)));

    // 학번 5자리: 줄 1..9, 0
    const digits = ID_COLS.map(x => {
      const m = readRow(Y_UP.map(y => [x, y]));
      const hit = m.on.map((v, i) => (v ? (i + 1) % 10 : -1)).filter(i => i >= 0);
      return hit.length === 0 ? ' ' : hit.length === 1 ? String(hit[0]) : '?';
    }).join('').trim();
    let id = '?';
    if (/^\d+$/.test(digits)) id = digits.padStart(C.ID_DIGITS, '0');
    else flags.push('학번');

    const vm = readRow(VERSION_Y.map(y => [19.5, y]));
    const vi = vm.on.map((v, i) => (v ? C.VERSIONS[i] : '')).join('');
    if (vi.length > 1) flags.push('유형');

    const answers = [], pos = [];
    for (let i = 0; i < 50; i++) {
      const [col, ys] = BLOCKS[Math.floor(i / 10)], y = ys[i % 10];
      const list = X[col].map(x => [x, y]), m = readRow(list);
      if (m.unsure) flags.push(i + 1);
      answers.push(m.on.map((v, k) => (v ? C.LETTERS[k] : '')).join(''));
      pos.push(list.map(([x, yy]) => T(x, yy)));
    }
    const u = T(X[0][0] + R, Y_LOW[0]), v = pos[0][0];
    const NW = 300, NH = 80, nameImg = new Uint8ClampedArray(NW * NH);
    for (let y = 0; y < NH; y++) for (let x = 0; x < NW; x++) {
      const [px, py] = T(120 + x, 10 + y), i = Math.round(px), j = Math.round(py);
      nameImg[y * NW + x] = i >= 0 && j >= 0 && i < w && j < h ? g[j * w + i] : 255;
    }
    return { ok: true, zip: true, size: 50, id, version: vi.length === 1 ? vi : (vi ? '?' : 'A'), answers, flags, corners: order,
      pos, radius: Math.hypot(u[0] - v[0], u[1] - v[1]), nameImg: { w: NW, h: NH, data: nameImg } };
  }

  C.readZip = read;
  if (typeof module !== 'undefined') module.exports = C;
})(this, typeof module !== 'undefined' ? require('./core.js') : this.Core);
