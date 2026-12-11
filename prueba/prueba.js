import { crearEditor } from '../src/echidnaml/editor.js';

const estado = document.getElementById('estado');
const lista = document.getElementById('objetos');
const editor = await crearEditor(document.getElementById('bloques'), {
  media: '../public/blocks-media/',
  letra: { familia: 'Liberation Sans', url: '../public/fuentes/LiberationSans-Regular.ttf' },
});
window.editor = editor;

async function cargar(datos, nombre) {
  estado.textContent = `Cargando ${nombre}…`;
  await editor.cargar(datos);
  lista.replaceChildren(...editor.objetos().map((o) => new Option(o.nombre, o.id)));
  lista.value = editor.vm.editingTarget.id;
  estado.textContent = nombre;
}

lista.addEventListener('change', () => editor.seleccionar(lista.value));
document.getElementById('archivo').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (f) await cargar(await f.arrayBuffer(), f.name);
});
const sb3 = new URLSearchParams(location.search).get('sb3');
if (sb3) await cargar(await (await fetch(sb3)).arrayBuffer(), sb3.split('/').pop());
