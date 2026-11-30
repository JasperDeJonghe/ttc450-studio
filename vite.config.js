import { defineConfig } from 'vite';

// Lokaal draait de site op "/". Op GitHub Pages staat hij in een submap
// (https://<gebruiker>.github.io/<repository>/); de workflow geeft die mee via BASE_PATH.
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  build: {
    chunkSizeWarningLimit: 1200,
  },
});
