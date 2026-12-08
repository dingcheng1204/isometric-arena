import { execSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';

/**
 * Commit this build came from. Hosts set it during the build (Vercel: VERCEL_GIT_COMMIT_SHA, GitHub
 * Actions: GITHUB_SHA); locally we ask git, and fall back to "dev".
 */
function buildSha(): string {
  const fromEnv = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA;
  if (fromEnv) return fromEnv;
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
}

const SHA = buildSha();
const BUILT_AT = new Date().toISOString();

/** Emits /version.json so a deploy can be checked against the commit it should be running. */
function versionFile(): Plugin {
  return {
    name: 'arena-version-file',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ sha: SHA, builtAt: BUILT_AT }, null, 2) + '\n',
      });
    },
  };
}

export default defineConfig({
  server: { port: 5173 },
  define: {
    __BUILD_SHA__: JSON.stringify(SHA),
  },
  plugins: [versionFile()],
  build: {
    target: 'es2022',
    // Phaser alone is ~1.2 MB minified; split it so game code changes don't bust its cache.
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      // proto.html: the P0 hand-drawn prototype (open-world redesign), a separate page.
      input: { main: 'index.html', proto: 'proto.html', play: 'play.html' },
      output: {
        manualChunks: (id) => (id.includes('node_modules/phaser') ? 'phaser' : undefined),
      },
    },
  },
});
