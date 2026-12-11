/**
 * Área de bloques de EchidnaML 1.6.2 sin el resto del editor: carga un .sb3 en scratch-vm y
 * muestra los programas de cada objeto con scratch-blocks, como lo hace scratch-gui
 * (src/containers/blocks.jsx), con el tema por defecto y en español.
 */
import {
  VirtualMachine, ScratchBlocks as SB, conectarBloques, defineDynamicBlock, blockColors, mensajesEs,
} from '../../vendor/bloques-echidnaml.js';

const IDIOMA = 'es';

// Opciones de scratch-gui (blocks.jsx, defaultProps) que afectan al dibujo de los bloques.
const OPCIONES = {
  zoom: { controls: false, wheel: false, startScale: 0.675 },
  grid: { spacing: 40, length: 2, colour: '#ddd' },
  comments: true,
  collapse: false,
  sounds: false,
  readOnly: false,
  scrollbars: true,
};

/** Define en scratch-blocks los bloques y menús de una extensión (handleExtensionAdded de scratch-gui). */
function definirExtension(ScratchBlocks, categoria) {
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
  definir(categoria.menus);
  definir(categoria.blocks);
}

/**
 * Crea el área de bloques dentro de `contenedor` (que tiene que estar en el documento y con
 * tamaño, aunque no se vea) y devuelve las funciones para cargar un .sb3 y elegir objeto.
 */
export function crearEditor(contenedor, { media }) {
  const vm = new VirtualMachine();
  const ScratchBlocks = conectarBloques(vm, false);
  ScratchBlocks.ScratchMsgs.setLocale(IDIOMA);

  const workspace = ScratchBlocks.inject(contenedor, {
    ...OPCIONES,
    media,
    colours: blockColors,
    toolbox: '<xml style="display: none"></xml>',
  });

  vm.addListener('EXTENSION_ADDED', (categoria) => definirExtension(ScratchBlocks, categoria));
  vm.addListener('BLOCKSINFO_UPDATE', (categoria) => definirExtension(ScratchBlocks, categoria));
  vm.addListener('workspaceUpdate', ({ xml }) => {
    const dom = ScratchBlocks.Xml.textToDom(xml);
    ScratchBlocks.Xml.clearWorkspaceAndLoadFromXml(dom, workspace);
  });

  let preparado = null;
  const preparar = () => {
    preparado ??= vm.setLocale(IDIOMA, mensajesEs);
    return preparado;
  };

  return {
    vm,
    ScratchBlocks,
    workspace,
    /** Carga un .sb3 (ArrayBuffer). */
    async cargar(datos) {
      await preparar();
      await vm.loadProject(datos);
    },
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
