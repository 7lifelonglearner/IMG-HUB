import { defineConfig, devices } from '@playwright/test';

// Parcours complets contre un Supabase local (npx supabase start) et une appli construite comme en production.
const port = 4180;
export default defineConfig({
  testDir: 'tests/parcours',
  outputDir: '/tmp/img-hub-parcours',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: { baseURL: `http://localhost:${port}`, locale: 'fr-FR', trace: 'retain-on-failure', actionTimeout: 10_000 },
  projects: [
    {
      name: 'android',
      use: {
        ...devices['Pixel 7'], channel: process.env.PW_CHANNEL,
        launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
      },
    },
    { name: 'iphone', use: { ...devices['iPhone 14'] }, grepInvert: /@chrome/ },
  ],
  webServer: {
    command: `npx vite build --outDir dist-parcours --emptyOutDir && npx vite preview --outDir dist-parcours --port ${port} --strictPort`,
    port,
    reuseExistingServer: false,
    env: {
      VITE_DRIVE_URL: 'https://script.google.com/macros/s/faux/exec',
      VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
      VITE_SUPABASE_KEY: process.env.SUPABASE_PUBLISHABLE ?? 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH',
    },
  },
});
