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
    var de = D[expected], margin = de - D[det];
    var score = Math.round(100 * Math.max(0, Math.min(1, 1 - (de - 0.5) / 2.6)));
    if (det !== expected && margin > 0.5) score = Math.min(score, Math.round(52 - Math.min(30, margin * 8)));
    else if (det !== expected) score = Math.min(score, 72);
    return { score: Math.max(0, score), detected: det, shape: describe(k), contour: k, margin: margin };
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
    h: 'âm đầu h: hơi xát từ cuống họng, gần "kh"'
  };
  function finTip(f) {
    if (/ü|v/.test(f)) return 'vần ü: tròn môi như "u" nhưng lưỡi đọc "i"';
    if (/^e(n|ng)?$/.test(f)) return 'vần e: đọc gần "ưa/ơ", không phải "e" tiếng Việt';
    if (/ng$/.test(f)) return 'vần -ng: kết thúc bằng "ng", đừng đọc thành "-n"';
    if (f === 'ou') return 'vần ou: gần "âu"';
    if (f === 'ui') return 'vần ui: đọc như "uây"';
    if (f === 'iu') return 'vần iu: đọc như "iêu"';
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
  function assess(samples, sr, items, heard) {
    var n = items.length, an = analyze(samples, sr);
    var voiced = []; for (var i = 0; i < an.n; i++) if (an.f0[i] > 0) voiced.push(an.f0[i]);
    if (voiced.length < 12 && !(heard && heard.chars.length)) return { error: 'silent' };
    var ref = median(voiced) || 200;
    var stAll = voiced.map(function (f) { return 12 * Math.log2(f / ref); });
    var R = pct(stAll, 0.92) - pct(stAll, 0.08);
    var unit = n > 1 ? Math.max(1.3, Math.min(2.6, R / 4)) : 2;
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
        tone = scoreTone(curve, exp[idx], { unit: unit, levelW: n > 2 ? 0.35 : 0.12, final: idx === n - 1 || it.brk, single: n === 1 });
      }
      var heardOk = null, heardAs = '';
      if (map) {
        heardOk = map[idx] >= 0;
        if (heardOk && heard.chars[map[idx]] !== it.ch) heardAs = heard.chars[map[idx]];
        if (!heardOk) heardAs = '';
      }
      var score;
      if (heardOk === false) score = tone ? Math.min(45, Math.round(tone.score * 0.45)) : 30;
      else if (heardOk === true) score = tone ? Math.min(Math.round(35 + tone.score * 0.65), tone.score < 60 ? 58 : 100) : 92;
      else score = tone ? tone.score : null;
      return { ch: it.ch, py: it.py, cite: cite[idx], exp: exp[idx], seg: seg, tone: tone, heardOk: heardOk, heardAs: heardAs, score: score };
    });

    var scored = syl.filter(function (s) { return s.score != null; });
    var toneScored = syl.filter(function (s) { return s.tone; });
    var pron = scored.length ? Math.round(mean(scored.map(function (s) { return s.score; }))) : 0;
    var toneAvg = toneScored.length ? Math.round(mean(toneScored.map(function (s) { return s.tone.score; }))) : null;
    var acc = map ? Math.round(100 * syl.filter(function (s) { return s.heardOk; }).length / n) : null;
    var flu = null, pauses = 0;
    if (segs.length === n && n > 1) {
      for (var g = 0; g < n - 1; g++) if (!items[g].brk && (segs[g + 1][0] - segs[g][1]) * an.hop > 0.38) pauses++;
      var dur = (segs[n - 1][1] - segs[0][0]) * an.hop, rate = n / Math.max(0.3, dur);
      flu = Math.round(Math.max(35, Math.min(100, 100 - pauses * 15 - (rate < 1.8 ? (1.8 - rate) * 30 : 0))));
    }
    var res = { pron: pron, tone: toneAvg, acc: acc, flu: flu, pauses: pauses, syl: syl, heard: heard ? heard.chars.join('') : null,
      track: { f0: Array.from(an.f0), ref: ref, hop: an.hop, segs: segs }, unit: unit, rawRuns: sg.raw };
    res.comments = teacher(res, items);
    res.speech = speechParts(res, items);
    return res;
  }

  /* ---------- Lời nhận xét của cô giáo ---------- */
  function teacher(r, items) {
    var out = [], n = items.length;
    var open = r.pron >= 90 ? 'Rất tốt! Câu này chị nói gần như chuẩn rồi.' : r.pron >= 75 ? 'Khá tốt! Chỉ còn vài chỗ nhỏ cần chỉnh.' :
      r.pron >= 55 ? 'Được rồi, nhưng còn mấy chỗ cô muốn chị sửa.' : 'Mình luyện lại câu này nhé, cô chỉ từng chỗ cho chị.';
    out.push({ kind: 'open', text: open });
    var probs = r.syl.map(function (s, i) { return { s: s, i: i }; }).filter(function (o) { return o.s.score != null && o.s.score < 75; })
      .sort(function (a, b) { return a.s.score - b.s.score; }).slice(0, 3);
    probs.forEach(function (o) {
      var s = o.s, t = s.tone, lab = s.ch + ' (' + s.py + ')';
      if (s.heardOk === false) {
        out.push({ kind: 'fix', i: o.i, text: 'Chữ ' + lab + ': máy chưa nghe ra chữ này. Chú ý ' + soundTip(s.py) + '.' });
      } else if (t && t.detected !== s.exp && t.margin > 0.5) {
        var why = s.exp !== s.cite ? ' (chữ này đứng trước một thanh 3 khác nên đọc thành thanh 2)' : '';
        out.push({ kind: 'fix', i: o.i, text: 'Chữ ' + lab + ': chị đọc ' + t.shape + ', nghe giống ' + TONE_NAME[t.detected] + '. Chữ này là ' + TONE_NAME[s.exp] + why + ': ' + TONE_HOW[s.exp] + '.' });
      } else if (t) {
        out.push({ kind: 'fix', i: o.i, text: 'Chữ ' + lab + ': thanh điệu chưa rõ. ' + TONE_NAME[s.exp].charAt(0).toUpperCase() + TONE_NAME[s.exp].slice(1) + ' cần ' + TONE_HOW[s.exp] + '.' });
      } else if (s.heardAs) {
        out.push({ kind: 'fix', i: o.i, text: 'Chữ ' + lab + ': máy nghe thành "' + s.heardAs + '". Có thể sai thanh, chị ' + TONE_HOW[s.exp] + '.' });
      }
    });
    var sandhi = r.syl.filter(function (s) { return s.exp !== s.cite && s.cite === 3; });
    if (sandhi.length && !probs.some(function (o) { return o.s.exp !== o.s.cite; })) {
      var good = sandhi.every(function (s) { return !s.tone || s.tone.detected === 2 || s.tone.score >= 70; });
      out.push({ kind: good ? 'good' : 'note', text: (good ? 'Chị biến điệu thanh 3 đúng rồi: ' : 'Nhớ biến điệu: ') + sandhi.map(function (s) { return s.ch; }).join(', ') + ' đứng trước thanh 3 nên đọc thành thanh 2.' });
    }
    if (r.pauses > 0) out.push({ kind: 'note', text: 'Chị ngắt quãng ' + r.pauses + ' lần giữa câu. Thử nói liền một hơi, đều nhịp như câu mẫu.' });
    var best = r.syl.filter(function (s) { return s.score >= 90; });
    if (best.length && r.pron < 90 && best.length < n) out.push({ kind: 'good', text: 'Đọc hay: ' + best.slice(0, 3).map(function (s) { return s.ch; }).join(' ') + '. Giữ nguyên như vậy nhé.' });
    if (r.pron < 90) {
      var focus = probs.length ? probs.map(function (o) { return o.s.ch; }).join(', ') : '';
      out.push({ kind: 'next', text: focus ? 'Bấm "Tập lại", nghe cô đọc mẫu, chú ý chữ ' + focus + ', rồi nói lại một lần nữa.' : 'Bấm "Tập lại" rồi nói lại cho thật rõ nhé.' });
    }
    return out;
  }

  /* ---------- Lời cô giảng bằng giọng nói ----------
     Trả về các đoạn để đọc lần lượt: đoạn tiếng Việt và đoạn chữ Hán (zh: true) đọc bằng giọng tiếng Trung. */
  var TONE_SPOKEN = [
    'Chữ này đọc nhẹ và ngắn thôi, không nhấn.',
    'Thanh 1 thì chị giữ giọng cao và đều, kéo ngang ra, không lên cũng không xuống, giống như hát một nốt cao.',
    'Thanh 2 giống dấu sắc trong tiếng Việt. Chị bắt đầu ở giọng vừa rồi đưa lên cao, giống khi đọc chữ "má".',
    'Thanh 3 giống dấu hỏi trong tiếng Việt. Chị hạ giọng xuống thật thấp, giống khi đọc chữ "mả".',
    'Thanh 4 giống dấu nặng nhưng mạnh hơn. Chị bắt đầu từ giọng cao rồi cho rơi mạnh xuống, thật dứt khoát, giống khi ra lệnh "Đi!".'
  ];
  function speechParts(r, items) {
    var P = [], vi = function (t) { P.push({ t: t }); }, zh = function (t) { P.push({ t: t, zh: true }); };
    vi('Chị được ' + r.pron + ' điểm.');
    vi(r.pron >= 90 ? 'Rất tốt! Câu này chị nói gần như chuẩn rồi, cô khen chị.' : r.pron >= 75 ? 'Khá tốt! Chỉ còn một vài chỗ nhỏ thôi, cô chỉ cho chị nhé.' :
      r.pron >= 55 ? 'Được rồi, nhưng còn mấy chỗ chị cần sửa. Chị nghe cô giải thích nhé.' : 'Câu này mình cần luyện thêm. Chị đừng lo, cô chỉ từng chỗ một nhé.');
    var chars = items.map(function (it) { return it.ch; });
    var probs = r.syl.map(function (s, i) { return { s: s, i: i }; }).filter(function (o) { return o.s.score != null && o.s.score < 75; })
      .sort(function (a, b) { return a.s.score - b.s.score; }).slice(0, 2);
    probs.forEach(function (o, k) {
      var s = o.s, t = s.tone, sandhi = s.exp !== s.cite;
      var demo = sandhi && o.i + 1 < chars.length ? chars[o.i] + chars[o.i + 1] : s.ch;
      vi(k === 0 ? 'Đầu tiên là chữ' : 'Tiếp theo là chữ'); zh(s.ch);
      if (s.heardOk === false) {
        vi('Chữ này cô chưa nghe rõ. Chị chú ý ' + soundTip(s.py).replace(':', ',') + '.');
      } else if (t && t.detected !== s.exp && t.margin > 0.5) {
        vi('Chị đang đọc giọng ' + t.shape + ', nên nghe giống ' + TONE_NAME[t.detected] + '. Nhưng chữ này phải đọc ' + TONE_NAME[s.exp] + '.'
          + (sandhi ? ' Vì nó đứng ngay trước một chữ thanh 3 khác, nên mình đổi thành thanh 2.' : ''));
        vi(TONE_SPOKEN[s.exp]);
      } else if (t) {
        vi('Thanh điệu của chữ này chưa rõ ràng.'); vi(TONE_SPOKEN[s.exp]);
      } else {
        vi('Chữ này chưa chuẩn. ' + TONE_SPOKEN[s.exp]);
      }
      vi('Chị nghe cô đọc nhé.'); zh(demo); zh(demo);
    });
    var sandhiAll = r.syl.filter(function (s) { return s.exp !== s.cite && s.cite === 3; });
    if (sandhiAll.length && !probs.some(function (o) { return o.s.exp !== o.s.cite; }) && sandhiAll.every(function (s) { return !s.tone || s.tone.detected === 2 || s.tone.score >= 70; }))
      vi('Chỗ hai thanh 3 đứng liền nhau, chị đã đổi chữ đầu thành thanh 2, đúng rồi, giỏi lắm.');
    if (r.pauses > 0) vi('Chị còn ngắt hơi ' + r.pauses + ' lần giữa câu. Lần sau chị nói liền một hơi, đều nhịp như cô đọc nhé.');
    if (probs.length && r.pron < 90) vi('Những chữ còn lại chị đọc tốt rồi.');
    vi(r.pron < 90 ? 'Bây giờ chị bấm nút Tập lại, nghe cô đọc mẫu, rồi nói lại một lần nữa nhé.' : 'Chị bấm nút Tiếp tục để sang câu tiếp theo nhé.');
    return P;
  }

  root.ZhVoice = { analyze: analyze, segment: segment, assess: assess, expectedTones: expectedTones, toneOf: toneOf, bare: bare, splitPy: splitPy, soundTip: soundTip,
    speechParts: speechParts, TONE_NAME: TONE_NAME, TONE_HOW: TONE_HOW, resample: resample, TPL: TPL };
})(typeof window !== 'undefined' ? window : globalThis);
