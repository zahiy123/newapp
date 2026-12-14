// the local referee harness ONLY (not the app build): the referee screen without the login
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'url';
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: [{ find: /^.*\/context\/AuthContext$/, replacement: fileURLToPath(new URL('./harness/AuthMock.jsx', import.meta.url)) }] },
  server: { port: 5288, strictPort: true },
  preview: { port: 5288, strictPort: true },
  build: { outDir: 'dist-harness', rollupOptions: { input: ['harness/referee.html', 'harness/ballreplay.html'] } },
});
