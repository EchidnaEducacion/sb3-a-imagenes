#!/usr/bin/env node
/**
 * Compara la exportación en el navegador con una salida de referencia.
 *
 * Uso:
 *   node scripts/comparar-salidas.mjs <carpeta> [--salida carpeta] [--solo texto] [--navegador firefox]
 *
 * En <carpeta>, cada .sb3 está en una subcarpeta fuentes/ y las imágenes de referencia que le
 * corresponden, en la carpeta de encima (…/fuentes/programa.sb3 → …/programa.svg); no hay más
 * SVG que esos. Con --solo, compara solo los .sb3 cuya ruta contiene el texto y no busca las
 * imágenes que falten. Con --navegador firefox, exporta con Firefox (FIREFOX_PATH o el de snap)
 * en vez de con chrome-headless-shell.
 * Exporta cada .sb3 con prueba/exportar.html en Chrome sin pantalla y compara los nombres de
 * archivo y los SVG. Los números que difieren menos de --tolerancia (0.02) cuentan como iguales.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { Browser, getInstalledBrowsers } from '@puppeteer/browsers';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values: opciones, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    salida: { type: 'string' }, tolerancia: { type: 'string', default: '0.02' }, solo: { type: 'string' },
    navegador: { type: 'string', default: 'chrome' },
  },
});
const [referencia] = positionals;
if (!referencia) throw new Error('Falta la carpeta con la salida de referencia');
const TOLERANCIA = Number(opciones.tolerancia);

const sb3s = fs.globSync('**/fuentes/*.sb3', { cwd: referencia }).sort()
  .filter((f) => !opciones.solo || f.includes(opciones.solo));

async function rutaDeChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const instalados = await getInstalledBrowsers({ cacheDir: path.join(os.homedir(), '.cache', 'puppeteer') });
  const shell = instalados.filter((b) => b.browser === Browser.CHROMEHEADLESSSHELL)
    .sort((a, b) => b.buildId.localeCompare(a.buildId, undefined, { numeric: true }))[0];
  if (!shell) throw new Error('Falta chrome-headless-shell: npx @puppeteer/browsers install chrome-headless-shell@stable --path ~/.cache/puppeteer');
  return shell.executablePath;
}
if (!process.env.CHROME_DEVEL_SANDBOX) {
  for (const s of ['/usr/lib/chromium/chrome-sandbox', '/opt/google/chrome/chrome-sandbox']) {
    if (fs.existsSync(s)) { process.env.CHROME_DEVEL_SANDBOX = s; break; }
  }
}

/** Compara dos SVG: iguales salvo números que difieren menos de la tolerancia. */
function comparar(a, b) {
  if (a === b) return { iguales: true, exactos: true };
  // Los iconos incrustados se comparan tal cual: su base64 no son números.
  const DATOS = /data:[^"]+/g;
  const da = a.match(DATOS) ?? [];
  const db = b.match(DATOS) ?? [];
  if (da.length !== db.length || da.some((d, i) => d !== db[i])) return { iguales: false, donde: 'iconos incrustados distintos' };
  a = a.replace(DATOS, 'data:');
  b = b.replace(DATOS, 'data:');
  const NUM = /-?\d+(?:\.\d+)?(?:e-?\d+)?/g;
  const ta = a.split(NUM);
  const tb = b.split(NUM);
  if (ta.length !== tb.length || ta.some((t, i) => t !== tb[i])) {
    let i = 0;
    while (a[i] === b[i]) i++;
    return { iguales: false, donde: `«${a.slice(Math.max(0, i - 60), i + 60)}» ≠ «${b.slice(Math.max(0, i - 60), i + 60)}»` };
  }
  const na = a.match(NUM).map(Number);
  const nb = b.match(NUM).map(Number);
  let maximo = 0;
  na.forEach((n, i) => { maximo = Math.max(maximo, Math.abs(n - nb[i])); });
  return { iguales: maximo <= TOLERANCIA, exactos: false, maximo };
}

const servidor = await createServer({ root: RAIZ, logLevel: 'error', server: { port: 0, fs: { allow: [RAIZ, path.resolve(referencia)] } } });
await servidor.listen();
const base = servidor.resolvedUrls.local[0];
const navegador = opciones.navegador === 'firefox'
  ? await puppeteer.launch({
    browser: 'firefox',
    headless: true,
    executablePath: process.env.FIREFOX_PATH ?? ['/snap/firefox/current/usr/lib/firefox/firefox', '/usr/lib/firefox/firefox']
      .find((f) => fs.existsSync(f)) ?? 'firefox',
  })
  : await puppeteer.launch({ executablePath: await rutaDeChrome(), headless: 'shell' });
console.log(`Navegador: ${await navegador.version()}`);
let fallos = 0;
const generadas = new Set();
try {
  const pagina = await navegador.newPage();
  pagina.on('pageerror', (e) => console.error('Error en la página:', e.message));
  pagina.on('request', (r) => {
    if (!r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) console.error('Petición externa:', r.url());
  });
  await pagina.setViewport({ width: 1400, height: 900 });
  await pagina.goto(`${base}prueba/exportar.html`, { waitUntil: 'networkidle0', timeout: 120000 });
  await pagina.waitForFunction(() => window.listo, { timeout: 120000 });

  for (const sb3 of sb3s) {
    const absoluto = path.resolve(referencia, sb3);
    const imagenes = await pagina.evaluate((u) => window.exportarUrl(u), `/@fs${absoluto}`);
    const carpeta = path.dirname(path.dirname(absoluto));
    if (opciones.salida) {
      const destino = path.join(opciones.salida, path.relative(referencia, carpeta));
      fs.mkdirSync(destino, { recursive: true });
      for (const { nombre, svg } of imagenes) fs.writeFileSync(path.join(destino, `${nombre}.svg`), svg);
    }
    for (const { nombre, svg } of imagenes) {
      const archivo = path.join(carpeta, `${nombre}.svg`);
      const relativo = path.relative(referencia, archivo);
      if (!fs.existsSync(archivo)) {
        console.log(`✗ ${relativo}: no está en la referencia`);
        fallos++;
        continue;
      }
      const r = comparar(svg, fs.readFileSync(archivo, 'utf8'));
      if (!r.iguales) fallos++;
      console.log(`${r.iguales ? '✓' : '✗'} ${relativo}${r.exactos ? ' (idéntico)' : r.maximo !== undefined ? ` (diferencia máxima ${+r.maximo.toFixed(4)})` : `: ${r.donde}`}`);
    }
    for (const { nombre } of imagenes) generadas.add(path.join(carpeta, `${nombre}.svg`));
  }
  // Las que están en la referencia y aquí no.
  for (const carpeta of opciones.solo ? [] : new Set(sb3s.map((f) => path.dirname(path.dirname(path.resolve(referencia, f)))))) {
    for (const f of fs.readdirSync(carpeta).filter((f) => f.endsWith('.svg'))) {
      if (!generadas.has(path.join(carpeta, f))) {
        console.log(`✗ ${path.relative(referencia, path.join(carpeta, f))}: falta aquí`);
        fallos++;
      }
    }
  }
} finally {
  await navegador.close();
  await servidor.close();
}
console.log(fallos ? `\n${fallos} diferencias` : '\nTodo coincide con la referencia');
process.exit(fallos ? 1 : 0);
