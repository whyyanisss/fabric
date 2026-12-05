'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/declare-gen');

test('largeurs', () => {
  assert.equal(D.range(''), '');
  assert.equal(D.range('1'), '');
  assert.equal(D.range('8'), '[7:0]');
  assert.equal(D.range('WIDTH'), '[WIDTH-1:0]');
  assert.equal(D.range('15:8'), '[15:8]');
  assert.equal(D.range('A+1'), '[(A+1)-1:0]');
});

test('déclarations alignées, plusieurs noms par ligne', () => {
  const rows = [
    { dir: 'input', kind: 'wire', width: '8', names: 'a b' },
    { dir: 'output', kind: 'reg', signed: true, width: '', names: 'q' },
    { dir: '', kind: '', width: '', names: 'tmp' },
    { dir: 'input', kind: 'wire', width: '4', names: '' }
  ];
  assert.equal(D.generate(rows), 'input wire        [7:0] a, b;\noutput reg signed       q;\nwire                    tmp;');
});

test('liste de ports : un par ligne, sans virgule finale', () => {
  assert.equal(D.generate([{ dir: 'input', kind: 'wire', width: '', names: 'clk, rst' }], 'ports'), 'input wire clk,\ninput wire rst');
});

test('contrôles et détection de l’en-tête de module', () => {
  assert.equal(D.check({ dir: 'input', kind: 'reg', names: 'a' }).length, 1);
  assert.equal(D.check({ names: '1a wire' }).length, 2);
  assert.ok(D.inPortList('module top #(parameter W = 8) (\n  '));
  assert.ok(!D.inPortList('module top(input a);\n  '));
  assert.ok(!D.inPortList('// module x (\n'));
});
