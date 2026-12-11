# sb3-a-imagenes

Página web para convertir los programas de un proyecto de EchidnaML (`.sb3`) en imágenes SVG y
PNG. Está pensada sobre todo para docentes que preparan materiales: se sube el `.sb3` y se
descarga una imagen por programa, con los mismos bloques, colores y textos en español que en
EchidnaML 1.6.2.

Todo ocurre en el navegador: no hay servidor y el `.sb3` no sale del ordenador de quien lo usa.
La página solo pide a su propia web los iconos de los bloques y la letra.

> **Estado:** en desarrollo. Ya funciona la exportación en el navegador; faltan la interfaz para
> subir y descargar y la publicación en GitHub Pages. Antes de publicar, el uso del código de
> EchidnaML está pendiente de confirmar con su autor ([#1](../../issues/1)).

## Qué imágenes genera

- **Una imagen por hilo de programa:** cada bloque superior con los que cuelgan de él.
- **Nombre:** el del `.sb3`. Si un objeto tiene varios hilos, se numeran en orden de lectura en
  el editor (de arriba abajo y de izquierda a derecha): `-1`, `-2`… Si hay programas en varios
  objetos, se añade el nombre del objeto: `-escenario`, `-objeto1`…
- **Imagen conjunta:** si un objeto tiene varios hilos sin nombre propio, también se genera una
  imagen con todos juntos, uno al lado de otro y sin número.
- **Nombre desde un comentario:** si el bloque de arriba de un hilo tiene un comentario de
  Scratch con solo un nombre como `bloque-led` o `programa-semaforo`, la imagen se llama así.
- **SVG independiente:** estilos escritos como atributos, iconos incrustados, texto convertido
  en trazos (se ve igual aunque no esté instalada la letra), fondo transparente, margen de 8 y
  escala fija: 1 unidad de bloque = 1 px.
- **PNG:** el mismo SVG dibujado en un `<canvas>` a la escala elegida (1x, 2x, 4x), con fondo
  transparente.

Son las mismas reglas que usa
[Rgraficos](https://github.com/EchidnaEducacion/Rgraficos) (`scripts/exportar-programas.mjs`)
para las imágenes de la documentación de Echidna.

## Cómo funciona

No se incluye el editor de EchidnaML (interfaz, escenario, bibliotecas de disfraces). Solo las
piezas que dibujan los bloques, en un área de bloques oculta:

- **scratch-vm de Echidna**, con las extensiones de EchidnaBlocks y LearningML: lee el `.sb3` y
  define sus bloques.
- **scratch-blocks** 0.2.0-prerelease.20231013132110, el paquete de npm de la misma versión que
  usa EchidnaML 1.6.2.
- **De scratch-gui**, la unión de las dos (`src/lib/blocks.js` y
  `src/lib/define-dynamic-block.js`) y los colores del tema por defecto.
- **Traducciones al español** de scratch-l10n de Echidna.

### De dónde salen las piezas de EchidnaML

`scripts/preparar-echidnaml.mjs` no usa los repositorios privados de Echidna. EchidnaML publica
su editor compilado, con el mapa de fuentes, en el repositorio público
[echidnaml](https://github.com/EchidnaEducacion/echidnaml)
(`lml-services/scratch/lib.min.js.map`, etiqueta `v1.6.2`). El script:

1. Descarga ese mapa y comprueba su sha256.
2. Saca de él el código de las piezas de arriba en `vendor/`, que no está en git.
3. Las junta con esbuild en `vendor/bloques-echidnaml.js`.

Lo que no hace falta para dibujar bloques se sustituye por módulos vacíos: los sonidos de la
extensión Música y la conexión con la placa (la extensión de EchidnaBlocks intenta conectarse a
`localhost:12652` al arrancar).

### Medida del texto

El tamaño de cada bloque depende del ancho de sus textos. Medido por el navegador, ese ancho
cambia según el navegador, el sistema y si la letra es web o está instalada. Además,
scratch-blocks guarda la primera medida de cada texto para toda la sesión, así que también
dependería del orden en que aparecen los textos.

Por eso los textos se miden con la letra misma: el avance de cada carácter de Liberation Sans,
sin interletraje y redondeado a 1/64 de px. Es lo que mide EchidnaML con la letra instalada en
el sistema, y da el mismo resultado en cualquier navegador.

### Letra

[Liberation Sans](https://github.com/liberationfonts/liberation-fonts) 2.1.5, con las mismas
medidas que Arial, que no se puede redistribuir. EchidnaML usa la letra de scratch-blocks
(`"Helvetica Neue", Helvetica, sans-serif`), que en Windows y en Linux con las fuentes de
Microsoft acaba siendo Arial.

## Uso desde el código

`src/exportar/programas.js` es la parte común con Rgraficos. No depende de ninguna biblioteca y
se puede importar desde Node; las funciones que se ejecutan en la página del editor no usan
nada de fuera, así que se pueden pasar tal cual a `page.evaluate` de puppeteer.

| Función | Qué hace |
|---|---|
| `medidasDeFuente(fuente)` | Lo necesario de una fuente de opentype.js para medir texto, en un objeto que se puede pasar a la página. |
| `instalarMedidas(medidas)` | En la página, antes de que se dibujen los bloques: el ancho de los textos pasa a calcularse con la fuente. |
| `copiarProgramas(margen, lienzo, medidas)` | En la página: copia cada hilo del área de bloques, con los estilos como atributos y la posición de cada glifo. |
| `nombresDeComentarios(proyecto)` | Nombres de imagen que dan los comentarios, a partir del `project.json`. |
| `imagenesDe(nombre, porObjeto, comentarios, fuente, {conjunto})` | Nombres y SVG de las imágenes, en el mismo orden que Rgraficos. |
| `incrustarImagenes(svg, leer)` | Cambia los enlaces a iconos por data URI. |

`src/exportar/navegador.js` lo usa en el navegador: `crearExportador()` prepara el área de
bloques oculta, `exportar(datos, nombreArchivo)` devuelve las imágenes de un `.sb3` y
`svgAPng(svg, escala)` dibuja un SVG como PNG.

## Desarrollo

Hace falta Node 20 o posterior.

```bash
npm install
npm run dev        # prepara vendor/ la primera vez y abre el servidor de desarrollo
npm run build      # versión para publicar, en dist/
```

En desarrollo hay dos páginas de prueba:

- `prueba/index.html`: el área de bloques visible, para elegir un `.sb3` y un objeto.
- `prueba/exportar.html?sb3=<ruta>`: exporta un `.sb3` y muestra las imágenes.

### Comparar con Rgraficos

`scripts/comparar-con-rgraficos.mjs` exporta en Chrome sin pantalla todos los `.sb3` de una
carpeta con la estructura de Rgraficos (`software/<s>/<t>/fuentes/*.sb3`) y compara nombres de
archivo y SVG con los que ha generado Rgraficos junto a cada `fuentes/`. Acepta diferencias
numéricas de hasta 0,02.

Para no tocar Rgraficos, se copian sus `.sb3` a una carpeta temporal y se exportan allí:

```bash
TMP=$(mktemp -d)
cd ../Rgraficos
for f in software/*/*/fuentes/*.sb3; do mkdir -p "$TMP/$(dirname "$f")"; cp "$f" "$TMP/$f"; done
cd scripts && node exportar-programas.mjs --fuente "Liberation Sans" $(find "$TMP" -name '*.sb3')
cd ../../sb3-a-imagenes && node scripts/comparar-con-rgraficos.mjs "$TMP"
```

Necesita `chrome-headless-shell`
(`npx @puppeteer/browsers install chrome-headless-shell@stable --path ~/.cache/puppeteer`) y que
Rgraficos mida el texto como aquí (con `instalarMedidas`).

## Licencias

- **scratch-blocks** y **scratch-vm**: BSD-3-Clause, de Scratch Foundation.
- **Liberation Sans**: SIL Open Font License 1.1.
- **El código propio de este repositorio** y **las partes de EchidnaML**: pendiente de decidir
  ([#1](../../issues/1)).
