import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { phosphorWeights } from './vite-phosphor-weights';

// Same-origin API access for VITE_KB_BACKEND=spring; unused in demo mode.
const backend = {
  target: process.env.VITE_PROXY_TARGET ?? 'http://127.0.0.1:8080',
  changeOrigin: false,
};
/** The app's API and the MCP server both live on the backend. */
const proxy = { '/api': backend, '/mcp': backend };

/** Libraries every page needs and that change far less often than the app's own code. */
const VENDOR = /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@tanstack|zod)[\\/]/;

export default defineConfig({
  plugins: [react(), phosphorWeights()],
  build: {
    rollupOptions: {
      output: {
        // One long-lived vendor file: a new release changes only the app's own files, so returning visitors download
        // just those, and the first-load entry file stays under the 500 kB warning.
        manualChunks: (id) => (VENDOR.test(id) ? 'vendor' : undefined),
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    allowedHosts: ['.trycloudflare.com'],
    proxy,
  },
  // `npm run serve` runs the optimised build here: the real speed of the app (the dev server is several times slower).
  preview: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    allowedHosts: ['.trycloudflare.com'],
    proxy,
  },
});
