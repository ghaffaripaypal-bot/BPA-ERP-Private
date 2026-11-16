'use client';

import { useCallback, useState } from 'react';

export function useDiagnosticError() {
  const [state, setState] = useState({ message: '', reference: '' });
  const setError = useCallback((message: string, response?: Response) => {
    const reference = response?.headers.get('X-BPA-Diagnostic-Id') || '';
    setState({ message, reference: /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(reference) ? reference : '' });
  }, []);
  return [state.message, setError, state.reference] as const;
}

export function DiagnosticReference({ reference }: { reference: string }) {
  const [copied, setCopied] = useState(false);
  if (!reference) return null;
  async function copy() {
    try {
      await navigator.clipboard.writeText(reference);
      setCopied(true);
    } catch {
      const value = document.getElementById('error-trace-' + reference);
      const selection = window.getSelection();
      if (!value || !selection) return;
      const range = document.createRange();
      range.selectNodeContents(value);
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }
  return <span className="catalog-option-subline">شناسهٔ پیگیری <bdi dir="ltr" id={'error-trace-' + reference}>{reference}</bdi>{' '}
    <button type="button" className="secondary" onClick={() => void copy()}>{copied ? 'کپی شد' : 'کپی شناسه'}</button>
  </span>;
}
