const fs = require('fs');
const content = fs.readFileSync('app.js', 'utf8');
const lines = content.split('\n');
const clean = lines.slice(0, 1399).join('\n') + '\n';
fs.writeFileSync('app.js', clean, 'utf8');
console.log('Truncated to ' + 1399 + ' lines. Original had ' + lines.length);
