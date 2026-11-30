import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';

// Browsers to use, e.g. BROWSERS=chromium,firefox,webkit
const browsers = (process.env.BROWSERS || 'chromium').split(',');

const browser = {
  enabled: true,
  headless: true,
  screenshotFailures: false,
  provider: playwright(),
  instances: browsers.map((name) => ({ browser: name })),
};

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', environment: 'node', include: ['index.test.js'] } },
      {
        test: {
          name: 'browser',
          include: ['index.browser.test.js'],
          benchmark: { include: ['alignment-viewer.bench.js'] },
          browser,
        },
      },
    ],
  },
});
