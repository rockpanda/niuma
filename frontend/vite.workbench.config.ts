import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// The existing desktop, offline shell and Docker image consume the same dist/.
// An IIFE can be loaded by the original deferred-script entry, without a second app route.
export default defineConfig({
  plugins: [vue()],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: '../dist',
    emptyOutDir: false,
    lib: { entry: 'src/workbench/board-entry.ts', name: 'NiumaBoardUI', formats: ['iife'], fileName: () => 'workbench-board.js' },
  },
})
