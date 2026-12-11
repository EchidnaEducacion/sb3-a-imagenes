/**
 * Exportación en el navegador: carga un .sb3 en un área de bloques de EchidnaML oculta y
 * devuelve sus programas como SVG (y PNG con svgAPng). Nada sale del navegador: el .sb3 se lee
 * en memoria y solo se piden a la propia web los iconos de los bloques y la letra.
 */
import JSZip from 'jszip';
import { parse as leerFuente } from 'opentype.js';

import { crearEditor } from '../echidnaml/editor.js';
import {
  LIENZO_PRINCIPAL, MARGEN, copiarProgramas, imagenesDe, incrustarImagenes, instalarMedidas, medidasDeFuente,
  nombresDeComentarios,
} from './programas.js';

// Tipo de cada icono según su extensión, sin depender de cómo lo sirva la web.
const TIPOS = { svg: 'image/svg+xml', png: 'image/png', gif: 'image/gif', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

function enBase64(bytes) {
  let binario = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binario);
}

async function leerDataUri(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo leer ${url}`);
  const extension = new URL(url).pathname.split('.').pop().toLowerCase();
  const tipo = TIPOS[extension] ?? res.headers.get('content-type') ?? 'application/octet-stream';
  return `data:${tipo};base64,${enBase64(new Uint8Array(await res.arrayBuffer()))}`;
}

const fotograma = () => new Promise((ok) => requestAnimationFrame(() => ok()));

/** Espera a que el área de bloques deje de cambiar después de elegir un objeto. */
async function esperarQuieto() {
  const lienzo = document.querySelector(LIENZO_PRINCIPAL);
  let anterior = null;
  for (let quietos = 0, i = 0; quietos < 2 && i < 50; i++) {
    await fotograma();
    const actual = lienzo.innerHTML.length + ':' + lienzo.childElementCount;
    quietos = actual === anterior ? quietos + 1 : 0;
    anterior = actual;
  }
}

/**
 * Prepara el exportador. `contenedor` tiene que estar en el documento y tener tamaño, aunque
 * esté fuera de la vista (no sirve display: none: el editor tiene que medir los bloques).
 * @param {HTMLElement} contenedor
 * @param {{media: string, letra: {familia: string, url: string}}} opciones
 */
export async function crearExportador(contenedor, { media, letra }) {
  const res = await fetch(letra.url);
  if (!res.ok) throw new Error(`No se pudo leer la letra ${letra.url}`);
  const fuente = leerFuente(await res.arrayBuffer());
  const medidas = medidasDeFuente(fuente);
  // Antes de crear el área de bloques: los textos se miden con la fuente.
  instalarMedidas(medidas);
  const editor = await crearEditor(contenedor, { media, letra });
  const cache = new Map();
  let ocupado = Promise.resolve();

  async function exportar(datos, nombreArchivo, { conjunto = true } = {}) {
    const nombre = nombreArchivo.replace(/\.sb3$/i, '');
    const zip = await JSZip.loadAsync(datos);
    const proyecto = JSON.parse(await zip.file('project.json').async('string'));
    const comentarios = nombresDeComentarios(proyecto);

    await editor.cargar(datos);
    const porObjeto = [];
    for (const { id, nombre: objeto } of editor.objetos()) {
      editor.seleccionar(id);
      await esperarQuieto();
      const programas = copiarProgramas(MARGEN, LIENZO_PRINCIPAL, medidas);
      if (programas.length) porObjeto.push({ objeto, programas });
    }
    const imagenes = imagenesDe(nombre, porObjeto, comentarios, fuente, { conjunto });
    for (const imagen of imagenes) imagen.svg = await incrustarImagenes(imagen.svg, leerDataUri, cache);
    return imagenes;
  }

  return {
    editor,
    /**
     * Devuelve las imágenes de un .sb3: [{nombre, objeto, conjunto, svg}].
     * @param {ArrayBuffer} datos
     * @param {string} nombreArchivo Nombre del .sb3: da el nombre base de las imágenes.
     * @param {{conjunto?: boolean}} [opciones]
     */
    exportar(datos, nombreArchivo, opciones) {
      // Un .sb3 cada vez: comparten el área de bloques.
      const resultado = ocupado.then(() => exportar(datos, nombreArchivo, opciones));
      ocupado = resultado.catch(() => {});
      return resultado;
    },
  };
}

/**
 * Dibuja un SVG en un canvas y lo devuelve como PNG con fondo transparente.
 * @param {string} svg
 * @param {number} escala Píxeles del PNG por unidad del SVG (1, 2, 4…).
 * @returns {Promise<Blob>}
 */
export async function svgAPng(svg, escala) {
  const [, , ancho, alto] = svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(ancho * escala);
    canvas.height = Math.ceil(alto * escala);
    canvas.getContext('2d').drawImage(img, 0, 0, ancho * escala, alto * escala);
    return await new Promise((ok, mal) => canvas.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo crear el PNG'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
