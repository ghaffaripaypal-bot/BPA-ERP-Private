import {inputNumber} from './locale-format.mjs';
import {shiftMass} from './injection-material-delivery.mjs';

export function injectionRequestColor(requestedWeight, colorWeightGrams) {
  const requestedKg = inputNumber(requestedWeight);
  const grams = inputNumber(colorWeightGrams);
  if (!Number.isFinite(requestedKg) || requestedKg <= 0 || !Number.isFinite(grams) || grams < 0) return null;
  const colorWeightKg = shiftMass(grams, -3);
  const colorPercent = (colorWeightKg / requestedKg) * 100;
  if (!Number.isFinite(colorPercent)) return null;
  return {colorWeightKg, colorPercent};
}

export function migrateInjectionColorDraft(fields) {
  const {colorWeightKg, ...remaining} = fields;
  delete remaining.colorPercent;
  if (remaining.colorWeightGrams || !colorWeightKg || typeof colorWeightKg.value !== 'string') return remaining;
  const original = colorWeightKg.value;
  const kg = inputNumber(original);
  const grams = shiftMass(kg, 3);
  return {
    ...remaining,
    colorWeightGrams: {value: original.trim() && Number.isFinite(kg) ? String(grams) : original},
  };
}
