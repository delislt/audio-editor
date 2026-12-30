'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const motion = require('../motion.js');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

test('text morph keeps the letters both labels share, in order', () => {
  const pairs = motion.matchLetters('Show presets', 'Hide presets');
  assert.deepEqual(pairs.slice(-8).map(([i]) => 'Show presets'[i]).join(''), ' presets');
  assert.equal(motion.matchLetters('Export audio', 'Exporting...').slice(0, 6).map(([i]) => 'Export audio'[i]).join(''), 'Export');
  assert.deepEqual(motion.matchLetters('', 'abc'), []);
});

test('odometer rolls only the digits that changed, aligned on the decimal point', () => {
  const rolled = (from, to) => motion.odometerCells(from, to).filter((cell) => cell.changed).map((cell) => cell.char).join('');
  assert.equal(rolled('1.03x', '1.04x'), '4');
  assert.equal(rolled('9.5 dB', '10.5 dB'), '10');
  assert.equal(rolled('100%', '125%'), '25');
  assert.equal(motion.odometerCells('1.0', '2.0').map((cell) => cell.char).join(''), '2.0');
});

test('arc path starts and ends on the two elements and rises above both', () => {
  assert.deepEqual(motion.arcPoint(200, 30, 80, 0), { x: 0, y: 0 });
  assert.deepEqual(motion.arcPoint(200, 30, 80, 1), { x: 200, y: 30 });
  assert.ok(motion.arcPoint(200, 30, 80, 0.5).y < 0);
});

test('genie funnel is the full image at the top and the button at the bottom', () => {
  const source = { left: 0, right: 180 };
  const target = { left: 60, right: 74 };
  assert.deepEqual(motion.genieEdges(source, target, 0, 1), source);
  assert.deepEqual(motion.genieEdges(source, target, 1, 1), target);
  assert.deepEqual(motion.genieEdges(source, target, 1, 0), source);
});

test('the ten transitions are wired and respect Reduce Motion', () => {
  const html = read('painel/index.html');
  const script = read('script.js');
  const styles = read('styles.css');
  assert.ok(html.indexOf('motion.js') < html.indexOf('script.js?'), 'motion.js must load before script.js');
  assert.match(html, /id="edgeGlow"/);
  assert.match(html, /id="progressRing"/);
  assert.match(html, /id="presetSearchInput"/);
  ['flyArc', 'squashSwitch', 'morphText', 'stagger', 'genie', 'swapIcon', 'odometer'].forEach((name) => assert.match(script, new RegExp(`Motion\\.${name}\\(`)));
  assert.match(styles, /prefers-reduced-motion: reduce\) \{\s*\.edge-glow::before/);
  // SVG elements have no `hidden` property, so icons must not be toggled with it
  assert.doesNotMatch(script, /(playIcon|pauseIcon)'\)\.hidden/);
});
