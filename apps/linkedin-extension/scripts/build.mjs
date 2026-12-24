import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'src');
const publicDir = path.join(rootDir, 'public');
const distDir = path.join(rootDir, 'dist');
const stagingDir = path.join(rootDir, 'dist.tmp');

const isWatch = process.argv.includes('--watch');

function copyStaticFiles(targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  for (const file of ['manifest.json', 'popup.html', 'popup.css', 'logo.png']) {
    const src = path.join(publicDir, file);
    const dest = path.join(targetDir, file);
    fs.copyFileSync(src, dest);
  }

  const iconsSrc = path.join(publicDir, 'icons');
  if (fs.existsSync(iconsSrc)) {
    const iconsDest = path.join(targetDir, 'icons');
    fs.mkdirSync(iconsDest, { recursive: true });
    for (const entry of fs.readdirSync(iconsSrc)) {
      if (entry.endsWith('.png')) {
        fs.copyFileSync(path.join(iconsSrc, entry), path.join(iconsDest, entry));
      }
    }
  }
}

function getBuildEntries(targetDir) {
  return [
    {
      entryPoints: [path.join(srcDir, 'background', 'index.ts')],
      format: 'esm',
      outfile: path.join(targetDir, 'background.js')
    },
    {
      entryPoints: [path.join(srcDir, 'content', 'index.ts')],
      format: 'iife',
      outfile: path.join(targetDir, 'content.js')
    },
    {
      entryPoints: [path.join(srcDir, 'popup', 'index.ts')],
      format: 'esm',
      outfile: path.join(targetDir, 'popup.js')
    }
  ];
}

async function build() {
  const commonOptions = {
    bundle: true,
    sourcemap: true,
    target: 'chrome120',
    logLevel: 'info'
  };

  if (isWatch) {
    fs.rmSync(distDir, { recursive: true, force: true });
    copyStaticFiles(distDir);
    const contexts = await Promise.all(
      getBuildEntries(distDir).map((entry) =>
        esbuild.context({ ...commonOptions, ...entry })
      )
    );
    await Promise.all(contexts.map((ctx) => ctx.watch()));
    console.log('Watching linkedin-extension for changes...');
    return;
  }

  // Build into a staging folder first so a failed build never leaves dist/ broken on a client PC.
  fs.rmSync(stagingDir, { recursive: true, force: true });
  try {
    copyStaticFiles(stagingDir);
    await Promise.all(
      getBuildEntries(stagingDir).map((entry) =>
        esbuild.build({ ...commonOptions, ...entry })
      )
    );

    fs.rmSync(distDir, { recursive: true, force: true });
    fs.renameSync(stagingDir, distDir);
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

await build();
