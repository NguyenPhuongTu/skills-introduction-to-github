/* Ứng dụng Nói Tiếng Trung: lộ trình bài học, bài tập, chấm phát âm, luyện thanh điệu, ôn tập. */
(function () {
  'use strict';
  var V = window.ZhVoice;
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var isCJK = function (c) { return /[㐀-鿿]/.test(c); };
  var CLAUDE_CHAT = 'https://claude.ai/artifact/SAsy1r7SnzcLbu6s6ADi77#tro-chuyen';

  /* ---------- Lưu tiến độ ---------- */
  var KEY = 'noi-tieng-trung-v1';
  var S = { xp: 0, days: {}, best: {}, parts: {}, weak: {}, goal: 30, rate: 0.9, useSR: true, silentHits: 0, teacherVoice: true, talkRate: 1, teacher: 'nana', cal: null };
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { }
  var Snd = window.Sound;
  Snd.setTeacher(S.teacher);
  function T() { return Snd.teacher(); }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { } }
  function dkey(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function today() { return dkey(new Date()); }
  function streak() { var n = 0, d = new Date(); if (!S.days[dkey(d)]) d.setDate(d.getDate() - 1); while (S.days[dkey(d)]) { n++; d.setDate(d.getDate() - 1); } return n; }
  function addXP(n) { S.xp += n; S.days[today()] = (S.days[today()] || 0) + n; save(); }

  /* ---------- Dữ liệu ---------- */
  function mk(a, id) {
    var zh = a[0], sy = a[1].split(/[\s,.!?;:]+/).map(function (s) { return s.replace(/[^A-Za-zÀ-ɏ]/g, ''); }).filter(Boolean);
    var chars = [], parts = [], arr = Array.from(zh);
    arr.forEach(function (c, i) {
      if (!isCJK(c)) { if (parts.length && /[，。！？、,.!?；;]/.test(c)) parts[parts.length - 1].brk = true; return; }
      chars.push(c); parts.push({ ch: c, py: sy[chars.length - 1] || '', brk: false });
    });
    return { id: id, zh: zh, py: a[1], vi: a[2], tip: a[3], chars: chars, sy: sy, parts: parts };
  }
  var UNITS = window.LESSONS.map(function (u, ui) {
    var items = u.items.map(function (a, i) { return mk(a, u.id + '-' + i); });
    var np = Math.ceil(items.length / 4), size = Math.ceil(items.length / np), parts = [];
    for (var p = 0; p < np; p++) parts.push(items.slice(p * size, (p + 1) * size));
    return { id: u.id, idx: ui, name: u.name, zh: u.zh, items: items, parts: parts };
  });
  var TSETS = window.TONE_SETS.map(function (t) { return { id: t.id, name: t.name, items: t.items.map(function (a, i) { return mk(a, 't-' + t.id + '-' + i); }) }; });
  var ALL = {};
  UNITS.forEach(function (u) { u.items.forEach(function (it) { ALL[it.id] = it; }); });
  TSETS.forEach(function (t) { t.items.forEach(function (it) { ALL[it.id] = it; }); });
  var SENT = UNITS.reduce(function (a, u) { return a.concat(u.items); }, []);

  /* ---------- Tiện ích giao diện ---------- */
  var toastT = 0;
  function toast(m) { var t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, 4500); }
  function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function stars(n) { return '<span class="stars" aria-label="' + n + ' sao">' + '★'.repeat(n) + '<s>' + '★'.repeat(3 - n) + '</s></span>'; }
  var col = function (v) { return v >= 80 ? 'var(--ok)' : v >= 60 ? 'var(--mid)' : 'var(--bad)'; };
  var cls = function (v) { return v == null ? '' : v >= 80 ? 'ok' : v >= 60 ? 'mid' : 'no'; };
  var I = {
    spk: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
    spkBig: '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
    mic: '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
    stop: '<svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    retry: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v4h4"/></svg>',
    x: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    back: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
    flame: '<svg width="22" height="22" viewBox="0 0 24 24" fill="#ffd24a"><path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-4-1-6 1-9z"/></svg>'
  };
  function boxes(it, res, sel) {
    return '<div class="boxes" style="--n:' + it.chars.length + '">' + it.chars.map(function (c, i) {
      var s = it.sy[i] || '', r = res && res.syl[i], tag = res ? 'button' : 'div';
      return '<' + tag + (res ? ' type="button" data-act="cell" data-i="' + i + '"' : '') + ' class="cell ' + (r ? cls(r.score) : '') + (res && sel === i ? ' sel' : '') + '"><span class="py t' + V.toneOf(s) + '">' + esc(s) + '</span><div class="bx"><span class="hz">' + esc(c) + '</span></div>' + (r ? '<span class="sc">' + (r.score == null ? '–' : r.score) + '</span>' : '') + '</' + tag + '>';
    }).join('') + '</div>';
  }

  /* ---------- Giọng đọc (file giọng AI của Thầy Tú / Cô Nana, thiếu thì dùng giọng máy) ---------- */
  var warnedVi = false;
  function slowRate() { return S.rate < 0.8; }
  /* Đọc mẫu tiếng Trung. */
  function say(text, slow) { return Snd.play([{ t: text, zh: true, slow: !!slow || slowRate() }], { zhRate: S.rate }); }
  /* Đọc một chữ đúng âm tiết (kể cả chữ nhiều cách đọc). */
  function sayChar(ch, py, slow) { return Snd.play([{ t: ch, zh: true, py: py, slow: !!slow }], { zhRate: S.rate }); }
  /* Giáo viên giảng: đọc lần lượt đoạn tiếng Việt và chữ Hán. */
  function speakSeq(parts, onEnd) {
    return Snd.play(parts, { rate: S.talkRate, zhRate: 0.75, onMissingVi: function () {
      if (!warnedVi) { warnedVi = true; toast('Máy chưa có giọng đọc tiếng Việt cho câu này. Vào Cài đặt → Ngôn ngữ → Chuyển văn bản thành giọng nói để tải giọng tiếng Việt.'); }
    } }).then(function (done) { if (onEnd) onEnd(done); });
  }
  function stopAudio() { Snd.stop(); }
  function prefetchItem(it) { Snd.prefetch([{ t: it.zh, zh: true, slow: slowRate() }, { t: it.zh, zh: true, slow: true }]); }

  /* ---------- Ghi âm và nhận dạng ---------- */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var D = '零一二三四五六七八九';
  function n2zh(n) { return n < 10 ? D[n] : n < 20 ? '十' + (n % 10 ? D[n % 10] : '') : D[Math.floor(n / 10)] + '十' + (n % 10 ? D[n % 10] : ''); }
  function heardFrom(text) {
    if (!text) return null;
    var t = text.replace(/\d+/g, function (s) { return s.length > 2 ? Array.from(s).map(function (d) { return D[d]; }).join('') : n2zh(+s); });
    var chars = Array.from(t).filter(isCJK);
    if (!chars.length || !window.pinyinPro) return chars.length ? null : { chars: [], pys: [], raw: text };
    return { chars: chars, pys: window.pinyinPro.pinyin(chars.join(''), { type: 'array' }), raw: text };
  }
  /* Thu giọng.
     - Tắt các bộ lọc tự động của trình duyệt (tự chỉnh âm lượng, lọc ồn, khử vọng) vì chúng làm méo cao độ giọng.
     - Đo tiếng ồn nền 0,2 giây đầu, rồi kêu "tít" (và rung trên Android) báo micro đã sẵn sàng.
     - Tự dừng khi chị im lặng; thời gian chờ dài hơn với câu dài và khi chị còn ngập ngừng.
     - Thu xong tắt hẳn micro và trả loa về chế độ phát (iPhone hết bị nhỏ tiếng / ra loa thoại).
     cb: { level(v 0..1, loud), live(text), ready() }, n: số chữ của câu. */
  function record(cb, n) {
    cb = cb || {}; n = n || 1;
    var stopFlag = false, stopper = null;
    var ctrl = { stop: function () { stopFlag = true; if (stopper) stopper(); } };
    ctrl.done = (async function () {
      if (window.__fakeAudio) { await new Promise(function (r) { setTimeout(r, 120); }); if (cb.ready) cb.ready(); await new Promise(function (r) { setTimeout(r, 80); }); return window.__fakeAudio; }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw { code: 'nomic' };
      Snd.stop(); Snd.session('play-and-record');
      var stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } }); }
      catch (e) {
        Snd.session('playback');
        throw { code: e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'nomic', msg: String(e && e.message || e) };
      }
      var AC = window.AudioContext || window.webkitAudioContext, ctx = new AC();
      try { await ctx.resume(); } catch (e) { }
      var rate = ctx.sampleRate, src = ctx.createMediaStreamSource(stream), mute = ctx.createGain(), node = null, proc = null;
      mute.gain.value = 0;
      var chunks = [], total = 0, speech = false, speechSamples = 0, quietSince = 0, floorSum = 0, floorN = 0, readyAt = -1, lastSpeech = 0;
      var sil = Math.max(1100, Math.min(1800, 900 + 70 * n)), maxDur = Math.min(15, 3 + n * 0.9);
      var sr = null, text = '', srErr = '', srEnded = Promise.resolve();
      if (S.useSR && SR) {
        try {
          sr = new SR(); sr.lang = 'zh-CN'; sr.interimResults = true; sr.continuous = false; sr.maxAlternatives = 1;
          srEnded = new Promise(function (res) { sr.onend = res; });
          sr.onresult = function (e) { var t = ''; for (var i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; text = t; if (cb.live) cb.live(t); };
          sr.onerror = function (e) { srErr = e.error || 'err'; };
          sr.start();
        } catch (e) { sr = null; }
      }
      await new Promise(function (resolve) {
        var fin = false; var finish = function () { if (!fin) { fin = true; resolve(); } };
        stopper = finish;
        var onChunk = function (d) {
          if (fin) return;
          chunks.push(d); total += d.length;
          var s2 = 0, pk = 0; for (var i = 0; i < d.length; i++) { s2 += d[i] * d[i]; var a = d[i] < 0 ? -d[i] : d[i]; if (a > pk) pk = a; }
          var r = Math.sqrt(s2 / d.length), t = total / rate;
          if (readyAt < 0) {
            floorSum += r; floorN++;
            if (t >= 0.2) { readyAt = total; Snd.beep(); try { if (navigator.vibrate) navigator.vibrate(40); } catch (e) { } if (cb.ready) cb.ready(); }
            return;
          }
          var el = (total - readyAt) / rate;
          var floor = floorN ? floorSum / floorN : 0.002, thr = Math.max(0.005, floor * 3.2);
          if (cb.level) { var db = 20 * Math.log10(Math.max(1e-5, r)); cb.level(Math.max(0, Math.min(1, (db + 55) / 50)), pk > 0.98); }
          if (el < 0.15) return;   // bỏ qua tiếng "tít"
          if (r > thr) { speech = true; quietSince = 0; speechSamples += d.length; lastSpeech = el; }
          else if (speech) {
            if (!quietSince) quietSince = el;
            var wait = speechSamples / rate < n * 0.14 ? 2000 : sil;   // còn ngập ngừng giữa câu thì chờ lâu hơn
            if ((el - quietSince) * 1000 > wait) finish();
          }
          if (el > maxDur || (!speech && el > 8)) finish();
        };
        var go = function () { if (stopFlag) finish(); };
        var useProc = function () {
          proc = ctx.createScriptProcessor(2048, 1, 1);
          proc.onaudioprocess = function (e) { onChunk(new Float32Array(e.inputBuffer.getChannelData(0))); };
          src.connect(proc); proc.connect(mute); mute.connect(ctx.destination); go();
        };
        if (ctx.audioWorklet && window.AudioWorkletNode) {
          ctx.audioWorklet.addModule('rec-worklet.js').then(function () {
            node = new AudioWorkletNode(ctx, 'rec-proc');
            node.port.onmessage = function (e) { onChunk(e.data); };
            src.connect(node); node.connect(mute); mute.connect(ctx.destination); go();
          }).catch(useProc);
        } else useProc();
      });
      try { if (node) { node.port.onmessage = null; node.disconnect(); } if (proc) { proc.onaudioprocess = null; proc.disconnect(); } src.disconnect(); mute.disconnect(); } catch (e) { }
      stream.getTracks().forEach(function (t) { t.stop(); });
      try { await ctx.close(); } catch (e) { }
      if (sr) { try { sr.stop(); } catch (e) { } await Promise.race([srEnded, new Promise(function (r) { setTimeout(r, 2000); })]); }
      Snd.session('playback');
      var x = new Float32Array(total), o = 0; chunks.forEach(function (c) { x.set(c, o); o += c.length; });
      if (readyAt >= 0) x.fill(0, readyAt, Math.min(total, readyAt + Math.round(rate * 0.15)));   // xóa tiếng "tít"
      // cắt bớt im lặng dài ở cuối, giữ 0,3 giây
      var end = readyAt >= 0 && lastSpeech ? Math.min(total, readyAt + Math.round((lastSpeech + 0.3) * rate)) : total;
      return { samples: x.subarray(0, end), sr: rate, text: text, srErr: srErr };
    })();
    return ctrl;
  }

  /* ---------- Phần nói và chấm điểm (dùng chung) ---------- */
  var SP = null;   // trạng thái phần nói đang hiển thị
  var recCtl = null;
  function newSpeak(it) { return { it: it, phase: 'idle', res: null, err: null, sel: -1, live: '', ready: false }; }
  function ring(v) { var r = 44, c = 2 * Math.PI * r, off = c * (1 - v / 100); return '<div class="ring"><svg viewBox="0 0 104 104"><circle cx="52" cy="52" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="11"/><circle cx="52" cy="52" r="' + r + '" fill="none" stroke="' + col(v) + '" stroke-width="11" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg><div><span><b>' + v + '</b><small>điểm</small></span></div></div>'; }
  function bar(n, v) { return '<div class="bar"><span>' + n + '</span><div class="meter"><i style="width:' + (v == null ? 0 : v) + '%;background:' + (v == null ? 'transparent' : col(v)) + '"></i></div><b>' + (v == null ? '–' : v) + '</b></div>'; }
  function speakHTML(sp) {
    var it = sp.it, h = boxes(it, sp.res, sp.sel);
    h += '<p class="vi">' + esc(it.vi) + '</p>';
    h += '<div class="listen"><button class="btn" type="button" data-act="say">' + I.spk + ' Nghe</button><button class="btn" type="button" data-act="slow">' + I.spk + ' Nghe chậm</button></div>';
    h += micHTML(sp, sp.res ? 'Bấm để nói lại' : 'Bấm rồi nói theo');
    if (sp.err) h += '<div class="err"><b>' + esc(sp.err.t) + '</b>' + esc(sp.err.d) + '</div>';
    if (sp.res) h += resultHTML(sp);
    return h;
  }
  function diagRows(d, tip) {
    var ok = !d.fix;
    return '<dl class="dg"><dt>Cần đọc</dt><dd>' + esc(cap(d.need || '')) + '.</dd>'
      + '<dt>Chị đã đọc</dt><dd class="' + (ok ? 'ok' : 'bad') + '">' + esc(cap(d.did || '')) + '.</dd>'
      + (d.fix ? '<dt>Cách sửa</dt><dd class="fx">' + esc(d.fix) + '</dd>' : '')
      + '</dl>';
  }
  function cap(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; }
  function commentHTML(c) {
    if (c.kind !== 'fix') return '<p class="k-' + c.kind + '">' + esc(c.text) + '</p>';
    return '<div class="fixc"><div class="fh"><span class="zh">' + esc(c.ch) + '</span><span class="py">' + esc(c.py) + '</span><b style="color:' + col(c.score) + '">' + c.score + '</b>'
      + '<button class="btn sm" type="button" data-act="saych" data-i="' + c.i + '" aria-label="Nghe chữ ' + esc(c.ch) + '">' + I.spk + '</button></div>'
      + diagRows(c) + '</div>';
  }
  /* Nút micro + trạng thái + thanh độ to (dùng chung cho bài nói và đo giọng). */
  function micHTML(sp, idleLabel) {
    var rec = sp.phase === 'rec', busy = sp.phase === 'busy', model = sp.phase === 'model', t = T();
    var label = rec ? (sp.ready ? 'Đang nghe… chị nói đi' : 'Đang mở micro…') : busy ? t.Who + ' đang chấm…' : model ? 'Nghe ' + t.who + ' đọc mẫu…' : idleLabel;
    var small = rec ? (sp.ready ? esc(sp.live) || 'Nói xong im lặng một chút, máy tự dừng.' : 'Đợi tiếng "tít" rồi mới nói.') : model ? t.Who + ' đọc xong, micro tự bật, chị nói theo nhé.' : 'Cầm máy cách miệng khoảng một gang tay. Nói xong máy tự dừng và chấm điểm.';
    return '<div class="micwrap"><button class="mic' + (rec ? ' on' : '') + (rec && sp.ready ? ' ready' : '') + '" id="micBtn" type="button" data-act="mic" aria-label="' + (rec ? 'Dừng' : 'Bấm để nói') + '"' + (busy ? ' disabled' : '') + '>' + (rec ? I.stop : I.mic) + '</button>'
      + '<b id="micLbl">' + label + '</b>'
      + (rec ? '<div class="lvl" aria-hidden="true"><i id="lvlBar"></i></div>' : '')
      + '<small id="liveTxt"' + (rec && sp.ready && sp.live ? ' class="zh"' : '') + '>' + small + '</small></div>';
  }
  function resultHTML(sp) {
    var r = sp.res, it = sp.it;
    var h = '<div class="result"><div class="scores">' + ring(r.pron) + '<div class="bars">' + bar('Thanh điệu', r.tone) + bar('Đúng âm', r.acc) + bar('Lưu loát', r.flu) + '</div></div>';
    var t = T();
    h += '<div class="teacher"><div class="ava" aria-hidden="true">' + t.ava + '</div><div class="bubble"><div class="who">' + t.name + ' nhận xét</div>'
      + '<button class="btn talk' + (sp.talking ? ' on' : '') + '" type="button" data-act="talk">' + (sp.talking ? I.stop.replace('width="30" height="30"', 'width="18" height="18"') + ' Dừng lời ' + t.who : I.spk + ' Nghe ' + t.who + ' giảng') + '</button>'
      + r.comments.map(commentHTML).join('')
      + (r.heard != null && r.heard !== '' ? '<p class="heard">Máy nghe được: <span class="zh">' + esc(r.heard) + '</span></p>' : '')
      + (r.onlyChars ? '<p class="heard">Lần này máy chưa đo được cao độ giọng nên chỉ chấm theo chữ.</p>' : '')
      + '</div></div>';
    if (r.track.segs.length) h += '<div class="fig" id="graph" aria-label="Đường cao độ giọng chị so với thanh chuẩn"></div><div class="figcap"><span>Giọng chị</span><span class="e">Đường thanh chuẩn</span></div>';
    if (sp.sel >= 0 && r.syl[sp.sel]) {
      var s = r.syl[sp.sel], d = s.diag || {};
      h += '<div class="detail"><h3><span class="zh">' + esc(s.ch) + '</span> · <span class="t' + s.cite + '">' + esc(s.py) + '</span> · ' + (s.score == null ? '–' : s.score + ' điểm') + '</h3>'
        + diagRows(d, true)
        + '<button class="btn" type="button" data-act="saych" data-i="' + sp.sel + '">' + I.spk + ' Nghe chữ này</button></div>';
    } else h += '<p class="note">Chạm vào từng ô chữ để xem ' + T().who + ' giải thích chi tiết.</p>';
    return h + '</div>';
  }
  var graphRO = null;
  function drawGraph() {
    var el = $('#graph'); if (!el || !SP || !SP.res) return;
    var r = SP.res, tr = r.track, it = SP.it;
    var paint = function () {
      var W = el.clientWidth, H = el.clientHeight; if (!W) return;
      var a = Math.max(0, tr.segs[0][0] - 6), b = tr.segs[tr.segs.length - 1][1] + 6;
      var L = 8, R = 8, T = 10, B = 34;
      var x = function (i) { return L + (i - a) / Math.max(1, b - a) * (W - L - R); };
      var y = function (st) { st = Math.max(-9, Math.min(9, st)); return T + (1 - (st + 9) / 18) * (H - T - B); };
      var g = '';
      tr.segs.forEach(function (s, k) {
        if (k % 2) g += '<rect x="' + x(s[0]).toFixed(1) + '" y="' + T + '" width="' + (x(s[1]) - x(s[0])).toFixed(1) + '" height="' + (H - T - B) + '" fill="var(--line)" opacity=".45"/>';
        var sy = r.syl[k];
        if (sy && sy.exp) {
          var key = sy.exp === 3 ? (it.chars.length === 1 || k === tr.segs.length - 1 ? '3f' : '3h') : sy.exp, tpl = V.TPL[key], pts = [];
          var s0 = s[0] + (s[1] - s[0]) * 0.12, s1 = s[1] - (s[1] - s[0]) * 0.06;
          tpl.forEach(function (v, j) { pts.push(x(s0 + (s1 - s0) * j / (tpl.length - 1)).toFixed(1) + ',' + y((v - 3) * r.unit).toFixed(1)); });
          g += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="var(--ok)" stroke-width="3" stroke-dasharray="6 5" stroke-linecap="round"/>';
        }
        var cx = (x(s[0]) + x(s[1])) / 2;
        g += '<text x="' + cx.toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="16" font-family="Noto Serif SC,serif" fill="var(--ink)">' + esc(it.chars[k] || '') + '</text>';
      });
      var path = '', pen = false;
      for (var i = a; i < b; i++) {
        var f = tr.f0[i];
        if (f > 0) { var st = 12 * Math.log2(f / tr.ref); path += (pen ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(st).toFixed(1); pen = true; } else pen = false;
      }
      g += '<path d="' + path + '" fill="none" stroke="var(--red)" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>';
      el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' + g + '</svg>';
    };
    if (graphRO) graphRO.disconnect();
    graphRO = new ResizeObserver(paint); graphRO.observe(el); paint();
  }
  function refreshSpeak() { var h = $('#speakArea'); if (h && SP) { h.innerHTML = speakHTML(SP); drawGraph(); } if (onSpeakChange) onSpeakChange(); }
  var onSpeakChange = null;
  function micErr(e) {
    return e && e.code === 'denied' ? { t: 'Chưa được phép dùng micro.', d: ' Chị bấm biểu tượng ổ khóa (hoặc "aA" trên iPhone) cạnh địa chỉ trang → cho phép Micro, rồi bấm lại.' }
      : { t: 'Không bật được micro.', d: ' Chị mở trang bằng Chrome (Android) hoặc Safari (iPhone) và thử lại. Nếu đang dùng tai nghe Bluetooth, hãy tháo ra để dùng micro của điện thoại. ' + (e && e.msg || '') };
  }
  /* Bắt đầu thu cho một trạng thái nói sp; refresh() vẽ lại; xong gọi onRec(rec) hoặc onErr(e). */
  function startRec(sp, refresh, onRec, onErr) {
    stopAudio();
    sp.phase = 'rec'; sp.ready = false; sp.err = null; sp.live = ''; sp.sel = -1; sp.talking = false;
    refresh();
    recCtl = record({
      ready: function () { sp.ready = true; var b = $('#micBtn'), l = $('#micLbl'), t = $('#liveTxt'); if (b) b.classList.add('ready'); if (l) l.textContent = 'Đang nghe… chị nói đi'; if (t) t.textContent = 'Nói xong im lặng một chút, máy tự dừng.'; },
      level: function (lv, loud) { var b = $('#lvlBar'); if (b) { b.style.width = (lv * 100).toFixed(0) + '%'; b.className = loud ? 'loud' : lv < 0.35 ? 'low' : ''; } },
      live: function (t) { sp.live = t; var e = $('#liveTxt'); if (e) { e.textContent = t; e.className = 'zh'; } }
    }, sp.it.parts.length);
    recCtl.done.then(function (rec) { recCtl = null; onRec(rec); }, function (e) { recCtl = null; onErr(e); });
  }
  function micPress() {
    if (!SP) return;
    if (SP.phase === 'rec') { if (recCtl) recCtl.stop(); return; }
    if (SP.phase === 'busy') return;
    var sp = SP;
    startRec(sp, refreshSpeak, function (rec) {
      if (SP !== sp) return;
      sp.phase = 'busy'; refreshSpeak();
      setTimeout(function () { if (SP === sp) grade(sp, rec); }, 30);
    }, function (e) {
      if (SP !== sp) return;
      sp.phase = 'idle'; sp.err = micErr(e); refreshSpeak();
    });
  }
  /* Kiểm tra chất lượng bản thu rồi chấm. */
  function grade(sp, rec) {
    var it = sp.it, n = it.parts.length, heard = heardFrom(rec.text);
    var q = V.quality(rec.samples, rec.sr, n);
    // Máy đã nghe đủ, đúng cả câu thì chỉ cảnh báo nhẹ, không bắt nói lại.
    var heardAll = heard && heard.chars.length && it.chars.every(function (c) { return heard.chars.indexOf(c) >= 0; });
    if (q.block && heardAll && q.block !== 'loud') { q.warn = q.block === 'noisy' ? 'wNoisy' : 'wQuiet'; q.block = null; }
    sp.phase = 'idle';
    if (q.block && !(q.block === 'short' && heard && heard.chars.length >= n)) {
      var Q = V.QUALITY[q.block];
      sp.res = null; sp.err = { t: Q.t, d: ' ' + Q.say };
      refreshSpeak();
      if (S.teacherVoice) speakSeq([{ t: Q.say }]);
      return;
    }
    var r = V.assess(rec.samples, rec.sr, it.parts, heard && heard.chars.length ? heard : null, S.cal);
    if (r.error) {
      sp.res = null;
      sp.err = rec.text ? { t: 'Máy không nghe ra tiếng Trung.', d: ' Máy nghe thành "' + rec.text + '". Chị nói chậm, rõ từng chữ nhé.' }
        : { t: 'Máy không nghe thấy tiếng của chị.', d: ' Chị bấm micro, đợi tiếng "tít" rồi nói to, rõ. Kiểm tra trang đã được phép dùng micro.' };
      refreshSpeak(); return;
    }
    if (!r.track.segs.length && heard) { r.onlyChars = true; S.silentHits++; if (S.silentHits >= 2 && S.useSR) { S.useSR = false; toast('Máy không ghi được cao độ khi bật nhận dạng chữ, nên đã tắt nhận dạng chữ để chấm thanh điệu. Có thể bật lại trong mục Tôi.'); } save(); }
    r.quality = q;
    if (q.warn) r.comments.push({ kind: 'note', text: V.QUALITY[q.warn].t });
    r.speech = V.speechParts(r, it.parts, T().who);
    sp.res = r; sp.err = null; noteScore(it, r.pron);
    refreshSpeak();
    if (S.teacherVoice) setTimeout(function () { if (SP === sp && sp.res === r) teacherTalk(sp); }, 250);   // chờ loa chuyển về chế độ phát
  }
  function noteScore(it, v) {
    if (v > (S.best[it.id] == null ? -1 : S.best[it.id])) S.best[it.id] = v;
    if (!/^t-/.test(it.id)) { if (v < 70) S.weak[it.id] = (S.weak[it.id] || 0) + 1; else if (v >= 85 && S.weak[it.id]) { S.weak[it.id]--; if (S.weak[it.id] <= 0) delete S.weak[it.id]; } }
    save();
  }
  function speakAct(act, el) {
    if (!SP) return false;
    if (act === 'say') { say(SP.it.zh, false); return true; }
    if (act === 'slow') { say(SP.it.zh, true); return true; }
    if (act === 'mic') { micPress(); return true; }
    if (act === 'retry') { retry(); return true; }
    if (act === 'talk') { if (SP.talking) { stopAudio(); SP.talking = false; refreshSpeak(); } else teacherTalk(SP); return true; }
    if (act === 'cell') { var i = +el.dataset.i; SP.sel = SP.sel === i ? -1 : i; refreshSpeak(); return true; }
    if (act === 'saych') { var k = +el.dataset.i; sayChar(SP.it.chars[k], SP.it.sy[k], true); return true; }
    return false;
  }
  function teacherTalk(sp) {
    if (!sp || !sp.res || !sp.res.speech) return;
    sp.talking = true; refreshSpeak();
    speakSeq(sp.res.speech, function () { if (SP === sp && sp.talking) { sp.talking = false; refreshSpeak(); } });
  }
  /* Tập lại: cô đọc mẫu, đọc xong tự bật micro cho chị nói. */
  function retry() {
    if (!SP || SP.phase === 'rec' || SP.phase === 'busy') return;
    stopAudio();
    var sp = SP; sp.res = null; sp.err = null; sp.sel = -1; sp.talking = false; sp.phase = 'model';
    refreshSpeak(); window.scrollTo({ top: 0, behavior: 'smooth' });
    say(sp.it.zh, false).then(function () {
      if (SP !== sp || sp.phase !== 'model') return;
      sp.phase = 'idle'; setTimeout(function () { if (SP === sp && sp.phase === 'idle' && !sp.res) micPress(); }, 250);
    });
  }
  function stopSpeak() { if (recCtl) { recCtl.stop(); recCtl = null; } SP = null; onSpeakChange = null; stopAudio(); }

  /* ---------- Bài học ---------- */
  var LS = null;
  function pickOthers(it, n, pool) {
    var p = shuffle(pool.filter(function (o) { return o.id !== it.id && o.vi !== it.vi && o.zh !== it.zh; }));
    return p.slice(0, n);
  }
  function buildSteps(items, poolUnit) {
    var steps = [], quiz = [], kinds = ['meaning', 'listen', 'arrange', 'tone'];
    items.forEach(function (it) { steps.push({ t: 'intro', it: it }); steps.push({ t: 'speak', it: it }); });
    items.forEach(function (it, i) {
      var k = kinds[i % kinds.length];
      if (k === 'arrange' && it.chars.length < 2) k = 'meaning';
      if (k === 'tone' && !it.parts.some(function (p) { return V.toneOf(p.py) > 0; })) k = 'listen';
      var pool = poolUnit.length >= 4 ? poolUnit : SENT;
      var st = { t: k, it: it };
      if (k === 'meaning' || k === 'listen') st.opts = shuffle([it].concat(pickOthers(it, 3, pool.length >= 4 ? pool : SENT)));
      if (k === 'arrange') { st.tiles = shuffle(it.chars.map(function (c, j) { return { c: c, py: it.sy[j], k: j }; })); st.ans = []; }
      if (k === 'tone') { var cand = it.parts.map(function (p, j) { return j; }).filter(function (j) { return V.toneOf(it.parts[j].py) > 0; }); st.ci = cand[Math.floor(Math.random() * cand.length)]; }
      quiz.push(st);
    });
    var extra = shuffle(items).slice(0, Math.min(2, items.length)).map(function (it) { return { t: 'meaning', it: it, opts: shuffle([it].concat(pickOthers(it, 3, poolUnit.length >= 4 ? poolUnit : SENT))) }; });
    return steps.concat(shuffle(quiz.concat(extra)));
  }
  function startLesson(kind, key, items, title, poolUnit) {
    stopSpeak();
    LS = { kind: kind, key: key, title: title, steps: buildSteps(items, poolUnit || items), i: 0, checked: false, pick: null, right: 0, total: 0, speak: {}, items: items };
    enterStep();
  }
  function enterStep() {
    var st = LS.steps[LS.i]; LS.checked = false; LS.pick = null;
    stopSpeak();
    if (st.t === 'speak') { SP = newSpeak(st.it); onSpeakChange = function () { if (SP && SP.res) LS.speak[st.it.id] = Math.max(LS.speak[st.it.id] || 0, SP.res.pron); renderFoot(); }; }
    renderLesson(); prefetchItem(st.it);
    if (st.t === 'intro' || st.t === 'listen') setTimeout(function () { if (LS && LS.steps[LS.i] === st) say(st.it.zh, false); }, 250);
  }
  var KIND = { intro: 'Câu mới', speak: 'Nói theo mẫu', meaning: 'Câu này nghĩa là gì?', listen: 'Nghe và chọn câu đúng', arrange: 'Sắp xếp thành câu đúng', tone: 'Chữ được tô đậm đọc thanh mấy?' };
  function renderLesson() {
    var st = LS.steps[LS.i], it = st.it, h = '';
    h += '<div class="ltop pad"><button class="x" type="button" data-act="quit" aria-label="Thoát bài học">' + I.x + '</button><div class="lbar"><i style="width:' + (LS.i / LS.steps.length * 100) + '%"></i></div></div><div class="pad">';
    h += '<p class="kind">' + KIND[st.t] + '</p>';
    if (st.t === 'intro') {
      h += boxes(it, null) + '<p class="vi">' + esc(it.vi) + '</p><p class="tip">' + esc(it.tip) + '</p>'
        + '<div class="listen"><button class="btn" type="button" data-act="say">' + I.spk + ' Nghe</button><button class="btn" type="button" data-act="slow">' + I.spk + ' Nghe chậm</button></div>';
    } else if (st.t === 'speak') {
      h += '<div id="speakArea">' + speakHTML(SP) + '</div>';
    } else if (st.t === 'meaning') {
      h += '<div class="prompt"><div class="zh">' + esc(it.zh) + '</div><div class="pyl">' + esc(it.py) + '</div><button class="btn" type="button" data-act="say" style="margin-top:8px">' + I.spk + ' Nghe</button></div>';
      h += '<div class="opts">' + st.opts.map(function (o, j) { return '<button type="button" class="opt' + optCls(st, j) + '" data-act="pick" data-j="' + j + '" aria-pressed="' + (LS.pick === j) + '">' + esc(o.vi) + '</button>'; }).join('') + '</div>';
    } else if (st.t === 'listen') {
      h += '<button class="bigspk" type="button" data-act="say" aria-label="Nghe lại">' + I.spkBig + '</button>';
      h += '<div class="opts">' + st.opts.map(function (o, j) { return '<button type="button" class="opt' + optCls(st, j) + '" data-act="pick" data-j="' + j + '" aria-pressed="' + (LS.pick === j) + '"><span class="zh">' + esc(o.zh) + '</span>' + (LS.checked ? '<small>' + esc(o.py) + ' · ' + esc(o.vi) + '</small>' : '') + '</button>'; }).join('') + '</div>';
    } else if (st.t === 'arrange') {
      h += '<p class="vi" style="margin-bottom:14px">' + esc(it.vi) + '</p>';
      h += '<div class="answer">' + st.ans.map(function (k, j) { var tl = st.tiles[k]; return '<button type="button" class="tile" data-act="untile" data-j="' + j + '"><span class="zh">' + esc(tl.c) + '</span><small>' + esc(tl.py) + '</small></button>'; }).join('') + '</div>';
      h += '<div class="tiles">' + st.tiles.map(function (tl, k) { return '<button type="button" class="tile' + (st.ans.indexOf(k) >= 0 ? ' used' : '') + '" data-act="tile" data-k="' + k + '"><span class="zh">' + esc(tl.c) + '</span><small>' + esc(tl.py) + '</small></button>'; }).join('') + '</div>';
    } else if (st.t === 'tone') {
      h += '<div class="prompt"><div class="zh">' + it.chars.map(function (c, j) { return j === st.ci ? '<b style="color:var(--red);text-decoration:underline">' + esc(c) + '</b>' : '<span style="opacity:.5">' + esc(c) + '</span>'; }).join('') + '</div><div class="note">' + esc(it.vi) + '</div><button class="btn" type="button" data-act="saych" data-i="' + st.ci + '" style="margin-top:8px">' + I.spk + ' Nghe chữ này</button></div>';
      h += '<div class="opts tones">' + [1, 2, 3, 4].map(function (t, j) { return '<button type="button" class="opt' + optCls(st, j) + '" data-act="pick" data-j="' + j + '" aria-pressed="' + (LS.pick === j) + '"><b class="t' + t + '">' + V.TONE_NAME[t].replace('t', 'T') + '</b><small>' + ['cao, đều', 'đi lên', 'xuống thấp', 'rơi mạnh'][j] + '</small></button>'; }).join('') + '</div>';
    }
    h += '</div>';
    $('#app').className = 'lesson'; $('#app').innerHTML = h; $('#tabbar').hidden = true;
    renderFoot(); if (st.t === 'speak') drawGraph();
  }
  function correctIdx(st) { if (st.t === 'tone') return V.toneOf(st.it.parts[st.ci].py) - 1; if (st.opts) return st.opts.indexOf(st.it); return -1; }
  function optCls(st, j) { if (!LS.checked) return ''; var c = correctIdx(st); return j === c ? ' right' : j === LS.pick ? ' wrong' : ''; }
  function isRight(st) { if (st.t === 'arrange') return st.ans.map(function (k) { return st.tiles[k].c; }).join('') === st.it.chars.join(''); return LS.pick === correctIdx(st); }
  function renderFoot() {
    var st = LS.steps[LS.i], f = document.getElementById('foot');
    if (!f) { f = document.createElement('div'); f.id = 'foot'; document.body.appendChild(f); }
    f.hidden = false; var h = '', klass = 'foot';
    if (st.t === 'intro') h = '<button class="btn main wide" type="button" data-act="next">Tiếp tục</button>';
    else if (st.t === 'speak') h = SP && SP.res ? '<div class="row2"><button class="btn" type="button" data-act="retry">' + I.retry + ' Tập lại</button><button class="btn main" type="button" data-act="next">Tiếp tục</button></div>' : '<button class="btn wide" type="button" data-act="next">Bỏ qua, nói sau</button>';
    else if (!LS.checked) {
      var ready = st.t === 'arrange' ? st.ans.length === st.tiles.length : LS.pick != null;
      h = '<button class="btn main wide" type="button" data-act="check"' + (ready ? '' : ' disabled') + '>Kiểm tra</button>';
    } else {
      var ok = isRight(st); klass += ok ? ' good' : ' badf';
      h = '<div class="msg" style="color:' + (ok ? 'var(--ok)' : 'var(--bad)') + '">' + (ok ? 'Chính xác!' : 'Chưa đúng') + '<small>' + esc(st.it.zh) + ' · ' + esc(st.it.py) + ' · ' + esc(st.it.vi) + '</small></div><button class="btn ' + (ok ? 'ok' : 'main') + ' wide" type="button" data-act="next">Tiếp tục</button>';
    }
    f.className = klass; f.innerHTML = '<div class="pad">' + h + '</div>';
  }
  function lessonAct(act, el) {
    var st = LS.steps[LS.i];
    if (act === 'quit') { stopSpeak(); LS = null; location.hash = '#/'; return; }
    if (st.t === 'speak' && speakAct(act, el)) return;
    if (act === 'say') { say(st.it.zh, false); return; }
    if (act === 'slow') { say(st.it.zh, true); return; }
    if (act === 'saych') { var ci = +el.dataset.i; sayChar(st.it.chars[ci], st.it.sy[ci], true); return; }
    if (act === 'pick' && !LS.checked) { LS.pick = +el.dataset.j; renderLesson(); return; }
    if (act === 'tile' && !LS.checked) { var k = +el.dataset.k; if (st.ans.indexOf(k) < 0) st.ans.push(k); sayChar(st.tiles[k].c, st.tiles[k].py, false); renderLesson(); return; }
    if (act === 'untile' && !LS.checked) { st.ans.splice(+el.dataset.j, 1); renderLesson(); return; }
    if (act === 'check') {
      LS.checked = true; LS.total++;
      if (isRight(st)) LS.right++; else { S.weak[st.it.id] = (S.weak[st.it.id] || 0) + 1; save(); LS.steps.push(Object.assign({}, st, st.t === 'arrange' ? { tiles: shuffle(st.tiles), ans: [] } : { opts: st.opts ? shuffle(st.opts) : undefined })); }
      renderLesson(); return;
    }
    if (act === 'next') { LS.i++; if (LS.i >= LS.steps.length) finishLesson(); else enterStep(); }
  }
  function finishLesson() {
    stopSpeak();
    var sc = LS.items.map(function (it) { return LS.speak[it.id] || 0; });
    var spk = Math.round(sc.reduce(function (a, b) { return a + b; }, 0) / Math.max(1, sc.length));
    var acc = LS.total ? Math.round(100 * LS.right / LS.total) : 100;
    var st = acc >= 90 && spk >= 80 ? 3 : acc >= 70 && spk >= 60 ? 2 : 1;
    var xp = 10 + LS.right * 2 + Math.round(spk / 10);
    addXP(xp);
    if (LS.kind === 'unit') { S.parts[LS.key] = Math.max(S.parts[LS.key] || 0, st); save(); }
    var h = '<div class="pad fin"><div class="zh big">棒</div><h1>' + (st === 3 ? 'Xuất sắc!' : st === 2 ? 'Làm tốt lắm!' : 'Hoàn thành!') + '</h1><p class="note">' + esc(LS.title) + '</p>' + stars(st)
      + '<div class="tiles3"><div class="stat"><b>+' + xp + '</b><small>điểm kinh nghiệm</small></div><div class="stat"><b>' + acc + '%</b><small>bài tập đúng</small></div><div class="stat"><b style="color:' + col(spk) + '">' + spk + '</b><small>điểm phát âm</small></div></div>'
      + '<ul class="list" style="text-align:left">' + LS.items.map(function (it) { var v = LS.speak[it.id]; return '<li><button class="li" type="button" data-act="practice" data-id="' + it.id + '"><span class="zh">' + esc(it.zh) + '</span><span class="val" style="color:' + (v ? col(v) : 'var(--muted)') + '">' + (v || 'chưa nói') + '</span><small>' + esc(it.vi) + '</small></button></li>'; }).join('') + '</ul>'
      + '<p class="note">Chạm vào câu điểm thấp để luyện nói lại.</p><div style="display:grid;gap:10px;margin-top:16px"><a class="btn main wide" href="#/">Về trang chủ</a><button class="btn wide" type="button" data-act="again">Học lại bài này</button></div></div>';
    var f = document.getElementById('foot'); if (f) f.hidden = true;
    $('#app').className = ''; $('#app').innerHTML = h; $('#tabbar').hidden = true;
    LS.finished = true;
  }

  /* ---------- Các trang ---------- */
  function setTab(t) { $('#tabbar').hidden = false; document.querySelectorAll('#tabbar a').forEach(function (a) { if (a.dataset.tab === t) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }); var f = document.getElementById('foot'); if (f) f.hidden = true; $('#app').className = ''; }
  function nextPart() { for (var u = 0; u < UNITS.length; u++) for (var p = 0; p < UNITS[u].parts.length; p++) if (!S.parts[UNITS[u].id + '-' + p]) return { u: u, p: p }; return { u: 0, p: 0 }; }
  function goalRing(v, g) { var r = 26, c = 2 * Math.PI * r, f = Math.min(1, v / g); return '<svg class="gring" viewBox="0 0 64 64" style="transform:rotate(-90deg)"><circle cx="32" cy="32" r="' + r + '" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="8"/><circle cx="32" cy="32" r="' + r + '" fill="none" stroke="#ffd24a" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + (c * (1 - f)).toFixed(1) + '"/></svg>'; }
  function home() {
    setTab('home');
    var tx = S.days[today()] || 0, n = nextPart(), U = UNITS[n.u], np = U.parts[n.p];
    var h = '<div class="hero pad"><div class="hrow"><div class="brand"><div class="seal" aria-hidden="true">说</div><div><b>Nói Tiếng Trung</b><small>Học cùng ' + T().name + '</small></div></div><div class="streak" aria-label="Chuỗi ngày học">' + I.flame + streak() + ' ngày</div></div>'
      + '<div class="goal">' + goalRing(tx, S.goal) + '<div><p class="big">' + (tx >= S.goal ? 'Đã đạt mục tiêu hôm nay!' : 'Hôm nay: ' + tx + ' / ' + S.goal + ' điểm') + '</p><p style="opacity:.9">Mỗi bài học khoảng 5 phút.</p></div></div></div>';
    h += '<div class="pad"><button class="card next" type="button" data-act="part" data-u="' + n.u + '" data-p="' + n.p + '" style="width:100%;text-align:left;cursor:pointer"><div><small>Học tiếp</small><div><b>' + esc(U.name) + ' · Bài ' + (n.p + 1) + '</b></div><div class="zh">' + esc(np[0].zh) + '</div></div><span class="btn main">Bắt đầu</span></button>';
    if (!S.cal) h += '<a class="card calb" href="#/giong"><b>Đo giọng của chị (1 phút)</b><span>Để ' + T().who + ' chấm thanh điệu theo đúng giọng của chị. Chị chỉ cần đọc 4 chữ.</span></a>';
    h += '<h2>Lộ trình học</h2>';
    UNITS.forEach(function (u, ui) {
      var done = u.parts.filter(function (_, p) { return S.parts[u.id + '-' + p]; }).length;
      h += '<div class="card unit"><div class="uh"><div><b>' + (ui + 1) + '. ' + esc(u.name) + '</b><span class="zh">' + esc(u.zh) + '</span></div><small>' + u.items.length + ' câu</small></div>'
        + '<div class="prog"><i style="width:' + (done / u.parts.length * 100) + '%"></i></div><div class="parts">'
        + u.parts.map(function (p, pi) { var s = S.parts[u.id + '-' + pi] || 0; return '<button class="part' + (s ? ' done' : '') + '" type="button" data-act="part" data-u="' + ui + '" data-p="' + pi + '"><span>Bài ' + (pi + 1) + '</span>' + stars(s) + '</button>'; }).join('')
        + '</div></div>';
    });
    h += '</div>';
    $('#app').innerHTML = h;
  }
  var TONE_INFO = [[1, 'Cao và đều, kéo ngang.', [5, 5]], [2, 'Đi lên, như dấu sắc.', [3, 3.2, 3.6, 4.3, 5]], [3, 'Xuống thấp rồi lên, như dấu hỏi.', [2, 1.3, 1, 1.6, 3.6]], [4, 'Rơi mạnh từ cao xuống.', [5, 4, 2.6, 1]]];
  function toneSvg(t) { var pts = TONE_INFO[t - 1][2]; return '<svg viewBox="0 0 100 46" preserveAspectRatio="none"><path d="M0 4H100M0 42H100" stroke="var(--line)"/><polyline fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" points="' + pts.map(function (v, i) { return (6 + i * 88 / (pts.length - 1)).toFixed(1) + ',' + (42 - (v - 1) * 9.5).toFixed(1); }).join(' ') + '"/></svg>'; }
  function tones() {
    setTab('thanh');
    var h = '<div class="pad" style="padding-top:max(16px,env(safe-area-inset-top,0px))"><h2 style="margin-top:8px">4 thanh điệu</h2><div class="tonecards">'
      + TONE_INFO.map(function (t) { return '<div class="tc t' + t[0] + '"><b>' + V.TONE_NAME[t[0]].replace('t', 'T') + '</b>' + toneSvg(t[0]) + '<p>' + t[1] + '</p></div>'; }).join('') + '</div>'
      + '<p class="note">Hai thanh 3 đứng liền nhau thì chữ đầu đọc thành thanh 2. Ví dụ 你好 đọc là "ní hǎo".</p>';
    TSETS.forEach(function (ts) {
      h += '<h2>' + esc(ts.name) + '</h2>';
      if (ts.items[0].chars.length === 1) h += '<div class="drills">' + ts.items.map(function (it, i) { var b = S.best[it.id]; return '<button class="drill" type="button" data-act="practice" data-set="' + ts.id + '" data-i="' + i + '"><span class="zh">' + esc(it.zh) + '</span><small class="t' + V.toneOf(it.py) + '">' + esc(it.py) + '</small><em style="color:' + (b != null ? col(b) : 'var(--muted)') + '">' + (b != null ? b : '–') + '</em></button>'; }).join('') + '</div>';
      else h += '<ul class="list">' + ts.items.map(function (it, i) { var b = S.best[it.id]; return '<li><button class="li" type="button" data-act="practice" data-set="' + ts.id + '" data-i="' + i + '"><span><span class="zh">' + esc(it.zh) + '</span> <span class="t1">' + esc(it.py) + '</span></span><span class="val" style="color:' + (b != null ? col(b) : 'var(--muted)') + '">' + (b != null ? b : '–') + '</span><small>' + esc(it.vi) + ' · ' + esc(it.tip) + '</small></button></li>'; }).join('') + '</ul>';
    });
    $('#app').innerHTML = h + '</div>';
  }
  function weakItems() { return Object.keys(S.weak).filter(function (id) { return ALL[id]; }).sort(function (a, b) { return S.weak[b] - S.weak[a]; }).map(function (id) { return ALL[id]; }); }
  function review() {
    setTab('on');
    var w = weakItems();
    var h = '<div class="pad" style="padding-top:max(16px,env(safe-area-inset-top,0px))"><h2 style="margin-top:8px">Câu cần ôn</h2>';
    if (w.length) h += '<button class="btn main wide" type="button" data-act="review">Ôn ' + Math.min(6, w.length) + ' câu yếu nhất</button><ul class="list" style="margin-top:8px">' + w.map(function (it) { var b = S.best[it.id]; return '<li><button class="li" type="button" data-act="practice" data-id="' + it.id + '"><span class="zh">' + esc(it.zh) + '</span><span class="val" style="color:' + (b != null ? col(b) : 'var(--muted)') + '">' + (b != null ? b : '–') + '</span><small>' + esc(it.vi) + '</small></button></li>'; }).join('') + '</ul>';
    else h += '<p class="empty">Chưa có câu nào cần ôn. Câu nào chị nói dưới 70 điểm hoặc làm sai sẽ hiện ở đây.</p>';
    h += '<h2>Luyện nói tự do</h2>';
    UNITS.forEach(function (u) {
      h += '<p style="margin:16px 0 4px;font-weight:700">' + esc(u.name) + ' <span class="zh" style="color:var(--red)">' + esc(u.zh) + '</span></p><ul class="list">' + u.items.map(function (it) { var b = S.best[it.id]; return '<li><button class="li" type="button" data-act="practice" data-id="' + it.id + '"><span class="zh">' + esc(it.zh) + '</span><span class="val" style="color:' + (b != null ? col(b) : 'var(--muted)') + '">' + (b != null ? b : '–') + '</span><small>' + esc(it.vi) + '</small></button></li>'; }).join('') + '</ul>';
    });
    $('#app').innerHTML = h + '</div>';
  }
  function me() {
    setTab('toi');
    var said = Object.keys(S.best).filter(function (k) { return ALL[k] && !/^t-/.test(k); });
    var good = said.filter(function (k) { return S.best[k] >= 80; }).length;
    var avg = said.length ? Math.round(said.reduce(function (a, k) { return a + S.best[k]; }, 0) / said.length) : 0;
    var h = '<div class="pad" style="padding-top:max(16px,env(safe-area-inset-top,0px))"><h2 style="margin-top:8px">Kết quả của chị</h2><div class="tiles3" style="margin-top:0"><div class="stat"><b>' + streak() + '</b><small>ngày liên tiếp</small></div><div class="stat"><b>' + S.xp + '</b><small>điểm kinh nghiệm</small></div><div class="stat"><b>' + good + '/' + SENT.length + '</b><small>câu nói tốt</small></div></div>'
      + '<p class="note">Điểm phát âm trung bình (điểm cao nhất mỗi câu): <b style="color:' + (avg ? col(avg) : 'inherit') + '">' + (avg || '–') + '</b></p>'
      + '<h2>Cài đặt</h2>'
      + '<div class="setrow"><span>Mục tiêu mỗi ngày</span><select id="goalSel">' + [10, 20, 30, 50, 80].map(function (g) { return '<option value="' + g + '"' + (S.goal === g ? ' selected' : '') + '>' + g + ' điểm</option>'; }).join('') + '</select></div>'
      + '<h3 style="margin:14px 0 6px">Giáo viên</h3><div class="teachers">' + ['nana', 'tu'].map(function (id) { var t = window.SoundKeys.TEACHERS[id]; return '<button class="tch' + (S.teacher === id ? ' on' : '') + '" type="button" data-act="teach" data-id="' + id + '" aria-pressed="' + (S.teacher === id) + '"><span class="ava">' + t.ava + '</span><b>' + t.name + '</b><small>' + (id === 'tu' ? 'Giọng nam' : 'Giọng nữ') + '</small></button>'; }).join('') + '</div>'
      + '<div class="setrow"><span style="flex:1 1 200px">Đo giọng của chị<br><small class="note">' + (S.cal ? 'Đã đo. Đo lại nếu thấy chấm thanh điệu chưa đúng.' : 'Chưa đo. Đo để chấm thanh điệu chuẩn hơn.') + '</small></span><a class="btn" href="#/giong">' + (S.cal ? 'Đo lại' : 'Đo ngay') + '</a></div>'
      + '<div class="setrow"><span>Tốc độ giọng đọc mẫu</span><select id="rateSel">' + [[0.7, 'Chậm'], [0.9, 'Vừa']].map(function (r) { return '<option value="' + r[0] + '"' + ((S.rate < 0.8 ? 0.7 : 0.9) === r[0] ? ' selected' : '') + '>' + r[1] + '</option>'; }).join('') + '</select></div>'
      + '<div class="setrow"><span style="flex:1 1 200px">' + T().Who + ' đọc to lời nhận xét<br><small class="note">Sau khi chấm, ' + T().name + ' giảng bằng giọng nói tiếng Việt.</small></span><button class="sw" type="button" role="switch" data-act="tv" aria-checked="' + !!S.teacherVoice + '" aria-label="Đọc to lời nhận xét"></button></div>'
      + '<div class="setrow"><span style="flex:1 1 200px">Nhận dạng chữ khi chấm<br><small class="note">Kiểm tra chị nói đúng chữ. Nếu máy báo không đo được thanh điệu, hãy tắt mục này.</small></span><button class="sw" type="button" role="switch" data-act="sr" aria-checked="' + !!S.useSR + '" aria-label="Nhận dạng chữ"></button></div>'
      + '<div class="setrow"><span>Xóa toàn bộ tiến độ</span><button class="btn" type="button" data-act="reset">' + (resetArm ? 'Bấm lần nữa để xóa' : 'Xóa') + '</button></div>'
      + '<h2>Trò chuyện với giáo viên AI</h2><p>Muốn nói chuyện tự do, chị mở trang trò chuyện với cô Lý trong Claude (cần đăng nhập tài khoản Claude của anh):</p><a class="btn wide" href="' + CLAUDE_CHAT + '" target="_blank" rel="noopener">Mở trò chuyện trong Claude</a>'
      + '<h2>Cài lên màn hình chính</h2><p class="note">Android: mở bằng Chrome → bấm ⋮ → "Thêm vào màn hình chính". iPhone: Safari → nút Chia sẻ → "Thêm vào MH chính".</p>'
      + '<h2>Để máy nghe chị rõ nhất</h2><ul class="tips"><li>Ngồi chỗ yên tĩnh, tắt tivi, quạt to.</li><li>Cầm điện thoại cách miệng khoảng một gang tay (15–20 cm), không che micro ở cạnh dưới máy.</li><li>Không dùng micro của tai nghe Bluetooth, vì thu tiếng rất kém. Tai nghe có dây thì được.</li><li>Bấm micro, đợi tiếng "tít" rồi mới nói. Nói xong im lặng một chút, máy tự dừng.</li><li>Nói to vừa phải, rõ từng chữ, như đang nói chuyện bình thường.</li></ul>'
      + '<p class="note">Cách chấm: máy đo cao độ giọng của chị để so với đường thanh chuẩn, và nhận dạng chữ để kiểm tra phát âm. Mọi thứ chạy trên điện thoại, miễn phí, không cần tài khoản.</p></div>';
    $('#app').innerHTML = h;
    $('#goalSel').onchange = function (e) { S.goal = +e.target.value; save(); };
    $('#rateSel').onchange = function (e) { S.rate = +e.target.value; save(); say('你好', false); };
  }
  /* ---------- Đo giọng riêng của người học ---------- */
  var CAL = null;
  var CAL_IT = mk([window.SoundKeys.CAL_ZH, 'mā, má, mǎ, mà', 'Mẹ, gai, ngựa, mắng', ''], 'cal');
  function calPage() {
    stopSpeak(); setTab('toi');
    CAL = { it: CAL_IT, phase: 'idle', ready: false, live: '', res: null, err: null };
    calRender();
    setTimeout(function () { if (CAL && CAL.phase === 'idle') speakSeq([{ t: window.SoundKeys.lines(T()).calStart }, { t: CAL_IT.zh, zh: true }]); }, 300);
  }
  function calRender() {
    var c = CAL, t = T(); if (!c) return;
    var h = '<div class="pad" style="padding-top:max(16px,env(safe-area-inset-top,0px))"><a class="x" href="#/toi" aria-label="Quay lại">' + I.back + '</a><h2 style="margin-top:4px">Đo giọng của chị</h2>'
      + '<p>Mỗi người có giọng cao thấp khác nhau. Chị đọc 4 chữ dưới đây đúng 4 thanh, mỗi chữ cách nhau một chút, để ' + t.who + ' biết giọng chị lên cao nhất và xuống thấp nhất ở đâu. Sau đó máy chấm thanh điệu theo đúng giọng của chị.</p>'
      + boxes(CAL_IT, null)
      + '<div class="listen"><button class="btn" type="button" data-act="calsay">' + I.spk + ' Nghe mẫu</button></div>'
      + micHTML(c, c.res ? 'Bấm để đo lại' : 'Bấm rồi đọc 4 chữ');
    if (c.err) h += '<div class="err"><b>' + esc(c.err.t) + '</b>' + esc(c.err.d) + '</div>';
    if (c.res) {
      var r = c.res, rr = r.res;
      var marks = rr && rr.syl ? rr.syl.map(function (s) { var ok = s.tone && s.tone.detected === s.exp; return '<span class="' + (ok ? 'ok' : 'no') + '">' + esc(s.ch) + ' ' + (ok ? '✓' : '✗') + '</span>'; }).join(' ') : '';
      h += r.ok ? '<div class="card calok"><b>Đã đo xong giọng của chị.</b><p>Máy nhận đúng ' + r.nOk + '/4 thanh: ' + marks + '</p><p class="note">Từ giờ ' + t.who + ' chấm thanh điệu theo giọng của chị.</p><a class="btn main wide" href="#/">Về học tiếp</a></div>'
        : '<div class="err"><b>Chưa đo được.</b> ' + (r.reason === 'seg' ? 'Máy chưa tách được đủ 4 chữ. Chị đọc rõ từng chữ, mỗi chữ ngắt một chút.' : 'Máy mới nhận đúng ' + r.nOk + '/4 thanh: ' + marks + '. Chị nghe mẫu rồi đọc lại, lên xuống giọng rõ hơn.') + '</div>';
    }
    if (S.cal && !c.res) h += '<p class="note">Chị đã đo giọng trước đây. Đo lại sẽ thay kết quả cũ.</p>';
    $('#app').className = ''; $('#app').innerHTML = h + '</div>';
  }
  function calAct(act) {
    if (act === 'calsay') { say(CAL_IT.zh, false); return true; }
    if (act !== 'mic') return false;
    var c = CAL;
    if (c.phase === 'rec') { if (recCtl) recCtl.stop(); return true; }
    if (c.phase === 'busy') return true;
    startRec(c, calRender, function (rec) {
      if (CAL !== c) return;
      c.phase = 'busy'; calRender();
      setTimeout(function () {
        if (CAL !== c) return;
        c.phase = 'idle';
        var q = V.quality(rec.samples, rec.sr, 4), L = window.SoundKeys.lines(T());
        if (q.block && q.block !== 'short') { var Q = V.QUALITY[q.block]; c.err = { t: Q.t, d: ' ' + Q.say }; c.res = null; calRender(); speakSeq([{ t: Q.say }]); return; }
        var r = V.calibrate(rec.samples, rec.sr); c.res = r;
        if (r.ok) { S.cal = { ref: r.ref, unit: r.unit, at: Date.now() }; save(); speakSeq([{ t: L.calOk }]); }
        else speakSeq([{ t: L.calBad }, { t: CAL_IT.zh, zh: true }]);
        calRender();
      }, 30);
    }, function (e) { if (CAL !== c) return; c.phase = 'idle'; c.err = micErr(e); calRender(); });
    return true;
  }
  var resetArm = false;
  var PR = null;
  function practice(list, i, title, back) {
    stopSpeak();
    PR = { list: list, i: (i + list.length) % list.length, title: title, back: back };
    SP = newSpeak(PR.list[PR.i]);
    var h = '<div class="ltop pad"><a class="x" href="' + back + '" aria-label="Quay lại">' + I.back + '</a><div style="flex:1"><b>' + esc(title) + '</b><div class="note">Câu ' + (PR.i + 1) + ' / ' + list.length + '</div></div></div><div class="pad"><div id="speakArea">' + speakHTML(SP) + '</div><p class="tip">' + esc(SP.it.tip) + '</p></div>';
    $('#app').className = 'lesson'; $('#app').innerHTML = h; $('#tabbar').hidden = true;
    var f = document.getElementById('foot'); if (!f) { f = document.createElement('div'); f.id = 'foot'; document.body.appendChild(f); }
    f.className = 'foot'; f.hidden = false;
    var pf = function () { var ff = document.getElementById('foot'); if (!ff || !SP) return; ff.innerHTML = '<div class="pad"><div class="row2" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr)">' + (SP.res ? '<button class="btn" type="button" data-act="retry">' + I.retry + ' Tập lại</button>' : '<button class="btn" type="button" data-act="pprev">← Câu trước</button>') + '<button class="btn main" type="button" data-act="pnext">Câu sau →</button></div></div>'; };
    onSpeakChange = pf; pf(); prefetchItem(SP.it);
    setTimeout(function () { if (SP && SP.it === PR.list[PR.i]) say(SP.it.zh, false); }, 250);
  }

  /* ---------- Điều hướng ---------- */
  function route() {
    var hsh = location.hash || '#/';
    if (LS && !LS.finished && !/^#\/hoc/.test(hsh)) LS = null;
    if (!/^#\/(luyen|hoc|giong)/.test(hsh)) { stopSpeak(); PR = null; }
    if (hsh !== '#/giong' && CAL) { stopSpeak(); CAL = null; }
    if (hsh === '#/thanh') tones();
    else if (hsh === '#/on') review();
    else if (hsh === '#/toi') me();
    else if (hsh === '#/giong') calPage();
    else if (/^#\/hoc/.test(hsh)) { if (!LS) { location.replace('#/'); return; } }
    else if (/^#\/luyen/.test(hsh)) { if (!PR) { location.replace('#/'); return; } }
    else home();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);
  // Mỗi lần chạm màn hình: cho phép trình duyệt phát tiếng (bắt buộc trên iPhone)
  ['pointerdown', 'touchend', 'keydown'].forEach(function (ev) { document.addEventListener(ev, function () { Snd.unlock(); }, { capture: true, passive: true }); });
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]'); if (!el) return;
    var act = el.dataset.act;
    if (LS && !LS.finished && /^#\/hoc/.test(location.hash)) { lessonAct(act, el); return; }
    if (PR && /^#\/luyen/.test(location.hash)) {
      if (speakAct(act, el)) return;
      if (act === 'pprev' || act === 'pnext') { practice(PR.list, PR.i + (act === 'pnext' ? 1 : -1), PR.title, PR.back); return; }
    }
    if (act === 'part') { var u = UNITS[+el.dataset.u], p = +el.dataset.p; location.hash = '#/hoc'; startLesson('unit', u.id + '-' + p, u.parts[p], u.name + ' · Bài ' + (p + 1), u.items); return; }
    if (act === 'again' && LS) { var o = LS; location.hash = '#/hoc'; startLesson(o.kind, o.key, o.items, o.title, o.items); return; }
    if (act === 'review') { var w = weakItems().slice(0, 6); location.hash = '#/hoc'; startLesson('review', 'review', w, 'Ôn tập câu yếu', SENT); return; }
    if (act === 'practice') {
      var back = location.hash || '#/', list, i, title;
      if (el.dataset.set) { var ts = TSETS.find(function (t) { return t.id === el.dataset.set; }); list = ts.items; i = +el.dataset.i; title = ts.name; back = '#/thanh'; }
      else { var it = ALL[el.dataset.id]; var un = UNITS.find(function (x) { return x.items.indexOf(it) >= 0; }); list = un ? un.items : [it]; i = list.indexOf(it); title = un ? un.name : 'Luyện nói'; if (LS && LS.finished) back = '#/'; }
      location.hash = '#/luyen'; practice(list, i, title, back); return;
    }
    if (CAL && location.hash === '#/giong' && calAct(act)) return;
    if (act === 'teach') { S.teacher = el.dataset.id; save(); Snd.setTeacher(S.teacher); me(); speakSeq([{ t: window.SoundKeys.lines(T()).hello }]); return; }
    if (act === 'tv') { S.teacherVoice = !S.teacherVoice; save(); el.setAttribute('aria-checked', S.teacherVoice); return; }
    if (act === 'sr') { S.useSR = !S.useSR; S.silentHits = 0; save(); el.setAttribute('aria-checked', S.useSR); return; }
    if (act === 'reset') { if (!resetArm) { resetArm = true; me(); setTimeout(function () { resetArm = false; }, 5000); return; } resetArm = false; S.xp = 0; S.days = {}; S.best = {}; S.parts = {}; S.weak = {}; save(); toast('Đã xóa tiến độ.'); me(); return; }
  });
  window.__ls = function () { return LS; }; window.__V2 = function (py) { return V.toneOf(py); };
  route();
})();
