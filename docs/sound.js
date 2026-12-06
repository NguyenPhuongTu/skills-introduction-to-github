/* Phát giọng đọc: ưu tiên file giọng AI đã tạo sẵn (Thầy Tú, Cô Nana), thiếu file thì dùng giọng có sẵn của máy.
   Phát bằng Web Audio để các đoạn nối liền mạch, và quản lý chế độ âm thanh khi bật/tắt micro (quan trọng trên iPhone). */
(function (root) {
  'use strict';
  var K = root.SoundKeys, FILES = {}, BASE = 'voices/';
  Object.keys(root.VOICE_FILES || {}).forEach(function (v) { var s = {}; root.VOICE_FILES[v].split(' ').forEach(function (h) { if (h) s[h] = 1; }); FILES[v] = s; });

  var teacher = 'nana';
  function setTeacher(id) { if (K.TEACHERS[id]) teacher = id; }
  function T() { return K.TEACHERS[teacher]; }

  /* ---------- Chế độ âm thanh (iOS 17+: navigator.audioSession) ---------- */
  function session(type) { try { if (navigator.audioSession && navigator.audioSession.type !== type) navigator.audioSession.type = type; } catch (e) { } }

  /* ---------- Web Audio ---------- */
  var AC = root.AudioContext || root.webkitAudioContext, ctx = null, gain = null;
  function ac() {
    if (!AC) return null;
    if (!ctx || ctx.state === 'closed') {
      try { ctx = new AC(); gain = ctx.createGain(); gain.gain.value = 1.0; gain.connect(ctx.destination); } catch (e) { ctx = null; }
    }
    return ctx;
  }
  // Gọi trong mỗi lần chạm màn hình để trình duyệt (nhất là iPhone) cho phép phát tiếng.
  function unlock() {
    var c = ac(); if (!c) return;
    session('playback');
    if (c.state !== 'running') { try { c.resume(); } catch (e) { } }
    if (!unlock.done) {
      unlock.done = true;
      try { var b = c.createBuffer(1, 1, 22050), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } catch (e) { }
    }
  }

  /* ---------- Tải file ---------- */
  var cache = {}, order = [];
  function fileFor(kind, text) { var h = K.hash(kind, text); return FILES[teacher] && FILES[teacher][h] ? BASE + teacher + '/' + h + '.mp3' : null; }
  function load(url) {
    if (cache[url]) return cache[url];
    var c = ac(); if (!c) return Promise.reject(new Error('noaudio'));
    var p = fetch(url).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.arrayBuffer(); })
      .then(function (buf) { return new Promise(function (res, rej) { c.decodeAudioData(buf, res, rej); }); });
    cache[url] = p; order.push(url);
    if (order.length > 160) delete cache[order.shift()];
    p.catch(function () { delete cache[url]; });
    return p;
  }

  /* ---------- Giọng có sẵn của máy (dự phòng) ---------- */
  var voices = [];
  function loadVoices() { try { voices = speechSynthesis.getVoices(); } catch (e) { } }
  if ('speechSynthesis' in root) { loadVoices(); try { speechSynthesis.onvoiceschanged = loadVoices; } catch (e) { } }
  function pickVoice(isZh) {
    var re = isZh ? /^zh[-_](CN|Hans)/i : /^vi([-_]|$)/i, list = voices.filter(function (v) { return re.test(v.lang); });
    if (!list.length && isZh) list = voices.filter(function (v) { return /^zh/i.test(v.lang) && !/HK|TW/i.test(v.lang); });
    // Ưu tiên giọng chất lượng cao (Enhanced / Premium / Neural / Natural)
    list.sort(function (a, b) { var q = function (v) { return /premium|enhanced|neural|natural|nâng cao|cao cấp/i.test(v.name) ? 0 : v.localService === false ? 1 : 2; }; return q(a) - q(b); });
    return list[0];
  }
  function hasDeviceVoice(isZh) { return !!pickVoice(isZh); }
  function utter(text, isZh, rate) {
    return new Promise(function (res) {
      if (!('speechSynthesis' in root)) { res(); return; }
      var u = new SpeechSynthesisUtterance(text);
      u.lang = isZh ? 'zh-CN' : 'vi-VN';
      var v = pickVoice(isZh); try { if (v) u.voice = v; } catch (e) { }
      u.rate = rate;
      var done = false, fin = function () { if (!done) { done = true; clearTimeout(t); res(); } };
      var t = setTimeout(fin, 3000 + text.length * (isZh ? 450 : 110));
      u.onend = u.onerror = fin;
      speechSynthesis.speak(u);
    });
  }

  /* ---------- Phát một dãy đoạn ----------
     part: { t: chữ, zh: true/false, py: pinyin (một âm tiết), slow: true/false } */
  var tok = 0, playing = [];
  function keyOf(p) {
    if (!p.zh) return ['vi', p.t];
    var py = K.normPy(p.py);
    if (py && /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/.test(py) && Array.from(p.t).length === 1) {
      if (fileFor('py', py)) return ['py', py];
    }
    return [p.slow ? 'zs' : 'zn', p.t];
  }
  function stop() {
    tok++;
    playing.forEach(function (s) { try { s.stop(0); } catch (e) { } }); playing = [];
    try { if ('speechSynthesis' in root) speechSynthesis.cancel(); } catch (e) { }
  }
  /* opts: { rate: tốc độ giọng máy cho tiếng Việt, zhRate: cho tiếng Trung, onMissingVi() } */
  function play(parts, opts) {
    opts = opts || {};
    stop();
    var my = tok, c = ac();
    session('playback');
    if (c && c.state !== 'running') { try { c.resume(); } catch (e) { } }
    // Tải song song mọi file trước, rồi phát nối tiếp
    var jobs = parts.map(function (p) {
      var k = keyOf(p), url = fileFor(k[0], k[1]);
      return url && c ? load(url).then(function (b) { return { p: p, buf: b }; }, function () { return { p: p }; }) : Promise.resolve({ p: p });
    });
    var i = 0;
    function next() {
      if (my !== tok) return Promise.resolve(false);
      if (i >= jobs.length) return Promise.resolve(true);
      var j = jobs[i++];
      return j.then(function (x) {
        if (my !== tok) return false;
        if (root.__said) root.__said.push((x.buf ? '[file] ' : '[máy] ') + (x.p.zh ? '[ZH] ' : '') + x.p.t);   // dùng khi kiểm thử
        var gapAfter = x.p.zh ? 0.28 : 0.16;
        if (x.buf) return playBuf(x.buf, my).then(function () { return wait(gapAfter * 1000, my); }).then(next);
        // Thiếu file: dùng giọng máy cho đoạn này
        if (!x.p.zh && !hasDeviceVoice(false)) { if (opts.onMissingVi) opts.onMissingVi(); return next(); }
        return utter(x.p.t, !!x.p.zh, x.p.zh ? (x.p.slow ? 0.6 : (opts.zhRate || 0.9)) : (opts.rate || 1)).then(next);
      });
    }
    return Promise.resolve().then(next);
  }
  function wait(ms, my) { return new Promise(function (r) { setTimeout(function () { r(my === tok); }, ms); }); }
  function playBuf(buf, my) {
    return new Promise(function (res) {
      var c = ac();
      if (!c || my !== tok) { res(); return; }
      var s = c.createBufferSource(); s.buffer = buf; s.connect(gain);
      var done = false, fin = function () { if (!done) { done = true; clearTimeout(t); playing = playing.filter(function (x) { return x !== s; }); res(); } };
      var t = setTimeout(fin, buf.duration * 1000 + 1500);
      s.onended = fin; playing.push(s);
      try { s.start(0); } catch (e) { fin(); }
    });
  }
  /* Tải trước (khi vào một câu mới) để bấm Nghe là phát ngay. */
  function prefetch(parts) {
    if (!ac()) return;
    parts.forEach(function (p) { var k = keyOf(p), u = fileFor(k[0], k[1]); if (u) load(u).catch(function () { }); });
  }
  /* Tiếng "tít" báo micro đã sẵn sàng. */
  function beep() {
    var c = ac(); if (!c) return;
    try {
      if (c.state !== 'running') c.resume();
      var o = c.createOscillator(), g = c.createGain(), t0 = c.currentTime + 0.01;
      o.frequency.value = 880; o.type = 'sine';
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.25, t0 + 0.01); g.gain.linearRampToValueAtTime(0, t0 + 0.09);
      o.connect(g); g.connect(c.destination); o.start(t0); o.stop(t0 + 0.1);
    } catch (e) { }
  }
  function hasFiles() { return !!(FILES[teacher] && Object.keys(FILES[teacher]).length); }

  root.Sound = { play: play, stop: stop, prefetch: prefetch, unlock: unlock, beep: beep, session: session, setTeacher: setTeacher, teacher: T,
    hasFiles: hasFiles, hasDeviceVoice: hasDeviceVoice, fileFor: fileFor, keyOf: keyOf, ctx: ac };
})(window);
