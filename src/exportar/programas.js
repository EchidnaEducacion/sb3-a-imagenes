/**
 * Exporta los programas de EchidnaML como SVG independientes: una imagen por hilo.
 *
 * Es la parte común con Rgraficos (scripts/exportar-programas.mjs): no depende del navegador
 * ni de Node, salvo instalarMedidas() y copiarProgramas(), que se ejecutan en la página del
 * editor y no usan nada de fuera (se pueden pasar tal cual a page.evaluate de puppeteer). La
 * fuente es un objeto Font de opentype.js; leer los iconos se deja a quien llama.
 *
 * Pasos:
 *  0. instalarMedidas(medidasDeFuente(fuente)), antes de que el editor dibuje nada: los textos
 *     de los bloques se miden con la fuente y no con el navegador (ver más abajo).
 *  1. copiarProgramas(): copia cada hilo del área de bloques con los estilos calculados
 *     escritos como atributos y el texto como lista de glifos con su posición.
 *  2. imagenesDe(): decide los nombres y compone los SVG (texto en trazos, margen, conjunto).
 *  3. incrustarImagenes(): cambia los enlaces a iconos por data URI.
 */

/** Lienzo de bloques del área de programación (la paleta tiene otro, dentro de .blocklyFlyout). */
export const LIENZO_PRINCIPAL = 'svg.blocklySvg > g.blocklyWorkspace > g.blocklyBlockCanvas';

/** Margen alrededor de cada imagen, en unidades de bloque (= px del SVG). */
export const MARGEN = 8;

/** Espacio extra entre hilos en la imagen conjunta (se suma a los márgenes de cada uno). */
export const SEPARACION = 16;

/** Un comentario de Scratch con solo esto, pegado al bloque de arriba de un hilo, da nombre a su imagen. */
export const NOMBRE_EN_COMENTARIO = /^(bloque|programa)-[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Nombres que dan los comentarios: id del bloque de arriba → nombre de la imagen.
 * @param {object} proyecto project.json del .sb3, ya leído.
 */
export function nombresDeComentarios(proyecto) {
  const nombres = new Map();
  for (const objeto of proyecto.targets) {
    for (const comentario of Object.values(objeto.comments ?? {})) {
      const texto = comentario.text?.trim();
      if (comentario.blockId && NOMBRE_EN_COMENTARIO.test(texto)) nombres.set(comentario.blockId, texto);
    }
  }
  const repetidos = [...nombres.values()].filter((n, i, todos) => todos.indexOf(n) !== i);
  if (repetidos.length) throw new Error(`Nombres repetidos en los comentarios: ${repetidos.join(', ')}`);
  return nombres;
}

/** «Objeto 1» → «objeto-1»; «Escenario» → «escenario». */
export const enKebab = (texto) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------------------------------------------------------------- medidas del texto

/**
 * Lo que hace falta de la fuente para medir y colocar el texto, en un objeto que se puede
 * pasar a la página: unidades por em, altura de la x y avance de cada carácter.
 * @param {object} fuente Font de opentype.js.
 */
export function medidasDeFuente(fuente) {
  const avances = {};
  for (const [codigo, glifo] of Object.entries(fuente.tables.cmap.glyphIndexMap)) {
    avances[codigo] = fuente.glyphs.get(glifo).advanceWidth;
  }
  return {
    unidades: fuente.unitsPerEm,
    alturaX: fuente.tables.os2.sxHeight,
    avances,
    avanceDesconocido: fuente.glyphs.get(0).advanceWidth,
  };
}

/**
 * Se ejecuta en la página del editor, antes de que dibuje los bloques: el ancho de los textos
 * (getComputedTextLength, que es lo que usa scratch-blocks) pasa a calcularse con los avances
 * de la fuente, sin interletraje y redondeado a 1/64 de px.
 *
 * Así cada bloque mide lo mismo en cualquier navegador y sistema, y lo mismo que en EchidnaML
 * con la letra instalada en el sistema. Medido por el navegador, depende de cómo dibuje él la
 * letra (Chrome en Linux redondea a píxeles enteros las fuentes web y no las del sistema,
 * Firefox mide de otra forma) y, como scratch-blocks guarda el ancho de cada texto la primera
 * vez que lo mide, también del zoom con que apareció antes ese texto (paleta o área de bloques).
 */
export function instalarMedidas(medidas) {
  const ancho = (texto, tamano) => {
    let total = 0;
    for (const c of texto) total += medidas.avances[c.codePointAt(0)] ?? medidas.avanceDesconocido;
    return Math.round(total * tamano / medidas.unidades * 64) / 64;
  };
  SVGTextContentElement.prototype.getComputedTextLength = function () {
    return ancho(this.textContent, parseFloat(getComputedStyle(this).fontSize));
  };
}

// ---------------------------------------------------------------- en el editor

/**
 * Se ejecuta en la página del editor: devuelve un SVG por hilo del área de bloques, en orden de
 * lectura, con los estilos ya escritos como atributos y el texto como lista de glifos con su
 * posición, calculada con las medidas de la fuente (medidasDeFuente) igual que el navegador:
 * text-anchor sobre el ancho del texto y dominant-baseline «middle» a media altura de la x.
 * No usa nada de fuera de la función.
 */
export function copiarProgramas(margen, LIENZO, medidas) {
  const SVGNS = 'http://www.w3.org/2000/svg';
  const XLINK = 'http://www.w3.org/1999/xlink';
  // Propiedades que se copian como atributos, con su valor por defecto (que se omite).
  const PROPIEDADES = {
    fill: 'rgb(0, 0, 0)', 'fill-opacity': '1', 'fill-rule': 'nonzero', stroke: 'none',
    'stroke-width': '1px', 'stroke-opacity': '1', 'stroke-linecap': 'butt',
    'stroke-linejoin': 'miter', 'stroke-dasharray': 'none', opacity: '1',
  };
  const lienzo = document.querySelector(LIENZO);
  const programas = [];

  const a64 = (n) => Math.round(n * 64) / 64;
  const avance = (c) => medidas.avances[c.codePointAt(0)] ?? medidas.avanceDesconocido;
  // Desplazamiento de la línea base según dominant-baseline, en unidades de la fuente.
  const LINEA_BASE = { auto: 0, alphabetic: 0, middle: medidas.alturaX / 2 };

  for (const original of lienzo.children) {
    if (!original.matches('g[data-id]')) continue;
    const copia = original.cloneNode(true);
    copia.removeAttribute('transform');
    const textos = [];

    // Recorre original y copia a la vez para leer los estilos calculados.
    const recorrer = (o, c) => {
      const estilo = getComputedStyle(o);
      if (estilo.display === 'none' || estilo.visibility === 'hidden') {
        c.remove();
        return;
      }
      if (o instanceof SVGTextElement) {
        const matriz = o.parentNode.getCTM().inverse().multiply(o.getCTM());
        const tamano = parseFloat(estilo.fontSize);
        const escala = tamano / medidas.unidades;
        const cadena = [...o.textContent];
        const ancho = a64(cadena.reduce((t, c) => t + avance(c), 0) * escala);
        const x0 = o.x.baseVal.numberOfItems ? o.x.baseVal.getItem(0).value : 0;
        const y0 = o.y.baseVal.numberOfItems ? o.y.baseVal.getItem(0).value : 0;
        if (!(estilo.dominantBaseline in LINEA_BASE)) throw new Error(`dominant-baseline sin medir: ${estilo.dominantBaseline}`);
        const y = y0 + a64(LINEA_BASE[estilo.dominantBaseline] * escala);
        let x = estilo.textAnchor === 'middle' ? x0 - ancho / 2 : estilo.textAnchor === 'end' ? x0 - ancho : x0;
        const glifos = [];
        for (const c of cadena) {
          if (c.trim()) glifos.push({ c, x, y });
          x += avance(c) * escala;
        }
        textos.push({
          id: textos.length, glifos, tamano, relleno: estilo.fill,
          opacidad: estilo.fillOpacity, matriz: [matriz.a, matriz.b, matriz.c, matriz.d, matriz.e, matriz.f],
        });
        const marca = document.createElementNS(SVGNS, 'g');
        marca.setAttribute('data-texto', String(textos.length - 1));
        c.replaceWith(marca);
        return;
      }
      if (!(o instanceof SVGGElement || o instanceof SVGImageElement)) {
        for (const [p, porDefecto] of Object.entries(PROPIEDADES)) {
          const v = estilo.getPropertyValue(p);
          if (v && v !== porDefecto) c.setAttribute(p, v);
          else c.removeAttribute(p);
        }
        if (!c.hasAttribute('stroke')) c.removeAttribute('stroke-width');
      } else if (estilo.opacity !== '1') {
        c.setAttribute('opacity', estilo.opacity);
      }
      for (const a of [...c.attributes]) {
        if (a.name === 'class' || a.name === 'style' || a.name.startsWith('data-')) c.removeAttribute(a.name);
      }
      if (o instanceof SVGImageElement) {
        const href = (o.getAttributeNS(XLINK, 'href') || o.getAttribute('href') || '').trim();
        c.removeAttribute('href');
        c.setAttributeNS(XLINK, 'xlink:href', new URL(href, location.href).href);
      }
      recorrerHijos(o, c);
    };
    // Los hijos de la copia cambian al recorrer: emparejarlos antes.
    const recorrerHijos = (o, c) => {
      const hijos = [...c.children];
      [...o.children].forEach((h, i) => recorrer(h, hijos[i]));
    };
    recorrerHijos(original, copia);

    const caja = original.getBBox();
    const x = caja.x - margen;
    const y = caja.y - margen;
    const ancho = caja.width + 2 * margen;
    const alto = caja.height + 2 * margen;
    const posicion = original.transform.baseVal.consolidate()?.matrix ?? { e: 0, f: 0 };
    programas.push({
      id: original.getAttribute('data-id'),
      x: posicion.e,
      y: posicion.f,
      textos,
      caja: [x, y, ancho, alto],
      contenido: copia.innerHTML,
    });
  }
  // Orden de lectura: por filas de arriba abajo (hilos con menos de 50 de diferencia de
  // altura cuentan como la misma fila) y, dentro de cada fila, de izquierda a derecha.
  programas.sort((a, b) => a.y - b.y);
  const filas = [];
  for (const p of programas) {
    const fila = filas.at(-1);
    if (fila && p.y - fila[0].y < 50) fila.push(p);
    else filas.push([p]);
  }
  return filas.flatMap((fila) => fila.sort((a, b) => a.x - b.x));
}

// ---------------------------------------------------------------- composición

const redondear = (n) => Math.round(n * 100) / 100;

// Path.toPathData() de opentype.js 2.0 a veces junta dos números («17.590 17.59»):
// se serializa aquí, separando siempre las coordenadas.
function datosDeTrazado(trazo) {
  const n = (v) => String(redondear(v));
  return trazo.commands.map((c) => {
    switch (c.type) {
      case 'M': case 'L': return `${c.type}${n(c.x)} ${n(c.y)}`;
      case 'Q': return `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}`;
      case 'C': return `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`;
      case 'Z': return 'Z';
      default: throw new Error(`Orden de trazado desconocida: ${c.type}`);
    }
  }).join('');
}

function glifosATrazo(fuente, texto) {
  const [a, b, c, d, e, f] = texto.matriz;
  const partes = texto.glifos.map((g) => datosDeTrazado(fuente.getPath(g.c, g.x, g.y, texto.tamano, { kerning: false })));
  const transformacion = a === 1 && b === 0 && c === 0 && d === 1
    ? (redondear(e) || redondear(f) ? ` transform="translate(${redondear(e)},${redondear(f)})"` : '')
    : ` transform="matrix(${[a, b, c, d, e, f].map(redondear).join(',')})"`;
  const opacidad = texto.opacidad !== '1' ? ` fill-opacity="${texto.opacidad}"` : '';
  return `<path fill="${texto.relleno}"${opacidad}${transformacion} d="${partes.join('')}"/>`;
}

function contenidoDe(programa, fuente) {
  let contenido = programa.contenido;
  for (const t of programa.textos) {
    contenido = contenido.replace(new RegExp(`<g data-texto="${t.id}"(?:/>|></g>)`), glifosATrazo(fuente, t));
  }
  // Grupos vacíos que deja el editor (p. ej., el ancla del comentario de un bloque).
  for (let antes = ''; antes !== contenido;) {
    antes = contenido;
    contenido = contenido.replace(/<g(?: [^>]*)?(?:\/>|><\/g>)/g, '');
  }
  contenido = contenido
    .replace(/rgb\((\d+), (\d+), (\d+)\)/g, (_, r, g, b) => '#' + [r, g, b].map((n) => Number(n).toString(16).padStart(2, '0')).join(''))
    .replace(/="(-?[\d.]+)px"/g, '="$1"')
    .replace(/ transform="translate\(([^)]*)\) ?"/g, ' transform="translate($1)"');
  return contenido;
}

const envolver = ([x, y, ancho, alto], contenido) =>
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
  `width="${ancho}" height="${alto}" viewBox="${x} ${y} ${ancho} ${alto}">\n${contenido}\n</svg>\n`;

/** Un hilo en su propio SVG. */
export const componerSvg = (programa, fuente) => envolver(programa.caja.map(redondear), contenidoDe(programa, fuente));

/** Todos los hilos de un objeto en un SVG: uno al lado de otro, en orden de lectura y alineados arriba. */
export function componerConjunto(programas, fuente) {
  let x = 0;
  const partes = programas.map((p) => {
    const [px, py, ancho] = p.caja;
    const parte = `<g transform="translate(${redondear(x - px)},${redondear(-py)})">${contenidoDe(p, fuente)}</g>`;
    x += ancho + SEPARACION;
    return parte;
  });
  const alto = Math.max(...programas.map((p) => p.caja[3]));
  return envolver([0, 0, redondear(x - SEPARACION), redondear(alto)], partes.join('\n'));
}

/**
 * Las imágenes de un .sb3, en el orden en que las genera Rgraficos.
 *
 * Una por hilo. Si el bloque de arriba tiene un comentario con el nombre (bloque-led…), se usa
 * ese; si no, el del .sb3 con -<objeto> si hay programas en varios objetos y -1, -2… si un
 * objeto tiene varios hilos (en orden de lectura). Si un objeto tiene varios hilos sin nombre
 * propio, también una imagen con todos juntos, sin número.
 *
 * @param {string} nombre Nombre base: el del .sb3 sin extensión.
 * @param {{objeto: string, programas: object[]}[]} porObjeto Lo que devuelve copiarProgramas()
 *   para el escenario y cada objeto que tenga programas («Escenario» para el escenario).
 * @param {Map<string, string>} comentarios Lo que devuelve nombresDeComentarios().
 * @param {object} fuente Font de opentype.js.
 * @param {{conjunto?: boolean}} [opciones] conjunto: false para no generar las imágenes conjuntas.
 * @returns {{nombre: string, objeto: string, conjunto: boolean, svg: string}[]} SVG con los
 *   iconos aún enlazados (falta incrustarImagenes).
 */
export function imagenesDe(nombre, porObjeto, comentarios, fuente, { conjunto = true } = {}) {
  const imagenes = [];
  for (const { objeto, programas } of porObjeto) {
    for (const [i, programa] of programas.entries()) {
      const base = comentarios.get(programa.id) ?? [
        nombre,
        porObjeto.length > 1 ? enKebab(objeto) : null,
        programas.length > 1 ? String(i + 1) : null,
      ].filter(Boolean).join('-');
      imagenes.push({ nombre: base, objeto, conjunto: false, svg: componerSvg(programa, fuente) });
    }
    const sinNombre = programas.filter((p) => !comentarios.has(p.id));
    if (conjunto && sinNombre.length > 1) {
      const base = [nombre, porObjeto.length > 1 ? enKebab(objeto) : null].filter(Boolean).join('-');
      imagenes.push({ nombre: base, objeto, conjunto: true, svg: componerConjunto(sinNombre, fuente) });
    }
  }
  return imagenes;
}

/**
 * Cambia los enlaces http(s) a iconos por data URI.
 * @param {string} svg
 * @param {(url: string) => Promise<string>} leer Devuelve el data URI de una URL.
 * @param {Map<string, string>} [cache]
 */
export async function incrustarImagenes(svg, leer, cache = new Map()) {
  const enlaces = [...new Set([...svg.matchAll(/xlink:href="(http[^"]+)"/g)].map((m) => m[1]))];
  for (const url of enlaces) {
    if (!cache.has(url)) cache.set(url, await leer(url));
    svg = svg.split(`xlink:href="${url}"`).join(`xlink:href="${cache.get(url)}"`);
  }
  return svg;
}
