/* 화면과 저장. 모든 데이터는 이 기기(IndexedDB)에만 저장한다. */
'use strict';
const C = Core;
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
let data = { quizzes: [], students: {} };
let stopCamera = () => {};

/* ---------- 저장 ---------- */
const dbp = new Promise((res, rej) => {
  const r = indexedDB.open('quizgrader', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function load() {
  const db = await dbp;
  return new Promise(res => {
    const r = db.transaction('kv').objectStore('kv').get('data');
    r.onsuccess = () => res(r.result);
  });
}
async function save() {
  const db = await dbp;
  const t = db.transaction('kv', 'readwrite');
  t.objectStore('kv').put(data, 'data');
  t.onerror = t.onabort = () => alert('저장에 실패했습니다. 저장 공간을 확인하세요.');
}

/* ---------- 공통 ---------- */
function view(title, html) {
  stopCamera();
  $('#title').textContent = title;
  $('#main').innerHTML = html;
  window.scrollTo(0, 0);
}
function on(sel, fn) { document.querySelectorAll(sel).forEach(e => (e.onclick = () => fn(e))); }
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}
function csv(rows) {
  const cell = v => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s;          // 엑셀 수식 실행 방지
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n');
}
const nameOf = id => data.students[id] || '';

/* ---------- 첫 화면 ---------- */
function home() {
  view('퀴즈 채점기', `
    <div class="card"><button id="new">+ 새 시험</button>
      ${data.quizzes.map((q, i) => `<div><button class="sub" data-q="${i}">${esc(q.name)} · ${q.n}문항 · ${q.papers.length}장</button></div>`).join('')}
    </div>
    <div class="card"><b>답안지 인쇄</b> (A4, 배율 100%)<br>
      ${C.SIZES.map(s => `<button class="sub" data-print="${s}">${s}문항용</button>`).join('')}</div>
    <div class="card"><b>학생 명단</b> (${Object.keys(data.students).length}명)<br>
      한 줄에 <code>학번,이름</code><br>
      <input type="file" id="roster" accept=".csv,.txt"></div>
    <div class="card"><b>백업</b><br><button class="sub" id="backup">백업 파일 저장</button>
      <label class="btn sub">백업 불러오기<input type="file" id="restore" accept=".json" hidden></label></div>`);
  $('#new').onclick = () => {
    data.quizzes.unshift({ name: '새 시험 ' + new Date().toLocaleDateString('ko-KR'), size: 20, n: 20, points: 1, keys: {}, papers: [] });
    save(); edit(data.quizzes[0]);
  };
  on('[data-q]', e => quizView(data.quizzes[+e.dataset.q]));
  on('[data-print]', e => { $('#print').innerHTML = C.sheetSVG(+e.dataset.print, '답안지'); window.print(); });
  $('#roster').onchange = async e => {
    const buf = await e.target.files[0].arrayBuffer();
    let text = new TextDecoder('utf-8').decode(buf);
    if (text.includes('\ufffd')) text = new TextDecoder('euc-kr').decode(buf);   // 한글 엑셀 CSV
    let n = 0;
    for (const line of text.split(/\r?\n/)) {
      const [id, ...rest] = line.split(',').map(x => x.trim().replace(/^"|"$/g, ''));
      if (/^\d{1,10}$/.test(id) && rest.join('')) { data.students[id.padStart(C.ID_DIGITS, '0')] = rest.join(' ').trim(); n++; }
    }
    save(); alert(n + '명을 불러왔습니다.'); home();
  };
  $('#backup').onclick = () => download('quizgrader-backup.json', JSON.stringify(data), 'application/json');
  $('#restore').onchange = async e => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      if (!Array.isArray(d.quizzes) || typeof d.students !== 'object') throw 0;
      for (const q of d.quizzes) {
        if (!C.SIZES.includes(q.size) || !Number.isInteger(q.n) || !Array.isArray(q.papers)) throw 0;
        for (const p of q.papers) {
          p.img = jpg(p.img); p.nameImg = jpg(p.nameImg);
          if (typeof p.id !== 'string' || !Array.isArray(p.answers) || !Array.isArray(p.flags)) throw 0;
          if (p.pos && !(Array.isArray(p.pos) && p.pos.every(row => Array.isArray(row) && row.every(xy => Array.isArray(xy) && xy.every(Number.isFinite))))) delete p.pos;
        }
      }
      if (!confirm('현재 데이터를 백업 내용으로 바꿀까요?')) return;
      data = d; save(); home();
    } catch (_) { alert('백업 파일이 올바르지 않습니다.'); }
  };
}

/* ---------- 시험 ---------- */
function quizView(q) {
  view(q.name, `
    <div class="card">
      <button id="scan">📷 채점하기</button><button class="sub" id="edit">정답·설정</button>
      <button class="sub" id="stats">문항 분석</button><button id="xlsx">📊 엑셀 저장</button><button class="sub" id="export">CSV 내보내기</button>
      <button class="sub" id="back">← 목록</button>
    </div>
    ${q.papers.some(p => issues(q, p).length) ? `<div class="card warn">⚠️ 확인 필요 ${q.papers.filter(p => issues(q, p).length).length}장</div>` : ''}
    ${roster() && q.papers.length && missingStudents(q).length ? `<div class="card">미제출 ${missingStudents(q).length}명: ${missingStudents(q).map(id => esc(nameOf(id))).join(', ')}</div>` : ''}
    <div class="card"><table><tr><th>학번</th><th>이름</th><th>유형</th><th>점수</th></tr>
      ${q.papers.map((p, i) => {
        const r = C.grade(q, p);
        const w = issues(q, p);
        return `<tr data-p="${i}"><td>${esc(p.id)}${w.length ? `<br><span class="warn">⚠️ ${esc(w.join(', '))}</span>` : ''}</td><td>${esc(nameOf(p.id))}${jpg(p.nameImg) ? `<br><img class="name-img" src="${jpg(p.nameImg)}" alt="손글씨 이름">` : ''}</td><td>${esc(p.version)}</td><td>${scoreText(r) || '정답 없음'}</td></tr>`;
      }).join('')}
    </table>${q.papers.length ? '<p>줄을 누르면 확인·수정합니다. ⚠️ 는 확인이 필요한 답안지입니다.</p>' : '아직 채점한 답안지가 없습니다.'}</div>
    <div class="card"><button class="danger" id="del">이 시험 삭제</button></div>`);
  $('#back').onclick = home;
  $('#edit').onclick = () => edit(q);
  $('#scan').onclick = () => scan(q, p => addPaper(q, p));
  $('#stats').onclick = () => stats(q);
  $('#del').onclick = () => {
    if (!confirm('시험과 채점 결과를 삭제할까요?')) return;
    data.quizzes.splice(data.quizzes.indexOf(q), 1); save(); home();
  };
  $('#xlsx').onclick = () => {
    const bad = q.papers.filter(p => issues(q, p).length).length;
    if (bad && !confirm(`확인이 필요한 답안지가 ${bad}장 있습니다. 그대로 저장할까요? ('확인 사항' 열에 표시됩니다)`)) return;
    download(q.name.replace(/[^\w가-힣 -]/g, '_') + '.xlsx', workbook(q), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };
  $('#export').onclick = () => {
    const rows = [['학번', '이름', '유형', '점수', '만점', ...Array.from({ length: q.n }, (_, i) => 'Q' + (i + 1))]];
    for (const p of q.papers) {
      const r = C.grade(q, p);
      rows.push([p.id, nameOf(p.id), p.version, r ? r.score : '', r ? r.max : '', ...p.answers.slice(0, q.n)]);
    }
    download(q.name.replace(/[^\w가-힣 -]/g, '_') + '.csv', csv(rows), 'text/csv');
  };
  on('[data-p]', e => review(q, +e.dataset.p));
}

function edit(q, ver = 'A') {
  const key = (q.keys[ver] = q.keys[ver] || []);
  q.pts = q.pts || {};
  const pts = (q.pts[ver] = q.pts[ver] || []);
  view('정답·설정', `
    <div class="card">
      시험 이름 <input id="name" value="${esc(q.name)}"><br><br>
      답안지 <select id="size">${C.SIZES.map(s => `<option ${s === q.size ? 'selected' : ''}>${s}</option>`).join('')}</select>문항용
      · 문항 수 <input id="n" type="number" min="1" max="${q.size}" value="${q.n}" style="width:80px">
      · 문항당 배점 <input id="pts" type="number" min="0" step="0.5" value="${q.points}" style="width:80px">
    </div>
    <div class="card">유형 ${[...C.VERSIONS].map(v => `<button class="${v === ver ? '' : 'sub'}" data-v="${v}">${v}</button>`).join('')}
      <button class="sub" id="scankey">📷 정답지 찍어서 입력</button>
      <p><b>총점 <span id="total"></span>점</b> · 오른쪽 칸에 문항별 배점 (비우면 기본 배점)</p>
      <p>버튼을 여러 개 누르면 <b>모두 칠해야</b> 정답입니다.<br>입력칸: <code>A, B</code> = 둘 다 인정 · <code>AC, A:0.5</code> = 부분 점수</p>
      ${Array.from({ length: q.n }, (_, i) => `<div class="keyrow"><b>${i + 1}</b>${[...C.LETTERS].map(l => `<button class="sub" data-i="${i}" data-l="${l}">${l}</button>`).join('')}<input data-k="${i}" value="${esc(key[i] || '')}"><input class="pt" data-pt="${i}" type="number" min="0" step="0.5" value="${esc(pts[i] ?? '')}" placeholder="${esc(q.points)}" aria-label="${i + 1}번 배점">점</div>`).join('')}
    </div>
    <div class="card"><button id="done">저장하고 돌아가기</button></div>`);
  const total = () => {
    const r = C.grade(q, { version: ver, answers: [] });
    $('#total').textContent = r ? num(r.max) : 0;
  };
  const paint = () => {
    document.querySelectorAll('[data-l]').forEach(b => {
      const first = C.parseKey(key[+b.dataset.i], 1)[0];
      b.className = first && first.m.includes(b.dataset.l) ? '' : 'sub';
    });
    total();
  };
  paint();
  document.querySelectorAll('[data-pt]').forEach(inp => (inp.oninput = () => {
    const v = parseFloat(inp.value);
    pts[+inp.dataset.pt] = v >= 0 ? v : null; save(); total();
  }));
  on('[data-l]', b => {
    const i = +b.dataset.i;
    const [head = '', ...rest] = (key[i] || '').split(',');
    let m = C.norm(head.split(':')[0]);
    m = m.includes(b.dataset.l) ? m.replace(b.dataset.l, '') : C.norm(m + b.dataset.l);
    const suffix = head.includes(':') ? ':' + head.split(':')[1] : '';
    key[i] = [m ? m + suffix : '', ...rest.map(x => x.trim())].filter(Boolean).join(', ');
    document.querySelector(`[data-k="${i}"]`).value = key[i];
    paint(); save();
  });
  document.querySelectorAll('[data-k]').forEach(inp => (inp.onchange = () => { key[+inp.dataset.k] = inp.value.toUpperCase(); inp.value = key[+inp.dataset.k]; paint(); save(); }));
  $('#name').onchange = e => { q.name = e.target.value || q.name; save(); };
  $('#pts').onchange = e => { q.points = parseFloat(e.target.value) || 1; save(); edit(q, ver); };
  const setN = n => { q.n = Math.max(1, Math.min(q.size, Math.round(n) || q.size)); save(); edit(q, ver); };
  $('#n').onchange = e => setN(+e.target.value);
  $('#size').onchange = e => {
    if (q.papers.length) { alert('채점한 답안지가 있어 답안지 종류를 바꿀 수 없습니다.'); return edit(q, ver); }
    q.size = +e.target.value; setN(q.size);
  };
  on('[data-v]', b => edit(q, b.dataset.v));
  $('#scankey').onclick = () => scan(q, p => {
    for (let i = 0; i < q.n; i++) key[i] = p.answers[i];
    save(); edit(q, ver);
    if (p.flags.length) alert('확인이 필요한 항목: ' + p.flags.join(', '));
    return true;
  }, () => edit(q, ver));
  $('#done').onclick = () => quizView(q);
}

/* ---------- 카메라 채점 ---------- */
function readFrom(source, sw, sh) {
  const k = Math.min(1, 1600 / Math.max(sw, sh));
  const cv = document.createElement('canvas');
  cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, cv.width, cv.height);
  const g = C.toGray(ctx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height);
  return { result: C.readSheet(g, cv.width, cv.height), canvas: cv };
}
function thumb(cv) {
  const k = Math.min(1, 900 / cv.height);
  const t = document.createElement('canvas');
  t.width = Math.round(cv.width * k); t.height = Math.round(cv.height * k);
  t.getContext('2d').drawImage(cv, 0, 0, t.width, t.height);
  return t.toDataURL('image/jpeg', 0.6);
}
let audio;
function beep() {
  if (!audio) return;
  const o = audio.createOscillator();
  o.frequency.value = 880; o.connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.12);
}

// onPaper 가 true 를 돌려주면 촬영을 끝낸다
function scan(q, onPaper, back = () => quizView(q)) {
  view('채점: ' + q.name, `
    <div class="card"><div id="status">카메라를 켜는 중…</div></div>
    <div class="cam"><video id="v" playsinline muted></video><canvas id="o"></canvas></div>
    <div class="card"><label class="btn sub">사진 선택<input type="file" id="file" accept="image/*" multiple hidden></label>
      <button id="stop">완료</button><p>검은 사각형이 모두 보이게, 밝은 곳에서 답안지를 평평하게 두고 찍으세요.</p></div>`);
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch (_) {}
  const video = $('#v'), over = $('#o');
  let alive = true, stream = null, timer = 0, last = '', done = '', misses = 0;
  stopCamera = () => { alive = false; clearTimeout(timer); if (stream) stream.getTracks().forEach(t => t.stop()); stopCamera = () => {}; };
  const say = t => { const s = $('#status'); if (s) s.textContent = t; };

  const accept = (p, cv) => {
    if (p.size !== q.size) { say(`${p.size}문항용 답안지입니다. 이 시험은 ${q.size}문항용입니다.`); return false; }
    attach(p, cv);
    beep();
    if (onPaper(p) === true) return true;
    const w = issues(q, q.papers[q.papers.length - 1]);
    say(`${w.length ? '⚠️' : '✅'} ${p.id} ${nameOf(p.id)} — ${scoreText(C.grade(q, p)) || '유형 ' + p.version + ' 정답 없음'}${w.length ? ' · ' + w.join(', ') : ''}  (다음 답안지)`);
    return false;
  };

  function tick() {
    if (!alive) return;
    if (video.videoWidth) {
      const { result: p, canvas } = readFrom(video, video.videoWidth, video.videoHeight);
      over.width = canvas.width; over.height = canvas.height;
      const o = over.getContext('2d');
      if (p.ok) {
        misses = 0;
        o.strokeStyle = '#2e2'; o.lineWidth = 6; o.beginPath();
        p.corners.forEach((c, i) => (i ? o.lineTo(c.x, c.y) : o.moveTo(c.x, c.y))); o.closePath(); o.stroke();
        const sig = [p.id, p.version, p.answers.join('.')].join('|');
        // 두 번 연속 같게 읽혀야 기록, 같은 답안지는 다시 기록하지 않음
        if (sig === last && sig !== done) { done = sig; if (accept(p, canvas)) return; }
        last = sig;
      } else if (++misses > 4) { last = ''; say(p.reason); }
    }
    timer = setTimeout(tick, 150);
  }

  (async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1440 } } });
      if (!alive) return s.getTracks().forEach(t => t.stop());
      stream = s; video.srcObject = s; await video.play();
      say('답안지를 비추세요'); tick();
    } catch (e) {
      say('카메라를 열 수 없습니다 (' + e.name + '). 아래 "사진 선택"을 쓰세요.');
    }
  })();

  $('#file').onchange = async e => {
    const failed = [];
    let count = 0;
    for (const f of e.target.files) {
      let bmp;
      try { bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch (_) { failed.push(f.name); continue; }
      const { result: p, canvas } = readFrom(bmp, bmp.width, bmp.height);
      if (!p.ok || p.size !== q.size) { failed.push(f.name); continue; }
      count++;
      if (accept(p, canvas)) return;
    }
    say(`사진 ${count}장 채점` + (failed.length ? `, 실패 ${failed.length}장: ${failed.join(', ')}` : ''));
    e.target.value = '';
  };
  $('#stop').onclick = back;
}

function addPaper(q, p) {
  // 같은 학번이 있어도 덮어쓰지 않는다. 둘 다 남기고 '중복 학번'으로 알린다.
  q.papers.push({ id: p.id, version: p.version, answers: p.answers, flags: p.flags, img: p.img, nameImg: p.nameCrop, pos: p.thumbPos, r: p.thumbR, w: p.thumbW, h: p.thumbH });
  save();
}
function attach(p, cv) {
  p.img = thumb(cv);
  const k = Math.min(1, 900 / cv.height);
  p.thumbW = Math.round(cv.width * k); p.thumbH = Math.round(cv.height * k);
  p.thumbPos = p.pos.map(row => row.map(([x, y]) => [Math.round(x * k), Math.round(y * k)]));
  p.thumbR = Math.round(p.radius * k * 10) / 10;
  const n = document.createElement('canvas'); n.width = p.nameImg.w; n.height = p.nameImg.h;
  const ctx = n.getContext('2d'), d = ctx.createImageData(n.width, n.height);
  p.nameImg.data.forEach((v, i) => { d.data[4 * i] = d.data[4 * i + 1] = d.data[4 * i + 2] = v; d.data[4 * i + 3] = 255; });
  ctx.putImageData(d, 0, 0);
  p.nameCrop = n.toDataURL('image/jpeg', 0.7);
}

/* ---------- 점수 표시와 확인 사항 ---------- */
const num = v => Math.round(v * 100) / 100;
const percent = r => (r && r.max ? Math.round(r.score / r.max * 1000) / 10 : null);
const scoreText = r => (r ? `${num(r.score)} / ${num(r.max)} = ${percent(r) ?? 0}%` : '');
const roster = () => Object.keys(data.students).length > 0;
function issues(q, p) {
  const out = [];
  if (p.id.includes('?') || !p.id) out.push('학번 판독 불가');
  else {
    if (q.papers.filter(x => x.id === p.id).length > 1) out.push('중복 학번');
    if (roster() && !nameOf(p.id)) out.push('명단에 없는 학번');
  }
  if (p.version === '?') out.push('유형 확인');
  const items = p.flags.filter(f => typeof f === 'number' && f <= q.n);
  if (items.length) out.push('문항 ' + items.join('·') + ' 확인');
  return out;
}
const missingStudents = q => Object.keys(data.students).filter(id => !q.papers.some(p => p.id === id)).sort();
const jpg = s => (/^data:image\/jpeg;base64,[\w+/=]+$/.test(s || '') ? s : '');

function overlay(q, p) {
  if (!p.img) return '';
  if (!p.pos) return `<img class="paper-img" src="${jpg(p.img)}" alt="답안지 사진">`;
  const r = C.grade(q, p), R = Number(p.r) || 8;
  let s = '';
  for (let i = 0; r && i < q.n; i++) {
    const it = r.items[i];
    if (!it) continue;
    const ring = (l, color) => {
      const [x, y] = p.pos[i]['ABCDE'.indexOf(l)].map(Number);
      s += `<circle cx="${x}" cy="${y}" r="${R * 1.25}" fill="none" stroke="${color}" stroke-width="${R * 0.35}"/>`;
    };
    for (const l of it.got) ring(l, it.full ? '#0a0' : '#d00');
    const [x, y] = p.pos[i][0].map(Number);
    s += `<text x="${x - R * 3.4}" y="${y + R * 0.6}" font-size="${R * 1.5}" font-weight="bold" text-anchor="middle" fill="${it.full ? '#0a0' : '#d00'}">${it.full ? 'C' : 'X'}</text>`;
  }
  return `<svg class="paper-img" viewBox="0 0 ${Number(p.w)} ${Number(p.h)}"><image href="${jpg(p.img)}" width="${Number(p.w)}" height="${Number(p.h)}"/>${s}</svg>
    `;
}

/* ---------- 엑셀 ---------- */
function workbook(q) {
  const scores = [['학번', '이름', '점수', '만점', '백분율', '유형', '확인 사항']];
  const detail = [['학번', '이름', '유형', ...Array.from({ length: q.n }, (_, i) => 'Q' + (i + 1))]];
  for (const p of [...q.papers].sort((a, b) => a.id.localeCompare(b.id))) {
    const r = C.grade(q, p);
    scores.push([p.id, nameOf(p.id), r ? num(r.score) : '', r ? num(r.max) : '', percent(r) ?? '', p.version, [...issues(q, p), ...(r ? [] : ['정답 없음'])].join(', ')]);
    detail.push([p.id, nameOf(p.id), p.version, ...Array.from({ length: q.n }, (_, i) => (r && r.items[i] ? r.items[i].pts : ''))]);
  }
  for (const id of missingStudents(q)) scores.push([id, nameOf(id), '', '', '', '', '미제출']);
  return XLSX.build([{ name: '성적', rows: scores }, { name: '문항별 점수', rows: detail }]);
}

/* ---------- 확인·수정 ---------- */
function review(q, i) {
  const p = q.papers[i];
  const r = C.grade(q, p), w = issues(q, p);
  view('확인·수정', `
    <div class="card"><h2 class="score">${scoreText(r) || '정답 없음'}</h2>${jpg(p.nameImg) ? `<img class="name-img big" src="${jpg(p.nameImg)}" alt="손글씨 이름">` : ''}
      ${w.length ? `<p class="warn">⚠️ ${esc(w.join(', '))}</p>` : ''}</div>
    <div class="card">학번 <input id="id" value="${esc(p.id)}" maxlength="10" style="width:110px"> ${esc(nameOf(p.id))}
      · 유형 <select id="ver">${['?', ...C.VERSIONS].map(v => `<option ${v === p.version ? 'selected' : ''}>${v}</option>`).join('')}</select>
</div>
    <div class="card">${overlay(q, p)}</div>
    <div class="card">${Array.from({ length: q.n }, (_, k) => {
      const key = (q.keys[p.version] || [])[k] || '';
      return `<div class="keyrow"><b>${k + 1}</b><input data-a="${k}" value="${esc(p.answers[k] || '')}"><span>정답 ${esc(key)}</span></div>`;
    }).join('')}</div>
    <div class="card"><button id="ok">확인 완료</button><button class="danger" id="del">삭제</button></div>`);
  $('#ok').onclick = () => {
    p.id = $('#id').value.trim();
    if (/^\d+$/.test(p.id)) p.id = p.id.padStart(C.ID_DIGITS, '0');
    p.version = $('#ver').value;
    document.querySelectorAll('[data-a]').forEach(x => (p.answers[+x.dataset.a] = C.norm(x.value)));
    p.flags = []; save(); quizView(q);
  };
  $('#del').onclick = () => { if (confirm('이 답안지를 삭제할까요?')) { q.papers.splice(i, 1); save(); quizView(q); } };
}

/* ---------- 문항 분석 ---------- */
function stats(q) {
  const scores = q.papers.map(p => C.grade(q, p)).filter(Boolean).map(r => r.score);
  const avg = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2) : '-';
  const pct = v => (v === null ? '-' : Math.round(v * 100) + '%');
  view('문항 분석', `
    <div class="card">응시 ${scores.length}명 · 평균 ${avg} · 최고 ${scores.length ? Math.max(...scores) : '-'} · 최저 ${scores.length ? Math.min(...scores) : '-'}
      <br><button class="sub" id="pdf">인쇄 / PDF</button><button class="sub" id="back">← 돌아가기</button></div>
    <div id="report">${[...C.VERSIONS].map(v => {
      const a = C.analyze(q, q.papers, v);
      if (!a.count) return '';
      return `<div class="card"><b>유형 ${v}</b> (${a.count}명)<table><tr><th>문항</th><th>정답률</th><th>변별도</th><th>응답 분포</th></tr>
        ${a.items.map(t => `<tr><td>${t.q}</td><td>${pct(t.correct)}</td><td>${t.disc === null ? '-' : t.disc.toFixed(2)}</td><td>${Object.entries(t.dist).map(([k, n]) => esc(k) + ' ' + n).join(' · ')}</td></tr>`).join('')}</table></div>`;
    }).join('')}</div>`);
  $('#back').onclick = () => quizView(q);
  $('#pdf').onclick = () => {
    $('#print').innerHTML = `<div style="padding:12mm"><h2>${esc(q.name)}</h2><p>응시 ${scores.length}명 · 평균 ${avg}</p>${$('#report').innerHTML}</div>`;
    window.print();
  };
}

load().then(d => { if (d) data = d; home(); });
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
