import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.mjs',
  reporter: "line",
  workers: 3,
  use: {
    baseURL: 'http://127.0.0.1:4186',
    javaScriptEnabled: false,
    screenshot: 'only-on-failure',
    viewport: { width: 1280, height: 900 }
  },
  projects: ['chromium', 'firefox', 'webkit'].map(browserName => ({
    name: browserName, use: { browserName }
  })),
  webServer: [{
    command: 'node scripts/serve.mjs',
    env: { PORT: '4186' },
    port: 4186
  }, {
    command: 'node scripts/serve.mjs',
    env: { PORT: '4187', STATIC_ROOT: process.env.NETBA_COMPILER_ROOT || 'compiler/examples/site' },
    port: 4187
  }]
});
