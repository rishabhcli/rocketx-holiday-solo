import test from 'node:test';
import assert from 'node:assert/strict';
import { growthLimit, departureHold } from '../agent/expedition.mjs';
const seed = { active: 1, current: 0, maximum: 560, stock: { parts: 5000, avionics: 300 }, recipe: { parts: 17, avionics: 2.6 } };
test('one seed can start production, zero cannot', () => {
  assert.equal(growthLimit(seed), 1);
  assert.equal(growthLimit({ ...seed, active: 0 }), 0);
});
test('growth leaves the launch inventory untouched and stops at the planned size', () => {
  assert.equal(growthLimit({ ...seed, active: 90, keep: { parts: 4950 } }), 2);
  assert.equal(growthLimit({ ...seed, active: 100, current: 551 }), 9);
  assert.equal(growthLimit({ ...seed, stock: { parts: 20 } }), 0);
  assert.equal(growthLimit({ ...seed, active: 100, keep: { avionics: 301 } }), 0);
  assert.equal(growthLimit({ ...seed, stock: { parts: NaN, avionics: 3 } }), 0);
});
const flight = { tick: 42, first: 40, last: 60, attempts: 0, limit: 4, phase: 'new', workers: 150, minimum: 50, settled: false, busy: false };
test('a missing wing after flight never triggers a duplicate launch', () => {
  for (const phase of ['lost?', 'lost', 'down', 'fly']) assert.equal(departureHold({ ...flight, phase }), phase);
  assert.equal(departureHold({ ...flight, settled: true }), 'occupied');
});
test('an open departure window still needs an available factory and an attempt left', () => {
  assert.equal(departureHold(flight), null);
  for (const change of [{ tick: 39 }, { tick: 61 }, { attempts: 4 }, { workers: 10 }, { busy: true }, { last: undefined }]) assert.ok(departureHold({ ...flight, ...change }));
});
