import { defineConfig } from 'vite'

// Port is picked by the caller (`vite --port N`); 5173 is often busy.
export default defineConfig({
  server: { host: '127.0.0.1' },
  build: { target: 'es2020' },
  test: { include: ['test/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0])
