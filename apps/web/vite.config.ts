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
    rollupOptions: {
      // index.html (/): the single-player open-world game (was /play.html; vercel.json redirects it).
      // proto.html: the P0 hand-drawn prototype.
      input: { main: 'index.html', proto: 'proto.html' },
    },
  },
});
