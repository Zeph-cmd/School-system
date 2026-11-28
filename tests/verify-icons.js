// Verify icons.js: syntax + every data-icon reference in panels has a matching icon
global.window = {};
global.document = {
  readyState: 'complete',
  querySelectorAll: () => [],
  addEventListener: () => {},
  createElementNS: () => ({ setAttribute() {}, classList: { add() {} }, innerHTML: '' }),
};
require('../frontend/shared/icons.js');

const fs = require('fs');
const files = [
  '../frontend/admin/index.html',
  '../frontend/teacher/index.html',
  '../frontend/parent/index.html',
];
let missing = [], total = 0;
files.forEach(f => {
  const html = fs.readFileSync(__dirname + '/' + f, 'utf8');
  const names = [...html.matchAll(/data-icon="([^"]+)"/g)].map(m => m[1]);
  names.forEach(n => { total++; if (!window.Icons.has(n)) missing.push(f + ': ' + n); });
});
console.log('checked ' + total + ' data-icon references');
console.log(missing.length ? 'MISSING: ' + missing.join(', ') : 'all icons covered');
