#!/usr/bin/env node
/**
 * Prepara las piezas de EchidnaML que dibujan los bloques, sin el resto del editor.
 *
 * EchidnaML publica su editor de bloques compilado, con el mapa de fuentes, en el repositorio
 * público EchidnaEducacion/echidnaml (lml-services/scratch/lib.min.js.map). Ese mapa guarda el
 * código original de cada módulo. De él se sacan, en vendor/ (fuera de git):
 *
 *  - scratch-vm de Echidna (src/), con las extensiones de EchidnaBlocks y LearningML;
 *  - de scratch-gui, la definición de los menús de bloques (src/lib/blocks.js), la de los
 *    bloques dinámicos (src/lib/define-dynamic-block.js) y los colores del tema por defecto;
 *  - las traducciones al español de scratch-l10n (interfaz y extensiones).
 *
 * scratch-blocks no sale de aquí: es el paquete de npm de la misma versión, idéntico al que
 * lleva EchidnaML 1.6.2.
 *
 * Después junta todo con esbuild en vendor/bloques-echidnaml.js, un módulo ES que usa la
 * página. Las partes del editor que no hacen falta para dibujar (sonidos de la extensión
 * Música, conexión con la placa, trabajadores) se sustituyen por módulos vacíos.
 *
 * Uso: node scripts/preparar-echidnaml.mjs [--mapa ruta/lib.min.js.map]
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import * as esbuild from 'esbuild';

export const VERSION = '1.6.2';
const URL_MAPA = `https://raw.githubusercontent.com/EchidnaEducacion/echidnaml/v${VERSION}/lml-services/scratch/lib.min.js.map`;
const SHA256_MAPA = '7afad687e0e411493638f80368dbbd01cc29214210ebadab4aad768b49c58d09';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = path.join(RAIZ, 'vendor');
const FUENTES = path.join(VENDOR, `echidnaml-${VERSION}`);
const SALIDA = path.join(VENDOR, 'bloques-echidnaml.js');
const MEDIA = path.join(RAIZ, 'public', 'blocks-media');

const { values: opciones } = parseArgs({ options: { mapa: { type: 'string' }, forzar: { type: 'boolean' } } });

const sha256 = (datos) => crypto.createHash('sha256').update(datos).digest('hex');

async function leerMapa() {
  const cache = path.join(VENDOR, `lib.min.js.map-${VERSION}`);
  let datos;
  if (opciones.mapa) datos = fs.readFileSync(opciones.mapa);
  else if (fs.existsSync(cache)) datos = fs.readFileSync(cache);
  else {
    console.log(`Descargando ${URL_MAPA}…`);
    const res = await fetch(URL_MAPA);
    if (!res.ok) throw new Error(`No se pudo descargar el mapa de fuentes (${res.status})`);
    datos = Buffer.from(await res.arrayBuffer());
  }
  if (sha256(datos) !== SHA256_MAPA) throw new Error(`El mapa de fuentes no es el de EchidnaML ${VERSION}`);
  fs.mkdirSync(VENDOR, { recursive: true });
  if (!fs.existsSync(cache)) fs.writeFileSync(cache, datos);
  return JSON.parse(datos.toString('utf8'));
}

// Qué se saca del mapa: ruta en el mapa → ruta en vendor/echidnaml-<versión>/.
const PREFIJO = 'webpack://GUI/./';
function destinoDe(fuente) {
  if (!fuente.startsWith(PREFIJO)) return null;
  const r = fuente.slice(PREFIJO.length);
  if (/[?!]/.test(r) || r.includes('..')) return null;
  if (r.startsWith('node_modules/scratch-vm/src/') && /\.(js|json)$/.test(r)) return r.replace('node_modules/', '');
  const gui = ['src/lib/blocks.js', 'src/lib/define-dynamic-block.js', 'src/lib/themes/default/index.js'];
  if (gui.includes(r)) return `scratch-gui/${r}`;
  return null;
}

function extraer(mapa) {
  fs.rmSync(FUENTES, { recursive: true, force: true });
  let n = 0;
  let mensajes = null;
  mapa.sources.forEach((fuente, i) => {
    const contenido = mapa.sourcesContent[i];
    if (contenido == null) return;
    if (fuente === `${PREFIJO}node_modules/scratch-l10n/locales/editor-msgs.js`) {
      const json = contenido.replace(/^\/\/.*\n/, '').replace(/^export default /, '').replace(/;\s*$/, '');
      mensajes = JSON.parse(json).es;
      return;
    }
    const destino = destinoDe(fuente);
    if (!destino) return;
    const archivo = path.join(FUENTES, destino);
    fs.mkdirSync(path.dirname(archivo), { recursive: true });
    fs.writeFileSync(archivo, contenido);
    n++;
  });
  // Las fuentes de scratch-vm son CommonJS y sb3.js lee su versión del package.json.
  fs.writeFileSync(path.join(FUENTES, 'scratch-vm', 'package.json'),
    JSON.stringify({ name: 'scratch-vm', version: '2.1.11', type: 'commonjs' }, null, 2));
  fs.writeFileSync(path.join(FUENTES, 'scratch-gui', 'package.json'),
    JSON.stringify({ name: 'scratch-gui', type: 'module' }, null, 2));
  if (!mensajes) throw new Error('No están las traducciones de scratch-l10n en el mapa');
  fs.writeFileSync(path.join(FUENTES, 'mensajes-es.json'), JSON.stringify(mensajes, null, 1));
  console.log(`Extraídos ${n} archivos de EchidnaML ${VERSION} en ${path.relative(RAIZ, FUENTES)}`);
}

// Módulos que el editor carga pero que no hacen falta para dibujar bloques.
const VACIOS = {
  // La extensión de EchidnaBlocks se conecta al arrancar con la placa en localhost:12652.
  'socket.io-client': 'export const io = () => { const s = { on: () => s, emit: () => s, connected: false, disconnect() {} }; return s; }; export default { io };',
  'scratch-svg-renderer': 'export const loadSvgString = () => { throw new Error("sin disfraces"); }; export const serializeSvgToString = () => "";',
  '@vernier/godirect/dist/godirect.min.umd.js': 'export default {};',
  // jszip solo usa los flujos de Node si se piden (webpack 4 ponía uno vacío).
  stream: 'export default {};',
};

const sustituciones = {
  name: 'sustituciones',
  setup(build) {
    // Sonidos de la extensión Música (webpack: !arraybuffer-loader!…mp3).
    build.onResolve({ filter: /^!arraybuffer-loader!/ }, (a) => ({ path: a.path, namespace: 'vacio' }));
    // Las extensiones sin trabajador propio no lo usan: worker-loader?…!./extension-worker
    build.onResolve({ filter: /^worker-loader/ }, (a) => ({ path: a.path, namespace: 'vacio' }));
    build.onLoad({ filter: /.*/, namespace: 'vacio' }, () => ({ contents: 'export default new ArrayBuffer(0);', loader: 'js' }));
    for (const [modulo, codigo] of Object.entries(VACIOS)) {
      const filtro = new RegExp(`^${modulo.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`);
      build.onResolve({ filter: filtro }, () => ({ path: modulo, namespace: 'sustituto' }));
    }
    build.onLoad({ filter: /.*/, namespace: 'sustituto' }, (a) => ({ contents: VACIOS[a.path], loader: 'js' }));
    // blocks.js de scratch-gui elige entre scratch-blocks y cat-blocks.
    build.onResolve({ filter: /^cat-blocks$/ }, () => ({ path: 'scratch-blocks', namespace: 'sustituto-sb' }));
    build.onLoad({ filter: /.*/, namespace: 'sustituto-sb' }, () => ({ contents: 'module.exports = require("scratch-blocks");', resolveDir: RAIZ, loader: 'js' }));
  },
};

async function juntar() {
  const { metafile } = await esbuild.build({
    metafile: true,
    entryPoints: [path.join(RAIZ, 'src', 'echidnaml', 'entrada.js')],
    outfile: SALIDA,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2020',
    minify: false,
    legalComments: 'inline',
    nodePaths: [path.join(RAIZ, 'node_modules')],
    alias: {
      'scratch-vm': path.join(FUENTES, 'scratch-vm'),
      'echidnaml-gui': path.join(FUENTES, 'scratch-gui', 'src', 'lib'),
      'echidnaml-mensajes-es': path.join(FUENTES, 'mensajes-es.json'),
      'scratch-blocks': path.join(RAIZ, 'node_modules', 'scratch-blocks', 'dist', 'vertical.js'),
    },
    inject: [path.join(RAIZ, 'src', 'echidnaml', 'globales.js')],
    define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
    plugins: [sustituciones],
    logLevel: 'warning',
  });
  console.log(`Generado ${path.relative(RAIZ, SALIDA)} (${(fs.statSync(SALIDA).size / 1e6).toFixed(1)} MB)`);
  return metafile;
}

/**
 * Avisos de licencia de los paquetes de npm que acaban en la web: los que esbuild ha metido en
 * vendor/bloques-echidnaml.js y los que usa la interfaz. scratch-blocks y las piezas de
 * EchidnaML tienen su archivo aparte en public/licencias/.
 */
function avisosDeLicencia(metafile) {
  // Carpeta de cada paquete (los anidados, como el jszip de scratch-parser, en la suya).
  const carpetas = new Set(['node_modules/jszip', 'node_modules/opentype.js']);
  for (const entrada of Object.keys(metafile.inputs)) {
    const m = entrada.match(/^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+/);
    if (m && !m[0].endsWith('node_modules/scratch-blocks')) carpetas.add(m[0]);
  }
  const partes = [];
  const vistos = new Set();
  for (const carpeta of [...carpetas].sort()) {
    const dir = path.resolve(RAIZ, carpeta);
    if (!fs.existsSync(path.join(dir, 'package.json'))) continue;
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const nombre = pkg.name;
    if (vistos.has(`${nombre}@${pkg.version}`)) continue;
    vistos.add(`${nombre}@${pkg.version}`);
    const licencia = typeof pkg.license === 'string' ? pkg.license : pkg.license?.type ?? pkg.licenses?.map((l) => l.type).join(' OR ');
    const archivo = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
    const texto = archivo ? fs.readFileSync(path.join(dir, archivo), 'utf8').trim() : '(el paquete no incluye el texto de la licencia)';
    partes.push(`${'='.repeat(72)}\n${nombre} ${pkg.version} (${licencia ?? 'sin indicar'})\n${'='.repeat(72)}\n\n${texto}\n`);
  }
  const destino = path.join(RAIZ, 'public', 'licencias', 'terceros.txt');
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, 'Bibliotecas de npm incluidas en sb3-a-imagenes, con su licencia.\n\n' + partes.join('\n'));
  console.log(`Avisos de licencia de ${partes.length} paquetes en ${path.relative(RAIZ, destino)}`);
}

const sello = path.join(FUENTES, '.extraido');
if (opciones.forzar || !fs.existsSync(sello)) {
  extraer(await leerMapa());
  fs.writeFileSync(sello, SHA256_MAPA);
}
avisosDeLicencia(await juntar());
// Iconos de los bloques (bandera, flechas de girar…), como static/blocks-media/default de EchidnaML.
fs.rmSync(MEDIA, { recursive: true, force: true });
fs.cpSync(path.join(RAIZ, 'node_modules', 'scratch-blocks', 'media'), MEDIA, { recursive: true });
