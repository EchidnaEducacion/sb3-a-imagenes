/**
 * Interfaz: elegir o arrastrar un .sb3, ver las imágenes y descargarlas, una a una o en .zip.
 */
import JSZip from 'jszip';

import { crearExportador, svgAPng } from './exportar/navegador.js';

const $ = (id) => document.getElementById(id);
const estado = $('estado');
const zonaCarga = $('carga');
const resultado = $('resultado');
const lista = $('imagenes');

const base = document.baseURI;
const exportador = crearExportador($('bloques'), {
  media: new URL('blocks-media/', base).href,
  letra: { familia: 'Liberation Sans', url: new URL('fuentes/LiberationSans-Regular.ttf', base).href },
});

let proyecto = null; // { nombre, imagenes: [{nombre, objeto, conjunto, svg, ancho, alto}] }
const pngs = new Map(); // `${nombre}@${escala}` → Blob

function avisar(texto, error = false) {
  estado.textContent = texto;
  estado.classList.toggle('error', error);
}

exportador.then(
  () => { if (!proyecto) avisar('Listo. Elige un archivo .sb3.'); },
  (e) => avisar(`No se han podido cargar los bloques de EchidnaML: ${e.message}`, true),
);

// ---------------------------------------------------------------- opciones

function opciones() {
  const formato = document.querySelector('input[name=formato]:checked').value;
  return {
    svg: formato !== 'png',
    png: formato !== 'svg',
    escala: Number(document.querySelector('input[name=escala]:checked').value),
    conjunto: $('conjunto').checked,
  };
}

const visibles = () => proyecto.imagenes.filter((i) => opciones().conjunto || !i.conjunto);

function aplicarOpciones() {
  const o = opciones();
  $('escalas').disabled = !o.png;
  if (proyecto) mostrar();
}

for (const entrada of document.querySelectorAll('.opciones input')) entrada.addEventListener('change', aplicarOpciones);

// ---------------------------------------------------------------- descargas

async function png(imagen, escala) {
  const clave = `${imagen.nombre}@${escala}`;
  if (!pngs.has(clave)) pngs.set(clave, await svgAPng(imagen.svg, escala));
  return pngs.get(clave);
}

const blobSvg = (imagen) => new Blob([imagen.svg], { type: 'image/svg+xml' });

function descargar(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function descargarTodo() {
  const o = opciones();
  const boton = $('descargar-todo');
  boton.disabled = true;
  try {
    const zip = new JSZip();
    const imagenes = visibles();
    for (const [i, imagen] of imagenes.entries()) {
      avisar(`Preparando el .zip (${i + 1} de ${imagenes.length})…`);
      if (o.svg) zip.file(`${imagen.nombre}.svg`, imagen.svg);
      if (o.png) zip.file(`${imagen.nombre}.png`, await png(imagen, o.escala));
    }
    descargar(await zip.generateAsync({ type: 'blob' }), `${proyecto.nombre}.zip`);
    avisar(resumen());
  } catch (e) {
    avisar(`No se ha podido crear el .zip: ${e.message}`, true);
  } finally {
    boton.disabled = false;
  }
}

$('descargar-todo').addEventListener('click', descargarTodo);

// ---------------------------------------------------------------- vista

function resumen() {
  const n = visibles().length;
  return `${proyecto.nombre}.sb3: ${n} ${n === 1 ? 'imagen' : 'imágenes'}.`;
}

function boton(texto, titulo, accion) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'boton';
  b.textContent = texto;
  b.title = titulo;
  b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await accion();
    } catch (e) {
      avisar(`No se ha podido descargar: ${e.message}`, true);
    } finally {
      b.disabled = false;
    }
  });
  return b;
}

function tarjeta(imagen) {
  const o = opciones();
  const li = document.createElement('li');
  li.className = 'imagen';

  // Al pulsar la vista previa, la imagen a tamaño real en otra pestaña.
  const marco = document.createElement('a');
  marco.className = 'marco';
  marco.href = imagen.url;
  marco.target = '_blank';
  marco.title = 'Ver a tamaño real';
  const img = document.createElement('img');
  img.src = imagen.url;
  img.alt = `Bloques de ${imagen.nombre}`;
  img.width = imagen.ancho;
  img.height = imagen.alto;
  marco.append(img);

  const pie = document.createElement('div');
  pie.className = 'pie';
  const nombre = document.createElement('p');
  nombre.className = 'nombre';
  nombre.textContent = imagen.nombre;
  const detalle = document.createElement('p');
  detalle.className = 'detalle';
  detalle.textContent = [
    imagen.objeto,
    imagen.conjunto ? 'todos los programas' : null,
    `${Math.round(imagen.ancho)} × ${Math.round(imagen.alto)}`,
  ].filter(Boolean).join(' · ');
  const botones = document.createElement('div');
  botones.className = 'botones';
  if (o.svg) botones.append(boton('SVG', `Descargar ${imagen.nombre}.svg`, () => descargar(blobSvg(imagen), `${imagen.nombre}.svg`)));
  if (o.png) {
    botones.append(boton(`PNG ${o.escala}x`, `Descargar ${imagen.nombre}.png`,
      async () => descargar(await png(imagen, o.escala), `${imagen.nombre}.png`)));
  }
  pie.append(nombre, detalle, botones);

  li.append(marco, pie);
  return li;
}

function mostrar() {
  const imagenes = visibles();
  $('titulo-resultado').textContent = `${proyecto.nombre}.sb3`;
  lista.replaceChildren(...imagenes.map(tarjeta));
  $('descargar-todo').hidden = imagenes.length === 0;
  resultado.hidden = false;
  avisar(imagenes.length ? resumen() : `${proyecto.nombre}.sb3 no tiene programas.`);
}

// ---------------------------------------------------------------- carga

async function cargar(archivo) {
  if (!/\.sb3$/i.test(archivo.name)) {
    avisar(`«${archivo.name}» no es un proyecto de EchidnaML (.sb3).`, true);
    return;
  }
  avisar(`Leyendo ${archivo.name}…`);
  zonaCarga.classList.add('ocupada');
  try {
    const exp = await exportador;
    const imagenes = await exp.exportar(await archivo.arrayBuffer(), archivo.name);
    for (const i of proyecto?.imagenes ?? []) URL.revokeObjectURL(i.url);
    pngs.clear();
    proyecto = {
      nombre: archivo.name.replace(/\.sb3$/i, ''),
      imagenes: imagenes.map((i) => {
        const [, , ancho, alto] = i.svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
        return { ...i, ancho, alto, url: URL.createObjectURL(blobSvg(i)) };
      }),
    };
    mostrar();
  } catch (e) {
    console.error(e);
    avisar(`No se ha podido leer «${archivo.name}»: ${e.message}`, true);
  } finally {
    zonaCarga.classList.remove('ocupada');
  }
}

$('archivo').addEventListener('change', (e) => {
  const [archivo] = e.target.files;
  e.target.value = '';
  if (archivo) cargar(archivo);
});

// Arrastrar y soltar en toda la página.
let arrastres = 0;
document.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer.types.includes('Files')) return;
  arrastres++;
  zonaCarga.classList.add('encima');
});
document.addEventListener('dragleave', () => {
  arrastres = Math.max(0, arrastres - 1);
  if (!arrastres) zonaCarga.classList.remove('encima');
});
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  arrastres = 0;
  zonaCarga.classList.remove('encima');
  const [archivo] = e.dataTransfer.files;
  if (archivo) cargar(archivo);
});

aplicarOpciones();
