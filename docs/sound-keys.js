/* Dùng chung cho ứng dụng và công cụ tạo file giọng: tên file của mỗi đoạn đọc, danh sách giáo viên, các câu nói thêm. */
(function (root) {
  'use strict';
  var TEACHERS = {
    nana: { id: 'nana', name: 'Cô Nana', who: 'cô', Who: 'Cô', ava: '娜', vi: 'vi-VN-HoaiMyNeural', zh: 'zh-CN-XiaoxiaoNeural' },
    tu: { id: 'tu', name: 'Thầy Tú', who: 'thầy', Who: 'Thầy', ava: '秀', vi: 'vi-VN-NamMinhNeural', zh: 'zh-CN-YunxiNeural' }
  };
  // FNV-1a 32 bit: tên file cố định cho mỗi (loại, nội dung).
  function hash(kind, text) {
    var s = kind + '|' + text, h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function normPy(py) { return String(py || '').normalize('NFC').toLowerCase().replace(/[^a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]/g, ''); }
  var CAL_ZH = '妈，麻，马，骂。';
  function lines(t) {
    return {
      hello: 'Chào chị, ' + t.who + ' ' + t.name.split(' ')[1] + ' đây. Mình cùng luyện nói tiếng Trung nhé.',
      calStart: 'Bây giờ ' + t.who + ' đo giọng của chị. Chị nghe ' + t.who + ' đọc mẫu bốn chữ, rồi bấm micro và đọc theo nhé.',
      calOk: 'Đã đo xong giọng của chị. Từ giờ ' + t.who + ' sẽ chấm theo đúng giọng của chị.',
      calBad: 'Chưa đo được. Chị nghe mẫu rồi đọc lại thật rõ bốn chữ, mỗi chữ cách nhau một chút nhé.'
    };
  }
  function extraVi(vid) { var L = lines(TEACHERS[vid]); return Object.keys(L).map(function (k) { return L[k]; }); }
  root.SoundKeys = { TEACHERS: TEACHERS, hash: hash, normPy: normPy, lines: lines, extraVi: extraVi, CAL_ZH: CAL_ZH, extraZh: [CAL_ZH] };
})(typeof window !== 'undefined' ? window : globalThis);
