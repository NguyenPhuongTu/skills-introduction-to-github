/* Bộ chấm phát âm tiếng Trung chạy ngay trên máy: đo cao độ (YIN), tách âm tiết,
   so đường thanh điệu với mẫu chuẩn, kết hợp chữ máy nhận dạng được, rồi viết nhận xét. */
(function (root) {
  'use strict';

  /* ---------- Tiện ích pinyin ---------- */
  var TM = ['āēīōūǖĀĒĪŌŪ', 'áéíóúǘÁÉÍÓÚ', 'ǎěǐǒǔǚǍĚǏǑǓ', 'àèìòùǜÀÈÌÒÙ'];
  function toneOf(s) { for (var i = 0; i < s.length; i++) for (var k = 0; k < 4; k++) if (TM[k].indexOf(s[i]) >= 0) return k + 1; return 0; }
  function bare(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, ''); }
  function splitPy(s) { var b = bare(s); var m = b.match(/^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(.*)$/); return { ini: m[1] || '', fin: m[2] || '' }; }

  /* Biến điệu thanh 3: trong một cụm, chuỗi thanh 3 liền nhau thì các chữ trước đọc thành thanh 2. */
  function expectedTones(tones, breaks) {
    var out = tones.slice();
    var i = 0;
    while (i < tones.length) {
      if (tones[i] === 3) {
        var j = i;
        while (j + 1 < tones.length && tones[j + 1] === 3 && !breaks[j]) j++;
        for (var k = i; k < j; k++) out[k] = 2;
        i = j + 1;
      } else i++;
    }
    return out;
  }

  /* ---------- Xử lý tín hiệu ---------- */
  function resample(x, from, to) {
    if (from === to) return Float32Array.from(x);
    var ratio = from / to, n = Math.floor(x.length / ratio), y = new Float32Array(n);
    var half = Math.max(1, Math.floor(ratio));
    for (var i = 0; i < n; i++) {
      var c = Math.floor(i * ratio), s = 0, m = 0;
      for (var k = c - half + 1; k <= c + half - 1; k++) if (k >= 0 && k < x.length) { s += x[k]; m++; }
      y[i] = m ? s / m : 0;
    }
    return y;
  }

  function yinFrame(x, off, W, tmin, tmax, d) {
    for (var tau = 1; tau <= tmax; tau++) {
      var s = 0;
      for (var j = 0; j < W; j++) { var v = x[off + j] - x[off + j + tau]; s += v * v; }
      d[tau] = s;
    }
    var run = 0; d[0] = 1;
    for (var t = 1; t <= tmax; t++) { run += d[t]; d[t] = run ? d[t] * t / run : 1; }
    var best = -1;
    for (var t2 = tmin; t2 <= tmax; t2++) {
      if (d[t2] < 0.2) { while (t2 + 1 <= tmax && d[t2 + 1] < d[t2]) t2++; best = t2; break; }
    }
    if (best < 0) {
      var mv = 1; for (var t3 = tmin; t3 <= tmax; t3++) if (d[t3] < mv) { mv = d[t3]; best = t3; }
      if (mv > 0.35) return { f0: 0, c: mv };
    }
    var a = d[best - 1], b = d[best], cc = best + 1 <= tmax ? d[best + 1] : b;
    var den = a - 2 * b + cc, shift = den ? 0.5 * (a - cc) / den : 0;
    return { f0: 0, tau: best + Math.max(-1, Math.min(1, shift)), c: b };
  }

  function median(a) { if (!a.length) return 0; var s = a.slice().sort(function (p, q) { return p - q; }); return s[Math.floor(s.length / 2)]; }
  function pct(a, p) { if (!a.length) return 0; var s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }

  /* Phân tích: mỗi 10 ms một khung, cho năng lượng và cao độ. */
  function analyze(samples, sr) {
    var x = sr === 16000 ? samples : resample(samples, sr, 16000);
    sr = 16000;
    var hop = 160, W = 480, tmin = Math.floor(sr / 500), tmax = Math.ceil(sr / 70);
    var nF = Math.max(0, Math.floor((x.length - W - tmax) / hop));
    var rms = new Float32Array(nF), f0 = new Float32Array(nF), conf = new Float32Array(nF);
    var d = new Float32Array(tmax + 1), maxR = 0;
    for (var i = 0; i < nF; i++) {
      var off = i * hop, s = 0;
      for (var j = 0; j < W; j++) s += x[off + j] * x[off + j];
      rms[i] = Math.sqrt(s / W); if (rms[i] > maxR) maxR = rms[i];
    }
    var floor = pct(Array.from(rms), 0.1);
    var thr = Math.max(0.006, floor * 3, maxR * 0.06);
    for (var k = 0; k < nF; k++) {
      if (rms[k] < thr) continue;
      var r = yinFrame(x, k * hop, W, tmin, tmax, d);
      conf[k] = 1 - r.c;
      if (r.tau && r.c < 0.3) f0[k] = sr / r.tau;
    }
    cleanPitch(f0);
    return { f0: f0, rms: rms, conf: conf, hop: 0.01, maxRms: maxR, thr: thr, n: nF };
  }

  function cleanPitch(f0) {
    var n = f0.length, i, v = [];
    for (i = 0; i < n; i++) if (f0[i] > 0) v.push(f0[i]);
    var med = median(v);
    if (!med) return;
    for (i = 0; i < n; i++) {
      if (!f0[i]) continue;
      var r = f0[i] / med;
      if (r > 1.75) f0[i] /= 2; else if (r < 0.58) f0[i] *= 2;
      if (f0[i] / med > 2.2 || f0[i] / med < 0.45) f0[i] = 0;
    }
    var out = Float32Array.from(f0);
    for (i = 0; i < n; i++) {
      if (!f0[i]) continue;
      var w = [];
      for (var k = i - 2; k <= i + 2; k++) if (k >= 0 && k < n && f0[k]) w.push(f0[k]);
      out[i] = median(w);
    }
    for (i = 0; i < n; i++) f0[i] = out[i];
    for (i = 1; i < n - 1; i++) if (f0[i] && !f0[i - 1] && !f0[i + 1]) f0[i] = 0;
  }

  /* Tách đúng n âm tiết từ các đoạn có giọng. */
  function segment(an, n) {
    var v = [], i;
    for (i = 0; i < an.n; i++) v.push(an.f0[i] > 0 ? 1 : 0);
    for (i = 1; i < v.length - 2; i++) if (!v[i] && v[i - 1] && (v[i + 1] || v[i + 2])) v[i] = 1;
    var runs = [], s = -1;
    for (i = 0; i <= v.length; i++) {
      if (i < v.length && v[i]) { if (s < 0) s = i; }
      else if (s >= 0) { if (i - s >= 4) runs.push([s, i]); s = -1; }
    }
    var raw = runs.length;
    if (!runs.length) return { segs: [], raw: 0 };
    while (runs.length > n) {
      var bi = -1, bc = 1e9;
      for (i = 0; i < runs.length - 1; i++) {
        var gap = runs[i + 1][0] - runs[i][1];
        var small = Math.min(runs[i][1] - runs[i][0], runs[i + 1][1] - runs[i + 1][0]);
        var cost = gap + small * 0.15;
        if (cost < bc) { bc = cost; bi = i; }
      }
      runs.splice(bi, 2, [runs[bi][0], runs[bi + 1][1]]);
    }
    var guard = 0;
    while (runs.length < n && guard++ < 50) {
      var li = 0;
      for (i = 1; i < runs.length; i++) if (runs[i][1] - runs[i][0] > runs[li][1] - runs[li][0]) li = i;
      var a = runs[li][0], b = runs[li][1], len = b - a;
      if (len < 8) break;
      var cut = -1, cv = 1e9, lo = a + Math.floor(len * 0.25), hi = a + Math.ceil(len * 0.75);
      for (i = lo; i < hi; i++) {
        var e = (an.rms[i - 1] + an.rms[i] + an.rms[i + 1]) / 3;
        if (e < cv) { cv = e; cut = i; }
      }
      var peak = 0; for (i = a; i < b; i++) peak = Math.max(peak, an.rms[i]);
      if (cv > peak * 0.75) {
        var parts = Math.min(n - runs.length + 1, Math.max(2, Math.round(len / 18)));
        var pieces = [];
        for (var p = 0; p < parts; p++) pieces.push([a + Math.round(len * p / parts), a + Math.round(len * (p + 1) / parts)]);
        Array.prototype.splice.apply(runs, [li, 1].concat(pieces));
      } else runs.splice(li, 1, [a, cut], [cut, b]);
    }
    return { segs: runs, raw: raw };
  }

  /* ---------- Thanh điệu ---------- */
  var TPL = {
    1: [5, 5, 5, 5, 5, 5, 5, 5],
    2: [3, 3, 3.2, 3.5, 3.9, 4.3, 4.7, 5],
    '3f': [2, 1.6, 1.2, 1, 1, 1.5, 2.6, 3.8],
    '3h': [2, 1.8, 1.55, 1.3, 1.15, 1.05, 1, 1],
    4: [5, 4.6, 4.1, 3.5, 2.9, 2.2, 1.6, 1]
  };
  function mean(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; }
  function bins(a, k) {
    var out = [];
    for (var i = 0; i < k; i++) {
      var s = Math.floor(i * a.length / k), e = Math.max(s + 1, Math.floor((i + 1) * a.length / k));
      out.push(mean(a.slice(s, e)));
    }
    return out;
  }
  function dist(c, tpl, unit, w) {
    var t = tpl.map(function (v) { return (v - 3) * unit; });
    var mc = mean(c), mt = mean(t), ds = 0;
    for (var i = 0; i < c.length; i++) ds += Math.abs((c[i] - mc) - (t[i] - mt));
    return ds / c.length + w * Math.abs(mc - mt);
  }
  function describe(c, lvlRef) {
    var mx = Math.max.apply(null, c), mn = Math.min.apply(null, c), rng = mx - mn;
    var mi = c.indexOf(mn), st = c[0], en = c[c.length - 1], m = mean(c);
    if (rng < 1.6) return m > 1.2 ? 'cao và ngang' : m < -1.5 ? 'thấp và ngang' : 'ngang, chưa đủ cao';
    if (mi > 0 && mi < c.length - 1 && st - mn > 1 && en - mn > 1.2) return 'đi xuống rồi vòng lên';
    if (en - st > 1.2) return 'đi lên';
    if (st - en > 1.2) return 'đi xuống';
    return 'hơi lên xuống, chưa rõ hướng';
  }

  /* Chấm một âm tiết: c là đường cao độ (bán cung so với giọng trung bình của chị). */
  function scoreTone(c, expected, opts) {
    if (!expected || c.length < 5) return null;
    var k = bins(c.slice(Math.floor(c.length * 0.15), Math.max(Math.floor(c.length * 0.15) + 5, Math.ceil(c.length * 0.92))), 8);
    var unit = opts.unit, w = opts.levelW;
    var D = {
      1: dist(k, TPL[1], unit, w), 2: dist(k, TPL[2], unit, w),
      3: opts.single ? dist(k, TPL['3f'], unit, w) : Math.min(dist(k, TPL['3h'], unit, w), dist(k, TPL['3f'], unit, w) + (opts.final ? 0 : 0.3)),
      4: dist(k, TPL[4], unit, w)
    };
    var det = 1; for (var t = 2; t <= 4; t++) if (D[t] < D[det]) det = t;
    // Giọng có biên độ rộng thì khoảng cách tính bằng bán cung cũng lớn hơn: quy về biên độ chuẩn để chấm công bằng.
    var nrm = Math.min(1, 2 / unit), de = D[expected] * nrm, margin = (D[expected] - D[det]) * nrm;
    var score = Math.round(100 * Math.max(0, Math.min(1, 1 - (de - 0.5) / 2.6)));
    if (det !== expected && margin > 0.5) score = Math.min(score, Math.round(52 - Math.min(30, margin * 8)));
    else if (det !== expected) score = Math.min(score, 72);
    var mn = Math.min.apply(null, k), mx = Math.max.apply(null, k);
    return { score: Math.max(0, score), detected: det, shape: describe(k), contour: k, margin: margin,
      m: { st: k[0], en: k[k.length - 1], mn: mn, mx: mx, mi: k.indexOf(mn), mean: mean(k), rng: mx - mn } };
  }

  /* ---------- Chấm cả câu ---------- */
  var TONE_NAME = ['thanh nhẹ', 'thanh 1', 'thanh 2', 'thanh 3', 'thanh 4'];
  var TONE_HOW = [
    'đọc ngắn và nhẹ, không nhấn',
    'giữ giọng cao và đều, kéo ngang như hát một nốt cao',
    'lên giọng như dấu sắc, từ giọng vừa lên cao',
    'hạ giọng xuống thấp như dấu hỏi',
    'rơi mạnh từ cao xuống thấp, dứt khoát như dấu nặng'
  ];
  var INI_TIP = {
    zh: 'âm đầu zh: uốn đầu lưỡi lên vòm miệng, gần "tr" nhưng không bật hơi', ch: 'âm đầu ch: uốn lưỡi như zh nhưng bật mạnh hơi ra',
    sh: 'âm đầu sh: uốn lưỡi lên, gần "s" uốn lưỡi', r: 'âm đầu r: uốn lưỡi, gần "r" nhẹ, không rung lưỡi',
    z: 'âm đầu z: đầu lưỡi sau răng cửa trên, gần "ch" nhẹ, không bật hơi', c: 'âm đầu c: như z nhưng bật mạnh hơi',
    s: 'âm đầu s: gần "x" tiếng Việt', j: 'âm đầu j: gần "ch" tiếng Việt như trong "chi"', q: 'âm đầu q: như j nhưng bật mạnh hơi ra',
    x: 'âm đầu x: gần "x" tiếng Việt, môi dẹt', b: 'âm đầu b: gần "p" tiếng Việt, không phải "b"', d: 'âm đầu d: gần "t" tiếng Việt, không phải "đ"',
    g: 'âm đầu g: gần "c/k" tiếng Việt', p: 'âm đầu p: bật mạnh hơi ra', t: 'âm đầu t: bật mạnh hơi, gần "th"', k: 'âm đầu k: bật mạnh hơi ra',
    h: 'âm đầu h: hơi xát từ cuống họng, gần "kh"', f: 'âm đầu f: răng trên chạm môi dưới, như "ph"', l: 'âm đầu l: như "l" tiếng Việt',
    n: 'âm đầu n: như "n" tiếng Việt', m: 'âm đầu m: như "m" tiếng Việt', w: 'âm đầu w: tròn môi như "u"', y: 'âm đầu y: như "i" ngắn'
  };
  function finTip(f) {
    if (/ü|v/.test(f)) return 'vần ü: tròn môi như "u" nhưng lưỡi đọc "i"';
    var T = { e: 'vần e: đọc gần "ưa/ơ", không phải "e" tiếng Việt', en: 'vần en: đọc gần "ân", kết thúc bằng "n"', eng: 'vần eng: đọc gần "âng", kết thúc bằng "ng"',
      ou: 'vần ou: gần "âu"', ui: 'vần ui: đọc như "uây"', iu: 'vần iu: đọc như "iêu"', ao: 'vần ao: mở miệng to như "a" rồi khép tròn môi, gần "ao" tiếng Việt',
      ai: 'vần ai: gần "ai" tiếng Việt', ei: 'vần ei: gần "ây"', an: 'vần an: gần "an", kết thúc bằng "n" (đầu lưỡi chạm lợi trên)', ang: 'vần ang: gần "ang", mở miệng to, kết thúc bằng "ng"',
      in: 'vần in: gần "in", kết thúc bằng "n"', ing: 'vần ing: gần "inh", kết thúc bằng "ng"', ian: 'vần ian: đọc gần "iên", không phải "ian"', ie: 'vần ie: gần "iê"',
      uo: 'vần uo: gần "ua/uô", tròn môi', a: 'vần a: mở miệng to, như "a"', o: 'vần o: tròn môi, gần "ua/ô"', u: 'vần u: tròn môi, như "u"', ong: 'vần ong: gần "ung", tròn môi',
      iang: 'vần iang: gần "iang", kết thúc bằng "ng"', iao: 'vần iao: gần "eo/iêu", mở miệng rồi khép tròn môi', uan: 'vần uan: gần "oan"', un: 'vần un: gần "uân"' };
    if (T[f]) return T[f];
    if (/ng$/.test(f)) return 'vần -ng: kết thúc bằng "ng", đừng đọc thành "-n"';
    return '';
  }
  function soundTip(py) { var p = splitPy(py); return INI_TIP[p.ini] || finTip(p.fin) || 'nghe chậm câu mẫu rồi bắt chước từng âm'; }

  function lcsMap(a, b) {
    var m = a.length, n = b.length, dp = [], i, j;
    for (i = 0; i <= m; i++) { dp.push(new Array(n + 1).fill(0)); }
    for (i = m - 1; i >= 0; i--) for (j = n - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    var map = new Array(m).fill(-1); i = 0; j = 0;
    while (i < m && j < n) { if (a[i] === b[j]) { map[i] = j; i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++; }
    return map;
  }

  /* items: [{ch, py, brk}] (brk = có dấu ngắt câu ngay sau chữ này). heard: {chars, pys} hoặc null. */
  function assess(samples, sr, items, heard, cal) {
    var n = items.length, an = analyze(samples, sr);
    var voiced = []; for (var i = 0; i < an.n; i++) if (an.f0[i] > 0) voiced.push(an.f0[i]);
    if (voiced.length < 12 && !(heard && heard.chars.length)) return { error: 'silent' };
    var ref = median(voiced) || 200;
    var stAll = voiced.map(function (f) { return 12 * Math.log2(f / ref); });
    var R = pct(stAll, 0.92) - pct(stAll, 0.08);
    var unit = n > 1 ? Math.max(1.3, Math.min(2.6, R / 4)) : 2;
    // Đã đo giọng riêng: dùng biên độ giọng của chính người học; câu một chữ thì so với giọng trung bình đã đo.
    if (cal && cal.unit) { unit = n > 1 ? (unit + cal.unit) / 2 : cal.unit; if (n === 1 && cal.ref) ref = cal.ref; }
    var cite = items.map(function (it) { return toneOf(it.py); });
    var exp = expectedTones(cite, items.map(function (it) { return it.brk; }));
    var sg = voiced.length >= 12 ? segment(an, n) : { segs: [], raw: 0 };
    var segs = sg.segs;

    var map = null;
    if (heard && heard.chars.length) map = lcsMap(items.map(function (it) { return bare(it.py); }), heard.pys.map(bare));

    var syl = items.map(function (it, idx) {
      var seg = segs.length === n ? segs[idx] : null, tone = null, curve = [];
      if (seg) {
        for (var f = seg[0]; f < seg[1]; f++) if (an.f0[f] > 0) curve.push(12 * Math.log2(an.f0[f] / ref));
        tone = scoreTone(curve, exp[idx], { unit: unit, levelW: n > 2 ? 0.35 : n === 1 && cal && cal.ref ? 0.25 : 0.12, final: idx === n - 1 || it.brk, single: n === 1 });
      }
      var heardOk = null, heardAs = '', hc = '', hp = '', guess = false;
      if (map) {
        heardOk = map[idx] >= 0;
        if (heardOk) { hc = heard.chars[map[idx]]; hp = heard.pys[map[idx]]; if (hc !== it.ch) heardAs = hc; }
        else if (heard.chars.length === n) { hc = heard.chars[idx]; hp = heard.pys[idx]; guess = true; }
      }
      var score;
      if (heardOk === false) score = tone ? Math.min(45, Math.round(tone.score * 0.45)) : 30;
      else if (heardOk === true) score = tone ? Math.min(Math.round(35 + tone.score * 0.65), tone.score < 60 ? 58 : 100) : 92;
      else score = tone ? tone.score : null;
      return { ch: it.ch, py: it.py, cite: cite[idx], exp: exp[idx], seg: seg, tone: tone, heardOk: heardOk, heardAs: heardAs, hc: hc, hp: hp, guess: guess,
        dur: seg ? (seg[1] - seg[0]) * an.hop : null, final: idx === n - 1 || it.brk, score: score };
    });
    var ctx = { n: n, unit: unit, single: n === 1, range: R };
    syl.forEach(function (s) { s.diag = diagnose(s, ctx); });

    var scored = syl.filter(function (s) { return s.score != null; });
    var toneScored = syl.filter(function (s) { return s.tone; });
    var pron = scored.length ? Math.round(mean(scored.map(function (s) { return s.score; }))) : 0;
    var toneAvg = toneScored.length ? Math.round(mean(toneScored.map(function (s) { return s.tone.score; }))) : null;
    var acc = map ? Math.round(100 * syl.filter(function (s) { return s.heardOk; }).length / n) : null;
    var flu = null, pauses = 0, rate = null;
    if (segs.length === n && n > 1) {
      for (var g = 0; g < n - 1; g++) if (!items[g].brk && (segs[g + 1][0] - segs[g][1]) * an.hop > 0.38) pauses++;
      var dur = (segs[n - 1][1] - segs[0][0]) * an.hop; rate = n / Math.max(0.3, dur);
      flu = Math.round(Math.max(35, Math.min(100, 100 - pauses * 15 - (rate < 1.8 ? (1.8 - rate) * 30 : 0))));
    }
    var res = { pron: pron, tone: toneAvg, acc: acc, flu: flu, pauses: pauses, rate: rate, range: R, syl: syl, heard: heard ? heard.chars.join('') : null,
      track: { f0: Array.from(an.f0), ref: ref, hop: an.hop, segs: segs }, unit: unit, rawRuns: sg.raw };
    res.comments = teacher(res, items);
    res.speech = speechParts(res, items, 'cô');
    return res;
  }

  /* ---------- Chẩn đoán từng chữ: cần gì, chị đã đọc thế nào, sửa ra sao ---------- */
  function pctOf(x, need) { return Math.max(0, Math.min(100, Math.round(x / need * 10) * 10)); }
  function amount(x, u) { x = Math.abs(x); return x < 0.6 * u ? 'gần như không' : x < 1.3 * u ? 'một chút' : x < 2.5 * u ? 'khá rõ' : 'rất mạnh'; }
  function levelWord(v, u) { return v > 1 * u ? 'cao' : v < -1 * u ? 'thấp' : 'vừa'; }
  function needText(s) {
    var t = s.exp;
    var base = t === 1 ? 'thanh 1: giọng cao và giữ đều từ đầu đến cuối chữ'
      : t === 2 ? 'thanh 2: giọng đi lên rõ ràng, từ giọng vừa lên cao (giống dấu sắc)'
      : t === 3 ? (s.final ? 'thanh 3: hạ giọng xuống thật thấp, cuối chữ hơi nhấc lên (giống dấu hỏi)' : 'thanh 3 ở giữa câu: hạ giọng xuống thấp và trầm, không cần nhấc lên')
      : t === 4 ? 'thanh 4: bắt đầu cao rồi rơi mạnh xuống thấp, dứt khoát' : 'thanh nhẹ: đọc ngắn và nhẹ';
    if (s.exp !== s.cite && s.cite === 3) base += '. Chữ này vốn là thanh 3, nhưng đứng ngay trước một chữ thanh 3 khác nên phải đổi thành thanh 2';
    return base;
  }
  /* Phân loại đường giọng thành vài nhóm cố định để lời nói luôn nằm trong bộ câu đã thu sẵn. */
  function didCat(t, ctx) {
    var m = t.m, u = ctx.unit, rise = m.en - m.st;
    var dip = m.mi > 0 && m.mi < 7 && m.st - m.mn > 0.8 * u && m.en - m.mn > 0.8 * u;
    if (m.rng < 1.0 * u) return { single: ctx.single, shape: 'flat', lvl: levelWord(m.mean, u) };
    return { single: ctx.single, shape: dip ? 'dip' : rise > 0 ? 'rise' : 'fall', amt: amount(rise, u), st: levelWord(m.st, u) };
  }
  function didPhrase(c) {
    var p = c.shape === 'flat' ? 'giọng gần như đi ngang' + (c.single ? '' : ', ở mức ' + c.lvl)
      : c.shape === 'dip' ? 'giọng đi xuống rồi vòng lên' : c.shape === 'rise' ? 'giọng đi lên ' + c.amt : 'giọng đi xuống ' + c.amt;
    if (!c.single && c.shape !== 'flat') p += ', bắt đầu ở mức ' + c.st;
    return p;
  }
  function didSuffix(t, exp, bad) { return t.detected !== exp && t.margin > 0.5 ? ', nên nghe giống ' + TONE_NAME[t.detected] : bad ? '' : ', đúng hướng'; }
  function didText(t, ctx) { return didPhrase(didCat(t, ctx)); }

  // Cách sửa thanh điệu: chỉ nói hành động. Phần "chị đã đọc thế nào" đã nằm ở didText nên không nhắc lại.
  var FX = {
    1: { fall: 'Giữ nguyên độ cao từ đầu đến cuối chữ, như đang ngân một nốt nhạc, đừng thả giọng ở cuối.', rise: 'Chọn một độ cao rồi giữ phẳng, đừng nhấc giọng lên.',
      low: 'Nâng cả chữ lên cao hơn giọng nói thường của chị rồi giữ đều.', other: 'Giữ giọng cao và thật đều, kéo dài chữ một chút.' },
    2: { fall: 'Làm ngược lại: bắt đầu ở giọng vừa rồi đẩy lên cao, như khi hỏi lại "Hả?".', high: 'Bắt đầu thấp hơn một chút để còn chỗ đẩy giọng lên.',
      none: 'Đẩy giọng từ mức vừa lên cao ở cuối chữ, như khi hỏi lại "Hả?".', other: 'Cho giọng lên đều và rõ hơn nữa.',
      pct: function (p) { return 'Giọng mới lên được khoảng ' + p + '% so với cần. Kéo dài chữ hơn và đẩy giọng lên cao hẳn ở cuối chữ.'; } },
    3: { riseF: 'Hạ giọng xuống thấp nhất trước, rồi mới nhấc nhẹ ở cuối.', riseM: 'Hạ giọng xuống thấp nhất trước; ở giữa câu thì không cần nhấc lên.',
      high: 'Bắt đầu ở giọng thấp hơn bình thường, hạ xuống chậm và trầm, đừng rơi từ trên cao xuống.', flat: 'Hạ giọng xuống thật trầm, thấp hơn hẳn giọng nói thường, như khi nói nhỏ.',
      notLow: 'Hạ trầm hơn nữa, xuống thấp hơn hẳn các chữ bên cạnh.', noDip: 'Đọc riêng một chữ thì sau khi hạ thấp phải vòng giọng lên ở cuối, như dấu hỏi tiếng Việt.',
      other: 'Hạ giọng xuống thấp và trầm hơn nữa.' },
    4: { rise: 'Làm ngược lại: bắt đầu cao rồi rơi mạnh xuống, như khi ra lệnh "Đi!".', low: 'Bắt đầu cao hơn rồi cho giọng rơi hết xuống thấp.',
      none: 'Bắt đầu cao rồi cho giọng rơi mạnh, dứt khoát xuống thấp, như khi ra lệnh "Đi!".', other: 'Nói dứt khoát và ngắn gọn hơn.',
      pct: function (p) { return 'Giọng mới rơi được khoảng ' + p + '% so với cần. Rơi mạnh và dứt khoát hết xuống thấp.'; } },
    0: 'Đọc ngắn và nhẹ.'
  };
  function fixTone(s, ctx) {
    var t = s.tone, m = t.m, u = ctx.unit, rise = m.en - m.st, lowEnough = m.mean < -0.6 * u;
    var dip = m.mi > 0 && m.mi < 7 && m.st - m.mn > 0.8 * u && m.en - m.mn > 0.8 * u;
    var p, F = FX[s.exp];
    switch (s.exp) {
      case 1:
        if (rise < -1 * u) return F.fall;
        if (rise > 1 * u) return F.rise;
        if (!ctx.single && m.mean < 0.5 * u) return F.low;
        return F.other;
      case 2:
        if (rise < -0.5 * u) return F.fall;
        if (!ctx.single && m.st > 1 * u) return F.high;
        p = pctOf(rise, 2 * u);
        if (p < 20) return F.none;
        if (rise < 1.5 * u) return F.pct(p);
        return F.other;
      case 3:
        if (rise > 1 * u && !dip) return s.final ? F.riseF : F.riseM;
        if (rise < -1.5 * u && !ctx.single && m.st > 0.5 * u) return F.high;
        if (m.rng < 1.0 * u && !ctx.single && !lowEnough) return F.flat;
        if (!ctx.single && !lowEnough) return F.notLow;
        if (ctx.single && !dip) return F.noDip;
        return F.other;
      case 4:
        if (rise > 0.5 * u) return F.rise;
        if (!ctx.single && m.st < 0.3 * u) return F.low;
        p = pctOf(-rise, 3.5 * u);
        if (p < 20) return F.none;
        if (-rise < 2.5 * u) return F.pct(p);
        return F.other;
    }
    return FX[0];
  }
  function capS(x) { return x.charAt(0).toUpperCase() + x.slice(1) + (/[.!?]$/.test(x) ? '' : '.'); }
  var SAY_SND = { ini: 'âm đầu chưa đúng, chị đọc thành', fin: 'vần chưa đúng, chị đọc thành', both: 'cả âm đầu và vần chưa đúng, chị đọc thành', tone: 'âm đúng nhưng thanh chưa đúng, chị đọc thành' };
  var NOT_HEARD = 'máy không nghe ra chữ này, có thể chị đọc lướt quá nhanh hoặc bỏ mất chữ';
  var NOT_HEARD_FIX = 'Đọc rõ từng chữ, đừng nuốt chữ.';
  var SHORT_DID = 'chữ đọc rất ngắn, bị lướt', SHORT_FIX = 'Kéo dài chữ này thêm một chút để đủ thời gian lên xuống giọng.';
  function genFinTip(f) { return 'vần "' + f + '": nghe chậm chữ mẫu và bắt chước khẩu hình'; }
  function zhp(ch, py) { return { t: ch, zh: true, py: py }; }
  function soundDiag(s) {
    if (s.heardOk === null) return null;
    if (s.heardOk && !s.heardAs) return null;
    if (s.heardOk && s.heardAs) {
      var th = toneOf(s.hp);
      if (th === s.exp || th === s.cite || !s.exp) return null;
      return { kind: 'tone', did: 'máy nghe thành chữ ' + s.hc + ' (' + s.hp + '), tức là âm đúng nhưng thanh nghe ra là ' + TONE_NAME[th],
        say: [SAY_SND.tone, zhp(s.hc, s.hp), 'thay vì', zhp(s.ch, s.py)] };
    }
    if (s.hp) {
      var a = splitPy(s.py), b = splitPy(s.hp), parts = [], tips = [], ki = a.ini !== b.ini, kf = a.fin !== b.fin;
      if (ki) { parts.push('âm đầu nghe như "' + (b.ini || 'không có') + '" thay vì "' + (a.ini || 'không có') + '"'); if (INI_TIP[a.ini]) tips.push(INI_TIP[a.ini]); }
      if (kf) { parts.push('vần nghe như "' + b.fin + '" thay vì "' + a.fin + '"'); tips.push(finTip(a.fin) || genFinTip(a.fin)); }
      if (!parts.length) return null;
      tips = tips.map(capS);
      return { kind: 'sound', did: 'máy nghe thành chữ ' + s.hc + ' (' + s.hp + '): ' + parts.join(', '), fix: tips.join(' '), tips: tips,
        say: [SAY_SND[ki && kf ? 'both' : ki ? 'ini' : 'fin'], zhp(s.hc, s.hp), 'thay vì', zhp(s.ch, s.py)] };
    }
    var tp = [NOT_HEARD_FIX, capS(soundTip(s.py))];
    return { kind: 'sound', did: NOT_HEARD, fix: tp.join(' '), tips: tp, say: [NOT_HEARD] };
  }
  function diagnose(s, ctx) {
    var d = { need: needText(s), did: '', fix: '', toneBad: false, soundBad: false, sayDid: [], sayFix: [] };
    var sd = soundDiag(s), t = s.tone, dids = [], fixes = [];
    if (t && s.exp) {
      var tb = t.score < 75;
      d.toneBad = tb;
      var dt = !tb && sd && sd.kind === 'sound' ? 'thanh điệu đúng' : didPhrase(didCat(t, ctx)) + didSuffix(t, s.exp, tb);
      dids.push(dt); d.sayDid.push(dt);
      if (tb) { var ft = fixTone(s, ctx); fixes.push(ft); d.sayFix.push(ft); }
    }
    if (sd) {
      dids.push(sd.did);
      if (sd.kind === 'sound') { d.soundBad = true; fixes.push(sd.fix); d.sayDid = d.sayDid.concat(sd.say); d.sayFix = d.sayFix.concat(sd.tips); }
      else if (!t) { d.toneBad = true; var f2 = toneHint(s.exp); fixes.push(f2); d.sayDid = d.sayDid.concat(sd.say); d.sayFix.push(f2); }
    }
    if (s.dur != null && s.dur < 0.1 && s.exp) { dids.push(SHORT_DID); fixes.push(SHORT_FIX); d.sayDid.push(SHORT_DID); d.sayFix.push(SHORT_FIX); }
    if (!dids.length) dids.push(s.score == null ? 'máy chưa đo được chữ này' : 'đúng');
    d.did = dids.join('; ');
    d.fix = fixes.join(' ');
    return d;
  }
  function toneHint(t) { return 'Chú ý ' + TONE_NAME[t] + ': ' + TONE_HOW[t] + '.'; }

  /* ---------- Kiểm tra chất lượng bản thu trước khi chấm ----------
     Trả về { block: mã lỗi nặng (không chấm), warn: mã cảnh báo nhẹ (vẫn chấm), ... }. */
  var QUALITY = {
    quiet: { t: 'Máy nghe tiếng chị nhỏ quá.', say: 'Chị nói to hơn một chút nhé, máy nghe chưa rõ.' },
    loud: { t: 'Tiếng bị vỡ vì để micro sát miệng quá.', say: 'Chị để điện thoại xa miệng hơn, khoảng một gang tay, rồi nói lại nhé.' },
    noisy: { t: 'Chỗ chị đang đứng hơi ồn.', say: 'Chỗ này hơi ồn, chị tìm chỗ yên tĩnh hơn rồi nói lại nhé.' },
    short: { t: 'Máy chỉ nghe được một phần câu.', say: 'Máy chỉ nghe được một phần câu. Chị nói đủ cả câu, rõ từng chữ nhé.' },
    wQuiet: { t: 'Lần sau chị nói to hơn một chút để máy chấm chuẩn hơn.' },
    wNoisy: { t: 'Có tiếng ồn xung quanh, điểm có thể chưa thật chính xác.' }
  };
  function quality(samples, sr, n) {
    var hop = Math.round(sr * 0.02), fr = [], clip = 0, i, k;
    for (i = 0; i < samples.length; i++) if (Math.abs(samples[i]) > 0.985) clip++;
    for (i = 0; i + hop <= samples.length; i += hop) { var s = 0; for (k = i; k < i + hop; k++) s += samples[k] * samples[k]; fr.push(Math.sqrt(s / hop)); }
    if (!fr.length) return { block: 'short' };
    var sorted = fr.slice().sort(function (a, b) { return a - b; });
    var floor = Math.max(1e-5, sorted[Math.floor(sorted.length * 0.1)]), peak = sorted[Math.floor(sorted.length * 0.98)];
    var thr = Math.max(floor * 3, peak * 0.12, 0.002), sp = fr.filter(function (v) { return v > thr; });
    var spR = sp.length ? Math.sqrt(sp.reduce(function (a, v) { return a + v * v; }, 0) / sp.length) : 0;
    var snr = 20 * Math.log10(Math.max(1e-6, spR) / floor), dur = sp.length * 0.02, clipFrac = clip / samples.length;
    var q = { snr: Math.round(snr), level: Math.round(20 * Math.log10(Math.max(1e-6, spR))), dur: dur, clip: clipFrac, block: null, warn: null };
    if (!sp.length || spR < 0.003) q.block = 'quiet';
    else if (clipFrac > 0.01) q.block = 'loud';
    else if (snr < 9) q.block = 'noisy';
    else if (dur < Math.max(0.15, n * 0.09)) q.block = 'short';
    else if (spR < 0.012) q.warn = 'wQuiet';
    else if (snr < 15) q.warn = 'wNoisy';
    return q;
  }

  /* ---------- Đo giọng riêng của người học (đọc mā má mǎ mà) ---------- */
  function calibrate(samples, sr) {
    var items = [{ ch: '妈', py: 'mā' }, { ch: '麻', py: 'má' }, { ch: '马', py: 'mǎ', brk: true }, { ch: '骂', py: 'mà' }];
    var r = assess(samples, sr, items, null, null);
    if (r.error || r.track.segs.length !== 4) return { ok: false, reason: 'seg' };
    var ok = r.syl.filter(function (s) { return s.tone && s.tone.detected === s.exp; }).length;
    var f0 = r.track.f0, ref = r.track.ref, lv = r.track.segs.map(function (g) {
      var c = []; for (var i = g[0]; i < g[1]; i++) if (f0[i] > 0) c.push(12 * Math.log2(f0[i] / ref));
      c.sort(function (a, b) { return a - b; }); return { lo: c[Math.floor(c.length * 0.1)] || 0, hi: c[Math.floor(c.length * 0.9)] || 0, md: c[Math.floor(c.length / 2)] || 0 };
    });
    var top = Math.max(lv[0].md, lv[3].hi, lv[1].hi), bot = Math.min(lv[2].lo, lv[3].lo);
    var unit = Math.max(1.2, Math.min(3.2, (top - bot) / 4));
    var mid = (top + bot) / 2;
    return { ok: ok >= 3, nOk: ok, ref: Math.round(ref * Math.pow(2, mid / 12)), unit: Math.round(unit * 100) / 100, res: r };
  }
  /* ---------- Lời nhận xét (chữ) ---------- */
  function teacher(r, items) {
    var out = [];
    var bad = r.syl.map(function (s, i) { return { s: s, i: i }; }).filter(function (o) { return o.s.score != null && o.s.score < 80 && (o.s.diag.fix || o.s.diag.toneBad || o.s.diag.soundBad); })
      .sort(function (a, b) { return a.s.score - b.s.score; });
    var nTone = bad.filter(function (o) { return o.s.diag.toneBad; }).length, nSound = bad.filter(function (o) { return o.s.diag.soundBad; }).length;
    var sum;
    if (!bad.length) sum = r.pron >= 90 ? 'Câu này chị nói chuẩn rồi, cả âm và thanh điệu đều đúng.' : 'Các chữ đều đúng hướng, chỉ cần nói rõ và tự tin hơn.';
    else {
      var cat = [];
      if (nTone) cat.push(nTone + ' chữ sai thanh điệu');
      if (nSound) cat.push(nSound + ' chữ sai âm');
      sum = (bad.length === r.syl.length ? 'Cả ' + bad.length + ' chữ đều cần sửa: ' : 'Chị cần sửa ' + bad.length + ' chữ: ') + cat.join(' và ') + '.';
    }
    out.push({ kind: 'sum', text: sum });
    bad.forEach(function (o) { out.push({ kind: 'fix', i: o.i, ch: o.s.ch, py: o.s.py, score: o.s.score, need: o.s.diag.need, did: o.s.diag.did, fix: o.s.diag.fix }); });
    if (r.range != null && items.length > 2 && r.range < 3.5 && nTone >= 2) out.push({ kind: 'note', text: 'Cả câu giọng chị lên xuống rất ít, nghe đều đều. Tiếng Trung cần lên cao và xuống thấp rõ hơn tiếng Việt nhiều, chị mạnh dạn hơn nhé.' });
    if (r.pauses > 0) out.push({ kind: 'note', text: 'Chị ngắt hơi ' + r.pauses + ' lần giữa câu. Nói liền một hơi, đều nhịp như câu mẫu.' });
    else if (r.rate != null && r.rate < 1.6 && items.length > 2) out.push({ kind: 'note', text: 'Chị nói chậm và tách từng chữ. Khi đã quen, nói liền mạch hơn cho tự nhiên.' });
    var sandhi = r.syl.filter(function (s) { return s.exp !== s.cite && s.cite === 3 && !(s.diag.toneBad); });
    var goodCh = r.syl.filter(function (s) { return s.score != null && s.score >= 80; }).map(function (s) { return s.ch; });
    if (bad.length && goodCh.length) out.push({ kind: 'good', text: 'Đã đúng: ' + goodCh.join(' ') + (sandhi.length ? ' (biến điệu thanh 3 ở chữ ' + sandhi.map(function (s) { return s.ch; }).join(', ') + ' chuẩn rồi)' : '') + '.' });
    else if (!bad.length && sandhi.length) out.push({ kind: 'good', text: 'Biến điệu thanh 3 ở chữ ' + sandhi.map(function (s) { return s.ch; }).join(', ') + ' chuẩn rồi.' });
    return out;
  }

  /* ---------- Lời giáo viên giảng bằng giọng nói ----------
     Mỗi đoạn là một câu trong bộ câu cố định (đã thu sẵn thành file giọng đọc), xen chữ Hán đọc bằng giọng tiếng Trung.
     Mỗi ý chỉ nói một lần. who = 'cô' hoặc 'thầy'. */
  var ORD = ['Chữ thứ nhất cần sửa là', 'Chữ thứ hai là', 'Chữ thứ ba là'];
  var SAY = {
    score: function (v) { return 'Chị được ' + v + ' điểm.'; },
    perfect: 'Câu này chị nói chuẩn rồi, cả âm và thanh điệu đều đúng.',
    okish: 'Các chữ đều đúng hướng, chỉ cần nói rõ và tự tin hơn.',
    head: function (nb, all, cat) {
      if (cat === 'tone') return all ? 'Cả ' + nb + ' chữ đều cần sửa thanh điệu.' : 'Chị cần sửa thanh điệu ở ' + nb + ' chữ.';
      if (cat === 'sound') return all ? 'Cả ' + nb + ' chữ đều cần sửa phát âm.' : 'Chị cần sửa phát âm ở ' + nb + ' chữ.';
      return all ? 'Cả ' + nb + ' chữ đều cần sửa.' : 'Chị cần sửa ' + nb + ' chữ.';
    },
    both: function (a, b) { return 'Trong đó ' + a + ' chữ sai thanh điệu, ' + b + ' chữ sai âm.'; },
    need: function (t) { return 'Chữ này cần đọc ' + t + '.'; },
    listen: function (who) { return 'Chị nghe ' + who + ' đọc đúng nhé.'; },
    more: function (k) { return 'Còn ' + k + ' chữ nữa, chị xem phần chữ bên dưới nhé.'; },
    retry: 'Chị bấm Tập lại để thử lần nữa nhé.',
    flat: 'Cả câu giọng chị lên xuống rất ít, nghe đều đều. Tiếng Trung cần lên cao và xuống thấp rõ hơn tiếng Việt nhiều, chị mạnh dạn hơn nhé.',
    pause: function (k) { return 'Chị ngắt hơi ' + k + ' lần giữa câu. Nói liền một hơi, đều nhịp như câu mẫu.'; },
    slow: 'Chị nói chậm và tách từng chữ. Khi đã quen, nói liền mạch hơn cho tự nhiên.'
  };
  function lcFirst(x) { return x.charAt(0).toLowerCase() + x.slice(1); }
  /* Ghép các đoạn: thêm tiền tố vào đoạn đầu, thêm dấu chấm khi đoạn sau không phải chữ Hán. */
  function sayList(arr, prefix) {
    return arr.map(function (x, i) {
      if (typeof x !== 'string') return x;
      var t = i === 0 && prefix ? prefix + lcFirst(x) : x.charAt(0).toUpperCase() + x.slice(1);
      var nextZh = arr[i + 1] && typeof arr[i + 1] !== 'string';
      if (!nextZh && !/[.!?]$/.test(t)) t += '.';
      return { t: t };
    });
  }
  function speechParts(r, items, who) {
    who = who || 'cô';
    var P = [], vi = function (t) { P.push({ t: t }); };
    var com = r.comments, fixes = com.filter(function (c) { return c.kind === 'fix'; });
    var chars = items.map(function (it) { return it.ch; });
    vi(SAY.score(r.pron));
    if (!fixes.length) vi(r.pron >= 90 ? SAY.perfect : SAY.okish);
    else {
      var nt = fixes.filter(function (c) { return r.syl[c.i].diag.toneBad; }).length, ns = fixes.filter(function (c) { return r.syl[c.i].diag.soundBad; }).length;
      var cat = nt && ns ? 'both' : nt ? 'tone' : ns ? 'sound' : '';
      vi(SAY.head(fixes.length, fixes.length === r.syl.length && fixes.length > 1, cat));
      if (cat === 'both') vi(SAY.both(nt, ns));
    }
    fixes.slice(0, 3).forEach(function (c, k) {
      var s = r.syl[c.i], d = s.diag, sandhi = s.exp !== s.cite && s.cite === 3;
      vi(ORD[k]); P.push(zhp(c.ch, c.py));
      vi(SAY.need(c.need));
      P.push.apply(P, sayList(d.sayDid, 'Chị đã đọc: '));
      P.push.apply(P, sayList(d.sayFix, 'Cách sửa: '));
      vi(SAY.listen(who));
      if (sandhi && c.i + 1 < chars.length) P.push({ t: chars[c.i] + chars[c.i + 1], zh: true }); else P.push(zhp(c.ch, c.py));
    });
    if (fixes.length > 3) vi(SAY.more(fixes.length - 3));
    if (r.range != null && items.length > 2 && r.range < 3.5 && fixes.filter(function (c) { return r.syl[c.i].diag.toneBad; }).length >= 2) vi(SAY.flat);
    if (r.pauses > 0) vi(SAY.pause(r.pauses));
    else if (r.rate != null && r.rate < 1.6 && items.length > 2) vi(SAY.slow);
    if (r.quality && r.quality.warn) vi(QUALITY[r.quality.warn].t);
    if (r.pron < 90 && fixes.length) vi(SAY.retry);
    return P;
  }

  /* Toàn bộ câu tiếng Việt mà giáo viên có thể nói (để tạo sẵn file giọng đọc). finals: danh sách vần có trong bài. */
  function vocab(who, finals, maxN) {
    var out = {}, add = function (t) { out[t] = 1; }, addL = function (arr, prefix) { sayList(arr, prefix).forEach(function (x) { if (!x.zh) add(x.t); }); };
    var v, a, b, k;
    for (v = 0; v <= 100; v++) add(SAY.score(v));
    add(SAY.perfect); add(SAY.okish); add(SAY.retry); add(SAY.flat); add(SAY.slow); add(SAY.listen(who));
    ORD.forEach(add);
    for (a = 1; a <= maxN; a++) {
      add(SAY.more(a)); add(SAY.pause(a));
      [false, true].forEach(function (all) { ['', 'tone', 'sound', 'both'].forEach(function (c) { add(SAY.head(a, all, c)); }); });
      for (b = 1; b <= maxN; b++) add(SAY.both(a, b));
    }
    for (var e = 0; e <= 4; e++) [false, true].forEach(function (fin) { [e, 3].forEach(function (cite) { add(SAY.need(needText({ exp: e, cite: cite, final: fin }))); }); });
    // Chị đã đọc ...
    var dids = ['thanh điệu đúng'];
    [NOT_HEARD, SHORT_DID].forEach(function (d) { addL([d], 'Chị đã đọc: '); addL([d]); });
    var amts = ['gần như không', 'một chút', 'khá rõ', 'rất mạnh'], lv = ['cao', 'vừa', 'thấp'];
    var cats = [{ single: true, shape: 'flat' }, { single: true, shape: 'dip' }];
    lv.forEach(function (l) { cats.push({ single: false, shape: 'flat', lvl: l }); cats.push({ single: false, shape: 'dip', st: l }); });
    amts.forEach(function (m) { ['rise', 'fall'].forEach(function (sh) { cats.push({ single: true, shape: sh, amt: m }); lv.forEach(function (l) { cats.push({ single: false, shape: sh, amt: m, st: l }); }); }); });
    var sufs = ['', ', đúng hướng'].concat([1, 2, 3, 4].map(function (t) { return ', nên nghe giống ' + TONE_NAME[t]; }));
    cats.forEach(function (c) { sufs.forEach(function (sf) { dids.push(didPhrase(c) + sf); }); });
    dids.forEach(function (d) { addL([d], 'Chị đã đọc: '); });
    Object.keys(SAY_SND).forEach(function (kk) { var arr = [SAY_SND[kk], zhp('', ''), 'thay vì', zhp('', '')]; addL(arr, 'Chị đã đọc: '); addL(arr); });
    // Cách sửa ...
    var fx = [FX[0], NOT_HEARD_FIX, SHORT_FIX];
    [1, 2, 3, 4].forEach(function (t) { Object.keys(FX[t]).forEach(function (kk) { if (typeof FX[t][kk] === 'string') fx.push(FX[t][kk]); }); fx.push(toneHint(t)); });
    for (k = 0; k <= 100; k += 10) { fx.push(FX[2].pct(k)); fx.push(FX[4].pct(k)); }
    Object.keys(INI_TIP).forEach(function (kk) { fx.push(capS(INI_TIP[kk])); });
    (finals || []).forEach(function (f) { fx.push(capS(finTip(f) || genFinTip(f))); });
    fx.push(capS('nghe chậm câu mẫu rồi bắt chước từng âm'));
    fx.forEach(function (f) { addL([f], 'Cách sửa: '); addL([f]); });
    Object.keys(QUALITY).forEach(function (kk) { add(QUALITY[kk].t); if (QUALITY[kk].say) add(QUALITY[kk].say); });
    return Object.keys(out);
  }

  root.ZhVoice = { analyze: analyze, segment: segment, assess: assess, expectedTones: expectedTones, toneOf: toneOf, bare: bare, splitPy: splitPy, soundTip: soundTip,
    speechParts: speechParts, vocab: vocab, quality: quality, calibrate: calibrate, QUALITY: QUALITY, finTip: finTip,
    TONE_NAME: TONE_NAME, TONE_HOW: TONE_HOW, resample: resample, TPL: TPL };
})(typeof window !== 'undefined' ? window : globalThis);
