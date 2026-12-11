/**
 * Piezas de EchidnaML que dibujan los bloques: scratch-vm de Echidna, scratch-blocks y lo
 * que los une en scratch-gui. scripts/preparar-echidnaml.mjs lo junta en vendor/bloques-echidnaml.js.
 */
import VirtualMachine from 'scratch-vm/src/index.js';
import ScratchBlocks from 'scratch-blocks';
import conectarBloques from 'echidnaml-gui/blocks.js';
import defineDynamicBlock from 'echidnaml-gui/define-dynamic-block.js';
import { blockColors } from 'echidnaml-gui/themes/default/index.js';
import mensajesEs from 'echidnaml-mensajes-es';

export { VirtualMachine, ScratchBlocks, conectarBloques, defineDynamicBlock, blockColors, mensajesEs };
