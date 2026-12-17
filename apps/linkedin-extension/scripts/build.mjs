import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'src');
const publicDir = path.join(rootDir, 'public');
const distDir = path.join(rootDir, 'dist');

const isWatch = process.argv.includes('--watch');

function copyStaticFiles() {
  fs.mkdirSync(distDir, { recursive: true });
  for (const file of ['manifest.json', 'popup.html', 'popup.css']) {
    const src = path.join(publicDir, file);
    const dest = path.join(distDir, file);
    fs.copyFileSync(src, dest);
  }
}

async function build() {
  fs.rmSync(distDir, { recursive: true, force: true });
  copyStaticFiles();

  const commonOptions = {
    bundle: true,
    sourcemap: true,
    target: 'chrome120',
    logLevel: 'info'
  };

  if (isWatch) {
    const contexts = await Promise.all([
      esbuild.context({
        ...commonOptions,
        entryPoints: [path.join(srcDir, 'background', 'index.ts')],
        format: 'esm',
        outfile: path.join(distDir, 'background.js')
      }),
      esbuild.context({
        ...commonOptions,
        entryPoints: [path.join(srcDir, 'content', 'index.ts')],
        format: 'iife',
        outfile: path.join(distDir, 'content.js')
      }),
      esbuild.context({
        ...commonOptions,
        entryPoints: [path.join(srcDir, 'popup', 'index.ts')],
        format: 'esm',
        outfile: path.join(distDir, 'popup.js')
      })
    ]);

    await Promise.all(contexts.map((ctx) => ctx.watch()));
    console.log('Watching linkedin-extension for changes...');
    return;
  }

  await Promise.all([
    esbuild.build({
      ...commonOptions,
      entryPoints: [path.join(srcDir, 'background', 'index.ts')],
      format: 'esm',
      outfile: path.join(distDir, 'background.js')
    }),
    esbuild.build({
      ...commonOptions,
      entryPoints: [path.join(srcDir, 'content', 'index.ts')],
      format: 'iife',
      outfile: path.join(distDir, 'content.js')
    }),
    esbuild.build({
      ...commonOptions,
      entryPoints: [path.join(srcDir, 'popup', 'index.ts')],
      format: 'esm',
      outfile: path.join(distDir, 'popup.js')
    })
  ]);
}

await build();
