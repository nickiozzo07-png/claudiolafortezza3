#!/usr/bin/env node
// Static site builder — Studio Lafortezza.
// Reads index.template.html + content/*.json and writes index.html.
// No framework, no dependencies: plain string templating so the deployed
// site stays a single static HTML file. Runs as the Vercel build command,
// and locally with `node build.js` whenever content changes.

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const site = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/site.json'), 'utf8'));
const booking = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/booking-config.json'), 'utf8'));
const data = { ...site, booking, booking_json: JSON.stringify(booking) };

// Schema.org wants a dot decimal ("4.9"); the consultant only edits one
// field, in the Italian comma format ("4,9") used everywhere visible.
if (data.recensioni && typeof data.recensioni.rating === 'string') {
  data.recensioni.rating_dot = data.recensioni.rating.replace(',', '.');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function get(obj, pathStr) {
  if (pathStr === '.') return obj;
  return pathStr.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

// Renders {{path}} (escaped) and {{{path}}} (raw/trusted HTML) against a scope object.
function renderScalars(str, scope) {
  return str
    .replace(/\{\{\{([\w.]+)\}\}\}/g, (_, p) => {
      const v = get(scope, p);
      return v == null ? '' : String(v);
    })
    .replace(/\{\{#([\w.]+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, p, inner) => (get(scope, p) ? inner : ''))
    .replace(/\{\{([\w.]+)\}\}/g, (_, p) => {
      const v = get(scope, p);
      return v == null ? '' : escapeHtml(v);
    });
}

// Expands <!-- BEGIN:path --> ... <!-- END:path --> blocks by repeating the
// inner fragment once per item in the array at `path`, resolved against the
// current scope, then recurses so nested loops (e.g. columns -> groups -> rows) work.
function renderLoops(str, scope) {
  const loopRe = /<!-- BEGIN:([\w.]+) -->\n?([\s\S]*?)<!-- END:\1 -->\n?/;
  let m;
  while ((m = loopRe.exec(str))) {
    const [whole, listPath, fragment] = m;
    const list = get(scope, listPath) || [];
    const rendered = list
      .map((item) => renderScalars(renderLoops(fragment, item), item))
      .join('');
    str = str.slice(0, m.index) + rendered + str.slice(m.index + whole.length);
  }
  return str;
}

function render(template, scope) {
  return renderScalars(renderLoops(template, scope), scope);
}

// The "Problemi" modal popups are driven by a small JS lookup object so the
// page stays framework-free; generate it from content/site.json so editing
// a problema in the CMS keeps the grid label AND its modal copy in sync.
function buildProblemiMd() {
  const entries = (data.problemi?.items || []).map((it) => {
    const obj = { t: it.title, d: it.desc, s: it.sintomi || [] };
    return `  ${JSON.stringify(it.key)}:${JSON.stringify(obj)}`;
  });
  return `const md={\n${entries.join(',\n')}\n};\n`;
}

const template = fs.readFileSync(path.join(ROOT, 'index.template.html'), 'utf8');
const withBuiltins = template.replace('/*{{BUILD:problemi_md}}*/\n', buildProblemiMd());
const output = render(withBuiltins, data);

if (output.includes('{{')) {
  const sample = output.slice(output.indexOf('{{'), output.indexOf('{{') + 60);
  throw new Error('build.js: unresolved placeholder left in output: ' + sample);
}

fs.writeFileSync(path.join(ROOT, 'index.html'), output);
console.log(`build.js: wrote index.html (${output.length} bytes)`);
