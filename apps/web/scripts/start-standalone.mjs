import { cpSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const standaloneRoot = path.join(webRoot, '.next', 'standalone');
const standaloneAppRoot = path.join(standaloneRoot, 'apps', 'web');
const serverFile = path.join(standaloneAppRoot, 'server.js');
const staticSource = path.join(webRoot, '.next', 'static');
const staticDestination = path.join(standaloneAppRoot, '.next', 'static');

if (!existsSync(serverFile) || !existsSync(staticSource)) {
  console.error('Standalone web build not found. Run pnpm --filter @xdealer/web build first.');
  process.exit(1);
}

// Next.js standalone output omits static assets. Copy them beside the server
// so server.js serves them, matching the production Docker image.
rmSync(staticDestination, { recursive: true, force: true });
cpSync(staticSource, staticDestination, { recursive: true });

const publicSource = path.join(webRoot, 'public');
const publicDestination = path.join(standaloneAppRoot, 'public');
if (existsSync(publicSource)) {
  rmSync(publicDestination, { recursive: true, force: true });
  cpSync(publicSource, publicDestination, { recursive: true });
}

// The standalone server reads these before it binds. Force the loopback host
// because Playwright waits on 127.0.0.1 and CI runners can preset HOSTNAME.
process.env.NODE_ENV = 'production';
process.env.HOSTNAME = '127.0.0.1';
process.env.PORT = '3000';

await import(pathToFileURL(serverFile).href);
