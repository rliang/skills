// Bundles src/ into one HTML file, dist/<package name>.html (~80 KB: the app code and the graph data),
// titled with the package description. The libraries stay on public CDNs, pinned to package-lock versions:
//   - React, ReactDOM and @xyflow/react as ES modules from esm.sh (pinned to package-lock versions),
//   - xyflow's xy-theme.css from jsDelivr,
//   - ELK's client (elk-api.js) as a classic script from jsDelivr, and its layout worker loaded
//     inside a Blob worker with importScripts() from jsDelivr (see src/elkPool.ts).
// So the page needs network access to those CDNs when it is opened, and nothing else.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const v = (name) => lock.packages[`node_modules/${name}`].version;
const out = `dist/${pkg.name}.html`;
const esc = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

const react = v('react');
const deps = `deps=react@${react},react-dom@${v('react-dom')}`;
const imports = {
  react: `https://esm.sh/react@${react}`,
  'react/jsx-runtime': `https://esm.sh/react@${react}/jsx-runtime`,
  'react-dom/client': `https://esm.sh/react-dom@${v('react-dom')}/client?${deps}`,
  '@xyflow/react': `https://esm.sh/@xyflow/react@${v('@xyflow/react')}?${deps}`,
};
const elk = `https://cdn.jsdelivr.net/npm/elkjs@${v('elkjs')}/lib`;
const xyCss = `https://cdn.jsdelivr.net/npm/@xyflow/react@${v('@xyflow/react')}/dist/xy-theme.css`;

const cdn = {
  name: 'cdn',
  setup(b) {
    // the ELK client comes from the <script> tag below, which sets window.ELK
    b.onResolve({ filter: /^elkjs\/lib\/elk-api(\.js)?$/ }, () => ({ path: 'elk-api', namespace: 'cdn' }));
    b.onLoad({ filter: /^elk-api$/, namespace: 'cdn' }, () => ({
      contents: 'export default globalThis.ELK;',
      loader: 'js',
    }));
    // xyflow's stylesheet comes from a <link> tag
    b.onResolve({ filter: /^@xyflow\/react\/dist\/.*\.css$/ }, () => ({ path: 'xy-css', namespace: 'cdn' }));
    b.onLoad({ filter: /^xy-css$/, namespace: 'cdn' }, () => ({ contents: '', loader: 'css' }));
  },
};

const res = await build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'browser',
  jsx: 'automatic',
  outdir: 'out',
  write: false,
  logLevel: 'warning',
  external: Object.keys(imports),
  define: { __ELK_WORKER_URL__: JSON.stringify(`${elk}/elk-worker.min.js`) },
  plugins: [cdn],
});

const js = res.outputFiles.find((f) => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script');
const css = res.outputFiles.find((f) => f.path.endsWith('.css')).text.replace(/<\/style/gi, '<\\/style');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(pkg.description || pkg.name)}</title>
<link rel="stylesheet" href="${xyCss}">
<style>${css}</style>
<script type="importmap">${JSON.stringify({ imports })}</script>
<script src="${elk}/elk-api.js"></script>
</head>
<body>
<div id="root"></div>
<script type="module">${js}</script>
</body>
</html>
`;
mkdirSync('dist', { recursive: true });
writeFileSync(out, html);
console.log(`${out} ${(html.length / 1024).toFixed(0)} KiB`);
