import { build, defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const fromRoot = (rel: string) => decodeURIComponent(new URL(rel, import.meta.url).pathname);

/**
 * Bundle MV3 background service worker (ESM) and content scripts (IIFE) as
 * single self-contained files with zero external chunk imports.
 */
function bundleExtensionScriptsPlugin(): Plugin {
  return {
    name: 'bundle-extension-scripts',
    apply: 'build',
    async closeBundle() {
      await build({
        configFile: false,
        publicDir: false,
        build: {
          outDir: 'dist',
          emptyOutDir: false,
          rollupOptions: {
            input: fromRoot('./src/background/service-worker.ts'),
            output: {
              entryFileNames: 'service-worker.js',
              format: 'es',
              inlineDynamicImports: true,
            },
          },
        },
      });

      await build({
        configFile: false,
        publicDir: false,
        build: {
          outDir: 'dist',
          emptyOutDir: false,
          rollupOptions: {
            input: fromRoot('./src/content/stealth-hover.ts'),
            output: {
              entryFileNames: 'content-stealth-hover.js',
              format: 'iife',
              inlineDynamicImports: true,
            },
          },
        },
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), bundleExtensionScriptsPlugin()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        sidepanel: fromRoot('./sidepanel.html'),
      },
      output: {
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
  test: {
    environment: 'node',
    globals: true,
  },
});
