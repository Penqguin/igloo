import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

import icon from 'astro-icon';
import cloudflare from '@astrojs/cloudflare';

// https://astro.build/config
export default defineConfig({
  output: 'server',
  adapter: cloudflare({
    imageService: 'passthrough',
  }),
  vite: {
    plugins: [tailwindcss()],
    // External modules avoid the router's data: script fallback under CSP.
    build: { assetsInlineLimit: 0 },
  },
  integrations: [icon({ include: { mdi: ['home', 'github', 'linkedin'] } })]
});
