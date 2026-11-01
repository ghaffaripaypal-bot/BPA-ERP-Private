import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
export default defineConfig({root:fileURLToPath(new URL('../../',import.meta.url)),cacheDir:'node_modules/.vite-daily-report-shell',plugins:[react()],server:{watch:null},appType:'spa',logLevel:'error',optimizeDeps:{noDiscovery:true,include:['react','react-dom/client']}});