import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// The Vite root is apps/web; environment files live at the repository root.
const envDir = '../..';

export default defineConfig(({ command, mode }) => {
  const provider = loadEnv(mode, envDir).VITE_DATA_PROVIDER ?? 'mock';
  if (command === 'build' && provider !== 'http') {
    throw new Error('Production builds require VITE_DATA_PROVIDER=http');
  }
  return {
    envDir,
    plugins: [react()],
    define: { 'import.meta.env.VITE_DATA_PROVIDER': JSON.stringify(provider) },
    server: { port: 5173, strictPort: true },
  };
});
