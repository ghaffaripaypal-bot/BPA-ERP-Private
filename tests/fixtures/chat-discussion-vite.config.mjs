import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
export default defineConfig({root:fileURLToPath(new URL('../../',import.meta.url)),cacheDir:'output/chat-discussion-preview-cache',plugins:[react()],logLevel:'info',optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']}});
