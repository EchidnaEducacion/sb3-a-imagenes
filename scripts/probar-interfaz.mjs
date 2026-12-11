#!/usr/bin/env node
/**
 * Prueba la página compilada (dist/) en Chrome sin pantalla: sube un .sb3, descarga el .zip y
 * el PNG de la primera imagen, y comprueba que la página no pide nada fuera de su web.
 *
 * Uso: npm run build && node scripts/probar-interfaz.mjs archivo.sb3 carpeta-de-descargas
 * Deja en la carpeta una captura (pantalla.png) y lo descargado.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Browser, getInstalledBrowsers } from '@puppeteer/browsers';
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';

const [sb3, salida] = process.argv.slice(2);
if (!sb3 || !salida) throw new Error('Uso: node scripts/probar-interfaz.mjs archivo.sb3 carpeta');
fs.rmSync(salida, { recursive: true, force: true });
fs.mkdirSync(salida, { recursive: true });

const instalados = await getInstalledBrowsers({ cacheDir: path.join(os.homedir(), '.cache', 'puppeteer') });
const chrome = process.env.CHROME_PATH ?? instalados.find((b) => b.browser === Browser.CHROMEHEADLESSSHELL)?.executablePath;
if (!chrome) throw new Error('Falta chrome-headless-shell: npx @puppeteer/browsers install chrome-headless-shell@stable --path ~/.cache/puppeteer');
if (!process.env.CHROME_DEVEL_SANDBOX) {
  for (const s of ['/usr/lib/chromium/chrome-sandbox', '/opt/google/chrome/chrome-sandbox']) {
    if (fs.existsSync(s)) { process.env.CHROME_DEVEL_SANDBOX = s; break; }
  }
}

const esperarArchivo = async (prueba) => {
  for (let i = 0; i < 120; i++) {
    const f = fs.readdirSync(salida).find(prueba);
    if (f) return f;
    await new Promise((ok) => setTimeout(ok, 500));
  }
  throw new Error('No se ha descargado el archivo');
};

const servidor = await preview({ root: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), logLevel: 'error', preview: { port: 0 } });
const base = servidor.resolvedUrls.local[0];
const navegador = await puppeteer.launch({ executablePath: chrome, headless: 'shell' });
const fuera = [];
try {
  const pagina = await navegador.newPage();
  pagina.on('request', (r) => { if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) fuera.push(r.url()); });
  pagina.on('pageerror', (e) => console.error('Error en la página:', e.message));
  const cdp = await pagina.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: path.resolve(salida) });
  await pagina.setViewport({ width: 1200, height: 1000 });
  await pagina.goto(base, { waitUntil: 'networkidle0' });
  await pagina.waitForFunction(() => document.getElementById('estado').textContent.startsWith('Listo'), { timeout: 60000 });

  await (await pagina.$('#archivo')).uploadFile(sb3);
  await pagina.waitForSelector('#imagenes li', { timeout: 60000 });
  console.log(await pagina.$eval('#estado', (e) => e.textContent));
  await pagina.screenshot({ path: path.join(salida, 'pantalla.png'), fullPage: true });

  await pagina.click('#descargar-todo');
  console.log('Descargado:', await esperarArchivo((f) => f.endsWith('.zip')));
  await (await pagina.$('#imagenes li .botones button:last-child')).click();
  console.log('Descargado:', await esperarArchivo((f) => f.endsWith('.png') && f !== 'pantalla.png'));
} finally {
  await navegador.close();
  await servidor.close();
}
console.log(fuera.length ? `Peticiones fuera de la web: ${fuera.join(', ')}` : 'Ninguna petición fuera de la web');
process.exit(fuera.length ? 1 : 0);
