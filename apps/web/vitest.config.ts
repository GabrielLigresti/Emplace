import { defineConfig } from 'vitest/config';

// Solo funciones puras: sin DOM. @pgim/shared se resuelve por el workspace, igual que en la app.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
