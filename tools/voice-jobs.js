/* Liệt kê mọi đoạn cần tạo file giọng đọc cho Thầy Tú và Cô Nana.
   Chạy: node tools/voice-jobs.js > /tmp/jobs.json  (rồi dùng tools/gen-voices.py để tạo file mp3). */
'use strict';
const path = require('path');
const DOCS = path.join(__dirname, '..', 'docs');
global.window = global;
require(path.join(DOCS, 'data.js'));
require(path.join(DOCS, 'voice.js'));
require(path.join(DOCS, 'sound-keys.js'));
const P = require(path.join(DOCS, 'vendor', 'pinyin-pro-3.26.0.js'));
const V = window.ZhVoice, K = window.SoundKeys;

const TEACHERS = K.TEACHERS;
const RATE = { vi: '-5%', zn: '-10%', zs: '-40%', py: '-20%' };
const isCJK = c => /[㐀-鿿]/.test(c);

/* Câu và chữ trong bài */
function items() {
  const out = [];
  const add = (zh, py) => {
    const sy = py.split(/[\s,.!?;:]+/).map(s => s.replace(/[^A-Za-zÀ-ɏ]/g, '')).filter(Boolean);
    const parts = []; let ci = 0;
    for (const c of Array.from(zh)) {
      if (!isCJK(c)) { if (parts.length && /[，。！？、,.!?；;]/.test(c)) parts[parts.length - 1].brk = true; continue; }
      parts.push({ ch: c, py: sy[ci++] || '', brk: false });
    }
    out.push({ zh, parts });
  };
  window.LESSONS.forEach(u => u.items.forEach(a => add(a[0], a[1])));
  window.TONE_SETS.forEach(t => t.items.forEach(a => add(a[0], a[1])));
  return out;
}
const IT = items();
const zhText = new Set(['你好'].concat(K.extraZh)), pySet = new Map(), finals = new Set();
let maxN = 1;
IT.forEach(it => {
  zhText.add(it.zh);
  maxN = Math.max(maxN, it.parts.length);
  const cite = it.parts.map(p => V.toneOf(p.py));
  const exp = V.expectedTones(cite, it.parts.map(p => p.brk));
  it.parts.forEach((p, i) => {
    finals.add(V.splitPy(p.py).fin);
    if (exp[i] !== cite[i] && cite[i] === 3 && i + 1 < it.parts.length) zhText.add(p.ch + it.parts[i + 1].ch);
    if (K.normPy(p.py) && V.toneOf(p.py) > 0) pySet.set(K.normPy(p.py), p.ch);
    else zhText.add(p.ch);   // thanh nhẹ: đọc theo chữ
  });
});

/* Một chữ đại diện cho mỗi âm tiết (có thanh), ưu tiên chữ thông dụng chỉ có một cách đọc. */
const gb = new TextDecoder('gb2312'); let common = '';
for (let hi = 0xB0; hi <= 0xD7; hi++) for (let lo = 0xA1; lo <= 0xFE; lo++) { if (hi === 0xD7 && lo > 0xF9) break; common += gb.decode(Uint8Array.from([hi, lo])); }
const rep = new Map();
for (const pass of [1, 2]) for (const c of common) {
  const all = P.pinyin(c, { multiple: true, type: 'array' });
  if (pass === 1 && all.length !== 1) continue;
  const py = K.normPy(P.pinyin(c, { type: 'array' })[0] || '');
  if (!py || V.toneOf(py) === 0 || rep.has(py)) continue;
  rep.set(py, c);
}
// âm tiết trong bài: dùng chữ đại diện nếu chữ gốc có nhiều cách đọc
pySet.forEach((ch, py) => {
  const all = P.pinyin(ch, { multiple: true, type: 'array' }).map(K.normPy);
  if (all.length === 1 && all[0] === py) rep.set(py, ch);
  else if (!rep.has(py)) { console.error('Không có chữ đại diện cho', py, '- đọc theo chữ', ch); zhText.add(ch); }
});

const jobs = [];
for (const [vid, T] of Object.entries(TEACHERS)) {
  const push = (kind, text, say) => jobs.push({ vid, kind, text, say: say || text, voice: kind === 'vi' ? T.vi : T.zh, rate: RATE[kind], file: vid + '/' + K.hash(kind, text) + '.mp3' });
  V.vocab(T.who, Array.from(finals).filter(Boolean), maxN).concat(K.extraVi(vid)).forEach(t => push('vi', t));
  zhText.forEach(t => { push('zn', t); push('zs', t); });
  rep.forEach((ch, py) => push('py', py, ch));
}
console.error('jobs', jobs.length, 'syllables', rep.size, 'zhText', zhText.size, 'maxN', maxN);
process.stdout.write(JSON.stringify(jobs));
