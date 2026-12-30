import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const srcMigrations = path.join(rootDir, 'src', 'db', 'migrations');
const distMigrations = path.join(rootDir, 'dist', 'db', 'migrations');
const srcViews = path.join(rootDir, 'src', 'db', 'views.sql');
const distViews = path.join(rootDir, 'dist', 'db', 'views.sql');

fs.mkdirSync(path.dirname(distViews), { recursive: true });
fs.cpSync(srcMigrations, distMigrations, { recursive: true });
fs.copyFileSync(srcViews, distViews);
