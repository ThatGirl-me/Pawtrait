// Replaces src/host.js, which only exists inside SillyTavern, with a small stand-in.
import { registerHooks } from 'node:module';

const stub = `
export const extension_settings = { pawtrait: { provider: 'custom' } };
export const getBase64Async = async blob =>
    'data:' + blob.type + ';base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
export const saveSettingsDebounced = () => {};
`;

registerHooks({
    resolve(specifier, context, next) {
        return specifier.endsWith('/host.js')
            ? { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
            : next(specifier, context);
    },
});

globalThis.warnings = [];
globalThis.toastr = { warning: message => globalThis.warnings.push(message) };
globalThis.window = { location: { origin: 'http://localhost' } };
globalThis.$ = () => ({ length: 0, val: () => undefined }); // No page, so the Logs tab has nothing to draw on.
