import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import os from 'node:os';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  // Vites cache ligger utanför Dropbox, annars kan Dropbox låsa filerna så att Vite hänger sig
  cacheDir: path.join(os.tmpdir(), 'vite-varmanshult'),
  server: {
    host: true,   // visar även nätverksadress (testa i mobilen på samma wifi)
    port: 5173,
    open: true,   // öppnar webbläsaren automatiskt
    watch: { usePolling: true, interval: 300 },
  },
});
