'use client';

import { useEffect, useState } from 'react';
import type { AssistantProviderIdentity } from '../lib/erp-assistant-protocol';
import ErpAssistantPanel from './ErpAssistantPanel';

export default function ErpAssistantEntry({ endpoint = '/api/erp-assistant' }: { endpoint?: string }) {
  const [verified, setVerified] = useState<{ endpoint: string; history: boolean; provider?: AssistantProviderIdentity } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      try {
        const response = await fetch(endpoint, { cache: 'no-store', credentials: 'same-origin', signal: controller.signal });
        const status = await response.json();
        if (response.ok && status.available === true && !controller.signal.aborted) {
          const provider = status.provider === 'openai' || status.provider === 'deepseek' ? status.provider : undefined;
          setVerified({ endpoint, history: status.history === true, provider });
        }
      } catch { /* the entry stays hidden until it is available */ }
    }
    void check();
    return () => controller.abort();
  }, [endpoint]);

  return verified?.endpoint === endpoint
    ? <ErpAssistantPanel endpoint={endpoint} historyEnabled={verified.history} provider={verified.provider} /> : null;
}
