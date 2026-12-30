'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { moved } = require('../fine-drag.js');

test('Shift moves a slider ten times finer and stays inside its range', () => {
  assert.equal(moved(0, 100, 200, -12, 12, false), 12);
  assert.ok(Math.abs(moved(0, 100, 200, -12, 12, true) - 1.2) < 1e-9);
  assert.equal(moved(11.9, 500, 200, -12, 12, true), 12);
  assert.equal(moved(-11.9, -500, 200, -12, 12, true), -12);
});
