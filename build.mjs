import fs from 'node:fs';

const files = ['src/model.js', 'src/gcode.js', 'src/draw.js', 'src/charset.js', 'src/ink.js', 'src/readDrawing.js', 'src/ocr.js', 'src/app.js'];
let js = '';
for (const file of files) {
  let code = fs.readFileSync(file, 'utf8');
  code = code.replace(/import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"];?/g, '');
  code = code.replace(/^export /gm, '');
  js += '\n' + code.trim() + '\n';
}
const html = fs.readFileSync('src/template.html', 'utf8').replace('/*JS*/', js);
fs.writeFileSync('index.html', html);
console.log('index.html', html.length);
