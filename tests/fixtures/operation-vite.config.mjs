import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';

export default defineConfig({
  root:fileURLToPath(new URL('../../',import.meta.url)),
  cacheDir:fileURLToPath(new URL(`../../output/browser-fixture-cache/${process.pid}/`,import.meta.url)),
  plugins:[react()],
  appType:'spa',
  logLevel:'error',
  // Scan only explicit common dependencies. Unrelated fixture entrypoints may
  // require their own virtual-module plugins and must not enter this preview.
  optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','xlsx-js-style','qrcode']},
});
