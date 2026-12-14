import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertIntensityText } from '../src/domain/intensity.js';

test('conversión RPE ↔ RIR (RPE = 10 − RIR)', () => {
  assert.equal(convertIntensityText('7-8'), '2-3');
  assert.equal(convertIntensityText('2-3'), '7-8');
  assert.equal(convertIntensityText('8'), '2');
  assert.equal(convertIntensityText('6–7'), '3-4');          // guion largo
  assert.equal(convertIntensityText('7,5'), '2,5');          // conserva la coma decimal
  assert.equal(convertIntensityText('8.5-9.5'), '0.5-1.5');
});
test('lo que no es un número o rango no se convierte', () => {
  for (const t of ['fallo', '', null, undefined, '11', '7-12', '-1', 'RPE 8']) assert.equal(convertIntensityText(t), null, String(t));
});
