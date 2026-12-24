import fs from 'node:fs';
import zlib from 'node:zlib';

// One script scope in index.html: function names must be unique across these files.
const files = ['src/threads.js', 'src/metals.js', 'src/model.js', 'src/route.js', 'src/izh.js', 'src/why.js', 'src/shop.js', 'src/gost.js', 'src/gcode.js', 'src/sim.js', 'src/runAnim.js', 'src/draw.js', 'src/drawGost.js', 'src/charset.js', 'src/ink.js', 'src/readDrawing.js', 'src/ocr.js', 'src/app.js'];
let js = '';
for (const file of files) {
  let code = fs.readFileSync(file, 'utf8');
  code = code.replace(/import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"];?/g, '');
  code = code.replace(/^export /gm, '');
  js += '\n' + code.trim() + '\n';
}

const wasmGz = zlib.gzipSync(fs.readFileSync('vendor/ort-wasm-simd-threaded.wasm'));
const mjs = fs.readFileSync('vendor/ort-wasm-simd-threaded.mjs');
const model = fs.readFileSync('models/rec.onnx');
const latheDir = 'assets/lathe';
const lathe = {};
for (const name of fs.readdirSync(latheDir)) {
  if (!name.endsWith('.svg')) continue;
  lathe[name.replace(/\.svg$/, '')] = 'data:image/svg+xml;base64,' + fs.readFileSync(latheDir + '/' + name).toString('base64');
}
const prelude =
  'var TOKAR_WASM_GZ=' + JSON.stringify(wasmGz.toString('base64')) + ';\n' +
  'var TOKAR_ORT_MJS=' + JSON.stringify(mjs.toString('base64')) + ';\n' +
  'var TOKAR_MODEL=' + JSON.stringify(model.toString('base64')) + ';\n' +
  'var TOKAR_LATHE=' + JSON.stringify(lathe) + ';\n';
js = prelude + js;

const ort = fs.readFileSync('vendor/ort.wasm.min.js', 'utf8');
let html = fs.readFileSync('src/template.html', 'utf8');
if (!html.includes('/*ORT*/') || !html.includes('/*JS*/')) throw new Error('в шаблоне нет мест для сборки');
html = html.replace('/*ORT*/', () => ort).replace('/*JS*/', () => js);
fs.writeFileSync('index.html', html);
console.log('index.html', html.length);
