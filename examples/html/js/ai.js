import {
  evaluateFormula,
  requestAiFormula,
  validateAiFormulaResponse,
} from '../../../packages/npm/core/src/index.js';
import { aiFormulaColumns, orders } from '../../data/orders.js';
import { announce, el } from './ui.js';

const sampleRow = orders[0];
const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const $ = (id) => document.getElementById(id);
const PROMPTS = [
  'Add 18 percent GST to the line value',
  'Apply the discount percentage',
  'Calculate total weight for the line',
  'Revenue per unit after discount',
];

$('allowed').textContent = aiFormulaColumns.join(' · ');
$('suggestions').replaceChildren(
  ...PROMPTS.map((prompt) =>
    el('button', {
      type: 'button',
      class: 'chip',
      text: prompt,
      onclick: () => {
        $('prompt').value = prompt;
        $('prompt').focus();
      },
    }),
  ),
);

/** Deterministic stand-in for a real model. */
function mockProvider(prompt) {
  const text = prompt.toLowerCase();
  if (text.includes('gst') || text.includes('tax')) {
    return { formula: '=[units]*[unitPrice]*1.18', explanation: 'Line value with 18% GST added.' };
  }
  if (text.includes('discount')) {
    return { formula: '=[units]*[unitPrice]*(1-[discountPct]/100)', explanation: 'Line value after the percentage discount.' };
  }
  if (text.includes('weight')) {
    return { formula: '=[weightKg]*[units]', explanation: 'Per-unit weight multiplied by quantity.' };
  }
  if (text.includes('per unit')) {
    return { formula: '=[unitPrice]*(1-[discountPct]/100)', explanation: 'Discounted unit price.' };
  }
  return { formula: '=[units]*[unitPrice]', explanation: 'Quantity multiplied by unit price.' };
}

function resultCard(label, value, extra) {
  return el(
    'div',
    { class: 'panel', style: { margin: 0 } },
    el('span', { class: 'stat-label', text: label }),
    el('p', { style: { fontSize: '18px', margin: '6px 0' }, text: value }),
    extra ? el('p', { class: 'muted', text: extra }) : null,
  );
}

async function run() {
  const prompt = $('prompt').value.trim();
  if (!prompt) return;
  $('status').textContent = 'Requesting formula…';
  announce('Requesting formula');
  try {
    const provider = $('provider').value;
    const raw =
      provider === 'server'
        ? await requestAiFormula({
            endpoint: $('endpoint').value,
            prompt,
            columns: aiFormulaColumns.map((field) => ({ field })),
            token: $('token').value.trim(),
          })
        : validateAiFormulaResponse(mockProvider(prompt), aiFormulaColumns);
    const preview = evaluateFormula(raw.formula, sampleRow);
    $('out').replaceChildren(
      resultCard('Validated formula', raw.formula, raw.explanation),
      resultCard(
        'Preview on sample line',
        number.format(preview),
        `${sampleRow.units} units × ${sampleRow.unitPrice} · ${sampleRow.discountPct}% discount`,
      ),
    );
    $('status').textContent =
      provider === 'server'
        ? 'Formula returned by the server endpoint and validated locally.'
        : 'Mock formula validated locally. Configure a server endpoint for a real model.';
  } catch (error) {
    $('out').replaceChildren(resultCard('Rejected', error.message, 'The response was not applied.'));
    $('status').textContent = 'Rejected: ' + error.message;
  }
  announce($('status').textContent);
}

$('provider').addEventListener('change', () => {
  $('endpoint').disabled = $('provider').value === 'mock';
});
$('ask').addEventListener('click', run);
$('prompt').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') run();
});
$('blocked').addEventListener('click', () => {
  try {
    validateAiFormulaResponse({ formula: '=[units]*[secretMargin]' }, aiFormulaColumns);
    $('status').textContent = 'Unexpected: unknown column accepted.';
  } catch (error) {
    $('status').textContent = 'Blocked as expected: ' + error.message;
  }
  announce($('status').textContent);
});

$('out').replaceChildren(resultCard('Validated formula', '—', 'Ask for a formula to see validation and a preview.'));
run();
