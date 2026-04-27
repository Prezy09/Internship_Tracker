const fs = require('fs');
const lines = fs.readFileSync('app.js', 'utf8').split('\n');
// Keep only lines 0-1398 (1-indexed: 1-1399)
const clean = lines.slice(0, 1399);
fs.writeFileSync('app.js', clean.join('\n'), 'utf8');
console.log('Done. Lines: ' + lines.length + ' -> ' + clean.length);
