'use client';

import { useEffect, useState } from 'react';
import type { AssistantProviderIdentity } from '../lib/erp-assistant-protocol';
import ErpAssistantPanel from './ErpAssistantPanel';

export default function ErpAssistantEntry({ endpoint = '/api/erp-assistant' }: { endpoint?: string }) {
  const [verified, setVerified] = useState<{ endpoint: string; history: boolean; provider?: AssistantProviderIdentity } | null>(null);

  useEffect(() => {
    let pending: AbortController | undefined;
    async function check() {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      try {
        const response = await fetch(endpoint, { cache: 'no-store', credentials: 'same-origin', signal: controller.signal });
        const status = await response.json();
        if (response.ok && status.available === true && !controller.signal.aborted) {
          const provider = status.provider === 'openai' || status.provider === 'deepseek' ? status.provider : undefined;
          setVerified({ endpoint, history: status.history === true, provider });
        } else if (!controller.signal.aborted) {
          setVerified(null);
        }
      } catch { if (!controller.signal.aborted) setVerified(null); }
    }
    void check();
    window.addEventListener('bpa:erp-assistant-settings-changed', check);
    return () => {
      pending?.abort();
      window.removeEventListener('bpa:erp-assistant-settings-changed', check);
    };
  }, [endpoint]);

  return verified?.endpoint === endpoint
    ? <ErpAssistantPanel endpoint={endpoint} historyEnabled={verified.history} provider={verified.provider} /> : null;
}
