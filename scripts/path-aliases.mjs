import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const layers = ['sim', 'content', 'render', 'audio', 'platform', 'app', 'ui'];

/** @param {string} rootDir */
export function createPathAliases(rootDir) {
  return Object.fromEntries(layers.map(layer => [`@${layer}`, resolve(rootDir, 'src', layer)]));
}

export const pathAliases = createPathAliases(fileURLToPath(new URL('../', import.meta.url)));
export default pathAliases;
