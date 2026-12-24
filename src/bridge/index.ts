/** Entry of bridge.js. Runs in the page's own world, before any script of the page. */
import { installBridge } from './bridge';

/**
 * The names of our elements. A script that registered one of them would be given each element of
 * that name as it is created, and through ElementInternals its closed shadow root.
 */
const OWN_ELEMENTS = ['tce-bar', 'tce-message', 'tce-toast'];

for (const name of OWN_ELEMENTS) {
  customElements.define(name, class extends HTMLElement { static disabledFeatures = ['internals']; });
}
installBridge(document);
