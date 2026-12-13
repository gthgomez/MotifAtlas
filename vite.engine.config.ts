import { defineConfig } from 'vite';
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist-engine', target: 'es2020',
    lib: { entry: 'src/engine/index.ts', formats: ['es'], fileName: 'index' },
    sourcemap: true,
  },
});
