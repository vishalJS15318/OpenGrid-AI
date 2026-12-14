import React, { useId, useMemo, useState } from 'react';
import { requestAiFormula, validateAiFormulaResponse } from '@opengrid-ai/core';

const h = React.createElement;

const MOCK_REPLY = {
  formula: '=[units]*2',
  explanation: 'Double the units. Replace this mock endpoint with the secured server proxy.',
};

/**
 * Prompt → validated formula. The provider key never reaches the browser: this
 * component only knows the application's own proxy endpoint and bearer token.
 * Responses are re-validated in the browser so a compromised proxy still
 * cannot inject an unknown column or unsupported syntax.
 */
export function AIFormulaAssistant({
  endpoint = '/api/opengrid/ai-formula',
  columns = [],
  token = '',
  onFormula,
  onFormulaSelected,
  mock = false,
  headers,
  title = 'AI formula assistant',
}) {
  const promptId = useId();
  const [prompt, setPrompt] = useState('');
  const [answer, setAnswer] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fields = useMemo(
    () => columns.map((column) => (typeof column === 'string' ? column : column.field)),
    [columns],
  );

  async function ask() {
    const question = prompt.trim();
    if (!question || busy) return;
    setBusy(true);
    setError('');
    setAnswer(null);
    try {
      if (mock) {
        setAnswer(validateAiFormulaResponse(MOCK_REPLY, fields));
      } else {
        const result = await requestAiFormula({
          endpoint,
          prompt: question,
          columns: fields.map((field) => ({ field })),
          token,
          headers,
        });
        setAnswer(result);
      }
    } catch (problem) {
      setError(problem.message ?? String(problem));
    } finally {
      setBusy(false);
    }
  }

  function useFormula() {
    if (!answer?.formula) return;
    onFormula?.(answer.formula);
    onFormulaSelected?.(answer.formula, answer);
  }

  return h(
    'aside',
    { className: 'og-ai', 'aria-labelledby': promptId + '-title' },
    h('h3', { id: promptId + '-title' }, title),
    h(
      'p',
      { className: 'og-muted' },
      mock
        ? 'Local mock provider — no API key is used.'
        : 'Requests go to the server proxy; the provider key stays on the server.',
    ),
    h('label', { htmlFor: promptId, className: 'og-label' }, 'Describe the formula'),
    h('textarea', {
      id: promptId,
      value: prompt,
      rows: 3,
      placeholder: 'e.g. line revenue after a 12% discount',
      onChange: (event) => setPrompt(event.target.value),
      onKeyDown: (event) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          ask();
        }
      },
    }),
    h(
      'div',
      { className: 'og-toolbar' },
      h(
        'button',
        { type: 'button', disabled: busy || !prompt.trim(), onClick: ask },
        busy ? 'Thinking…' : 'Ask AI',
      ),
      h('span', { className: 'og-muted' }, 'Ctrl + Enter to submit'),
    ),
    error
      ? h('p', { className: 'og-error', role: 'alert' }, error)
      : null,
    answer
      ? h(
          'div',
          { className: 'og-answer', 'aria-live': 'polite' },
          h('code', { className: 'og-formula' }, answer.formula),
          answer.explanation ? h('p', { className: 'og-muted' }, answer.explanation) : null,
          h(
            'button',
            { type: 'button', onClick: useFormula },
            'Use ' + answer.formula,
          ),
        )
      : null,
  );
}
