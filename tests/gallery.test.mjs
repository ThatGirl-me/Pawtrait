import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';

const { extension_settings } = await import('../src/host.js');
const { addToGallery, getPreviousImage, moveGalleryToFiles } = await import('../src/gallery.js');

const settings = extension_settings.pawtrait;
const image = text => `iVBORw0KGgo${Buffer.from(`${text}!`).toString('base64')}`;
const oldItem = n => ({ imageData: image(`old ${n}`), prompt: `p${n}`, timestamp: n, messageId: null, source: 'message' });
let files;

beforeEach(() => {
    files = new Map();
    settings.gallery = [];
    globalThis.saveFile = async (data, folder, name, extension) => {
        const url = `/user/images/${folder}/${name}.${extension}`;
        files.set(url, Buffer.from(data, 'base64'));
        return url;
    };
    globalThis.fetch = async (url, init) => {
        if (url === '/api/images/delete') {
            const found = files.delete(JSON.parse(init.body).path);
            return new Response('', { status: found ? 200 : 404 });
        }
        return files.has(url) ? new Response(files.get(url)) : new Response('', { status: 404 });
    };
});

test('old gallery images become files with the same content, once', async () => {
    settings.gallery = [oldItem(1), oldItem(2)];
    await moveGalleryToFiles();
    assert.ok(settings.gallery.every(item => item.url && !('imageData' in item)));
    assert.deepEqual(files.get(settings.gallery[1].url), Buffer.from(image('old 2'), 'base64'));
    assert.deepEqual(settings.gallery.map(item => item.prompt), ['p1', 'p2']);

    // Settings from before the move come back, for example from another open tab.
    settings.gallery = [oldItem(1), oldItem(2)];
    await moveGalleryToFiles();
    assert.equal(files.size, 2);
});

test('an image stays in settings when its file cannot be saved or is cut short', async () => {
    const save = globalThis.saveFile;
    settings.gallery = [oldItem(1), oldItem(2), oldItem(3)];
    globalThis.saveFile = async (data, folder, name, extension) => {
        if (name.startsWith('1_')) throw new Error('disk full');
        return save(name.startsWith('2_') ? data.slice(0, 12) : data, folder, name, extension);
    };
    await moveGalleryToFiles();
    assert.deepEqual(settings.gallery.map(item => item.imageData ?? null), [image('old 1'), image('old 2'), null]);
    assert.match(globalThis.warnings.at(-1), /2 gallery images could not be saved/);
});

test('an image deleted while it is being saved leaves no file', async () => {
    const save = globalThis.saveFile;
    settings.gallery = [oldItem(1)];
    globalThis.saveFile = async (...args) => {
        settings.gallery = [];
        return save(...args);
    };
    await moveGalleryToFiles();
    assert.equal(files.size, 0);
});

test('new images are files, the newest is the previous image, and 50 are listed', async () => {
    for (let n = 0; n < 51; n++) await addToGallery(image(`new ${n}`), `prompt ${n}`);
    assert.equal(settings.gallery.length, 50);
    assert.equal(settings.gallery[0].prompt, 'prompt 50');
    assert.ok(settings.gallery.every(item => item.url));
    assert.equal(await getPreviousImage(), `data:image/png;base64,${Buffer.from(image('new 50'), 'base64').toString('base64')}`);

    files.clear();
    assert.equal(await getPreviousImage(), null);
    assert.match(globalThis.warnings.at(-1), /previous image file is missing/);
});

test('a long prompt is saved whole', async () => {
    const prompt = 'A cat on a windowsill. '.repeat(150);
    await addToGallery(image('long'), prompt, { source: 'studio', describes: ['Miso'] });
    const { prompt: saved, describes, source } = settings.gallery[0];
    assert.deepEqual({ saved, describes, source }, { saved: prompt, describes: ['Miso'], source: 'studio' });
});
