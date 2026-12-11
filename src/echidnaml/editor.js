/**
 * Área de bloques de EchidnaML 1.6.2 sin el resto del editor: carga un .sb3 en scratch-vm y
 * muestra los programas de cada objeto con scratch-blocks, como scratch-gui
 * (src/containers/blocks.jsx), con el tema por defecto y en español.
 */
import {
  VirtualMachine, ScratchBlocks, conectarBloques, defineDynamicBlock, blockColors, mensajesEs,
} from '../../vendor/bloques-echidnaml.js';

const IDIOMA = 'es';

// Blocks.defaultOptions de scratch-gui; media se añade al crear el área de bloques. En
// scratch-gui la paleta tiene categorías y eso activa las barras de desplazamiento; sin ellas,
// Blockly mueve los bloques al cargarlos para que quepan en la vista.
const OPCIONES = {
  scrollbars: true,
  zoom: { controls: true, wheel: true, startScale: 0.675 },
  grid: { spacing: 40, length: 2, colour: '#ddd' },
  comments: true,
  collapse: false,
  sounds: false,
};

/**
 * Letra con que se ven los bloques en el área de bloques. No cambia su tamaño, que sale de
 * instalarMedidas (src/exportar/programas.js), pero así se ven como quedarán en la imagen.
 */
async function fijarLetra(familia, url) {
  const estilo = document.createElement('style');
  estilo.textContent = `@font-face{font-family:${JSON.stringify(familia)};src:url(${JSON.stringify(url)})}` +
    `.blocklyText,.blocklyHtmlInput{font-family:${JSON.stringify(familia)}!important}`;
  document.head.append(estilo);
  await document.fonts.load(`16px ${JSON.stringify(familia)}`);
}

/** Define en scratch-blocks los bloques y menús de una extensión (handleExtensionAdded de scratch-gui). */
function definirExtension(categoria) {
  const definir = (lista) => {
    if (!lista?.length) return;
    const estaticos = [];
    const dinamicos = [];
    for (const info of lista) {
      if (info.info?.isDynamic) dinamicos.push(info);
      else if (info.json) estaticos.push(info.json);
    }
    ScratchBlocks.defineBlocksWithJsonArray(estaticos);
    for (const info of dinamicos) {
      const opcode = `${categoria.id}_${info.info.opcode}`;
      ScratchBlocks.Blocks[opcode] = defineDynamicBlock(ScratchBlocks, categoria, info, opcode);
    }
  };
  definir(Object.getOwnPropertyNames(categoria.customFieldTypes)
    .map((tipo) => categoria.customFieldTypes[tipo].scratchBlocksDefinition));
  definir(categoria.menus);
  definir(categoria.blocks);
}

/**
 * Crea el área de bloques dentro de `contenedor` (que tiene que estar en el documento y con
 * tamaño, aunque no se vea) y devuelve las funciones para cargar un .sb3 y elegir objeto.
 * @param {HTMLElement} contenedor
 * @param {{media: string, letra?: {familia: string, url: string}}} opciones media: carpeta
 *   de los iconos de scratch-blocks; letra: fuente con que se ven los bloques.
 */
export async function crearEditor(contenedor, { media, letra }) {
  if (letra) await fijarLetra(letra.familia, letra.url);
  const vm = new VirtualMachine();
  conectarBloques(vm, false);
  ScratchBlocks.ScratchMsgs.setLocale(IDIOMA);

  const workspace = ScratchBlocks.inject(contenedor, {
    ...OPCIONES,
    media,
    colours: blockColors,
    toolbox: '<xml style="display: none"></xml>',
  });

  vm.addListener('EXTENSION_ADDED', definirExtension);
  vm.addListener('BLOCKSINFO_UPDATE', definirExtension);
  // onWorkspaceUpdate de scratch-gui.
  vm.addListener('workspaceUpdate', ({ xml }) => {
    const dom = ScratchBlocks.Xml.textToDom(xml);
    try {
      ScratchBlocks.Xml.clearWorkspaceAndLoadFromXml(dom, workspace);
    } catch (error) {
      console.error('Error al cargar los bloques:', error);
    }
  });
  await vm.setLocale(IDIOMA, mensajesEs);

  return {
    vm,
    workspace,
    ScratchBlocks,
    /** Carga un .sb3 (ArrayBuffer). */
    cargar: (datos) => vm.loadProject(datos),
    /** Escenario y objetos, en el orden de la lista de objetos del editor. */
    objetos() {
      const escenario = vm.runtime.getTargetForStage();
      const objetos = vm.runtime.targets.filter((t) => t.isOriginal && !t.isStage);
      return [escenario, ...objetos].map((t) => ({ id: t.id, nombre: t.isStage ? 'Escenario' : t.sprite.name }));
    },
    /** Muestra en el área de bloques los programas del escenario o de un objeto. */
    seleccionar(id) {
      if (vm.editingTarget?.id === id) vm.emitWorkspaceUpdate();
      else vm.setEditingTarget(id);
    },
  };
}
