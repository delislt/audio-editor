// How liquid-glass.js was made from the unmodified npm package
// @glass-hq/liquid-glass 0.1.3 (MIT). The editor has no build step: this runs
// by hand, only when the library is updated.
//
//   npm pack @glass-hq/liquid-glass@0.1.3 && tar xzf glass-hq-liquid-glass-0.1.3.tgz
//   npm i esbuild && node build.mjs package/dist liquid-glass.js
//
// The package exports its lens, its springs and its switch only inside React
// components. This gives them names of their own and leaves React out; not one
// line of the library changes.
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const [dist, outfile] = process.argv.slice(2).map((name) => path.resolve(name));
const names = 'export { z as Lens, cr as SwitchMotion, A as Spring, m as band, d as mix, k as clamp, O as theEngine, S as pullOf };';
const react = 'const none = () => ({}); export const Children = {}, Fragment = {}, cloneElement = none, createContext = none, createElement = none, useContext = none, useEffect = none, useLayoutEffect = none, useRef = none, useState = none, useSyncExternalStore = none, jsx = none, jsxs = none, createPortal = none;';

await build({
  stdin: { contents: `export { glass, glassDrawn, refreshGlass, setGlassBackdrop } from ${JSON.stringify(`${dist}/index.js`)};\nexport { Lens, SwitchMotion, Spring, band, mix, clamp, theEngine, pullOf } from ${JSON.stringify(`${dist}/react.js`)};`, resolveDir: dist },
  outfile, bundle: true, format: 'esm', minify: true, target: 'es2022', legalComments: 'none',
  banner: { js: '/*! @glass-hq/liquid-glass 0.1.3, MIT, (c) 2026 Glass HQ, https://github.com/Glass-HQ/liquid-glass. Bundled by build.mjs. */' },
  plugins: [{ name: 'names', setup(b) {
    b.onResolve({ filter: /^react(-dom)?(\/|$)/ }, () => ({ path: 'react', namespace: 'none' }));
    b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: react }));
    b.onLoad({ filter: /react\.js$/ }, async ({ path: file }) => ({ contents: `${await readFile(file, 'utf8')}\n${names}` }));
  } }],
});
