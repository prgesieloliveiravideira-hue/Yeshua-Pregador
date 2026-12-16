import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

// Locally files live at the repo root; in the bundled Vercel function they are
// copied next to the bundle (the function's working directory).
const PROJECT_ROOT_CANDIDATES = [process.cwd(), path.resolve(moduleDir, '..'), moduleDir];

export function resolveProjectPath(...segments: string[]): string {
  for (const root of PROJECT_ROOT_CANDIDATES) {
    const candidate = path.resolve(root, ...segments);
    if (fs.existsSync(candidate)) return candidate;
  }
  return path.resolve(PROJECT_ROOT_CANDIDATES[0], ...segments);
}
