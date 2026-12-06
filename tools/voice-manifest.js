/* Ghi docs/voices/manifest.js: danh sách file giọng đã có của mỗi giáo viên. Chạy sau gen-voices.py. */
'use strict';
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'docs', 'voices'), out = {};
fs.readdirSync(dir).forEach(v => {
  const d = path.join(dir, v);
  if (!fs.statSync(d).isDirectory()) return;
  out[v] = fs.readdirSync(d).filter(f => /^[0-9a-f]{8}\.mp3$/.test(f)).map(f => f.slice(0, 8)).sort().join(' ');
});
fs.writeFileSync(path.join(dir, 'manifest.js'), '/* Tạo tự động bởi tools/voice-manifest.js */\nwindow.VOICE_FILES = ' + JSON.stringify(out) + ';\n');
console.log(Object.keys(out).map(k => k + ': ' + out[k].split(' ').length).join(', '));
