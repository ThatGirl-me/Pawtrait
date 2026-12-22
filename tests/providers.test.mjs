import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';

const { extractImage, fetchImage } = await import('../src/providers/request.js');
const { custom } = await import('../src/providers/custom.js');
const { nanogpt } = await import('../src/providers/nanogpt.js');
const { openrouter } = await import('../src/providers/openrouter.js');
const { pollinations } = await import('../src/providers/pollinations.js');

const PNG = 'iVBORw0KGgo=';
const DATA_URL = `data:image/png;base64,${PNG}`;
const REF = 'data:image/png;base64,cmVm';
const REPLY = { data: [{ b64_json: PNG }] };

function mockFetch(t, ...replies) {
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        calls.push({ url, body: init?.body && JSON.parse(init.body), headers: init?.headers });
        const [status, body] = replies[Math.min(calls.length, replies.length) - 1];
        return new Response(typeof body === 'string' || body instanceof Blob ? body : JSON.stringify(body), { status });
    });
    return calls;
}

test('extractImage reads every known reply shape', async () => {
    const message = content => ({ choices: [{ message: { content } }] });
    const shapes = [
        { data: [{ b64_json: PNG }] },
        { images: [{ b64: PNG }] },
        { b64_json: PNG },
        { choices: [{ message: { images: [{ image_url: { url: DATA_URL } }] } }] },
        message(DATA_URL),
        message([{ type: 'text', text: 'here' }, { type: 'image_url', image_url: { url: DATA_URL } }]),
        message([{ inline_data: { mime_type: 'image/png', data: PNG } }]),
        { candidates: [{ content: { parts: [{ text: 'ok' }, { inlineData: { mimeType: 'image/png', data: PNG } }] } }] },
    ];
    for (const shape of shapes) {
        assert.deepEqual(await extractImage(shape, 'X'), { imageData: PNG, mimeType: 'image/png' }, JSON.stringify(shape));
    }
});

test('a refusal in words reaches the user', async () => {
    await assert.rejects(extractImage({ choices: [{ message: { content: 'I cannot draw that' } }] }, 'X'), /It said: I cannot draw that/);
    await assert.rejects(extractImage({}, 'X'), /X returned no image\.$/);
});

test('image links are downloaded without the API key, and a dead link is an error', async (t) => {
    const calls = mockFetch(t, [200, new Blob(['x'], { type: 'image/webp' })], [404, 'gone']);
    assert.equal((await extractImage({ data: [{ url: 'https://cdn.example/a' }] }, 'X')).mimeType, 'image/webp');
    assert.equal(calls[0].headers.Authorization, undefined);
    await assert.rejects(fetchImage('https://cdn.example/a'), /404: gone/);
});

test('custom endpoints get one retry with the other reference field, but only for 400 and 422', async (t) => {
    const request = { model: 'm', prompt: 'p', aspect_ratio: '1:1', imageDataUrl: REF };
    const context = { settings: { api_endpoint: 'https://my.gw/v1/images' }, apiKey: 'k', profile: {} };
    let calls = mockFetch(t, [400, 'bad'], [200, REPLY]);
    await custom.generate(request, context);
    assert.deepEqual(calls[1].body.imageDataUrls, [REF]);
    assert.equal(calls[1].body.imageDataUrl, undefined);
    calls = mockFetch(t, [401, { error: { message: 'bad key' } }]);
    await assert.rejects(custom.generate(request, context), /Custom endpoint error 401: bad key/);
    assert.equal(calls.length, 1);
});

test('NanoGPT retries with one reference only when the limit is not listed', async (t) => {
    const request = { model: 'm', prompt: 'p', aspect_ratio: '1:1', imageDataUrls: [REF, REF] };
    let calls = mockFetch(t, [400, 'too many'], [200, REPLY]);
    await nanogpt.generate(request, { apiKey: 'k', profile: { maxReferenceImages: null } });
    assert.deepEqual(calls.map(call => call.body.input_references.length), [2, 1]);
    calls = mockFetch(t, [400, 'bad prompt']);
    await assert.rejects(nanogpt.generate(request, { apiKey: 'k', profile: { maxReferenceImages: 4 } }), /bad prompt/);
    assert.equal(calls.length, 1);
});

test('OpenRouter sends references in its own format, up to the listed limit', async (t) => {
    const calls = mockFetch(t, [200, REPLY]);
    const request = { model: 'm', prompt: 'p', aspect_ratio: '1:1', imageDataUrls: [REF, REF] };
    await openrouter.generate(request, { apiKey: 'k', profile: { modelId: 'm', maxReferenceImages: 1 } });
    assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/images');
    assert.deepEqual(calls[0].body.input_references, [{ type: 'image_url', image_url: { url: REF } }]);
    assert.match(globalThis.warnings.at(-1), /up to 1 reference/);
    await openrouter.generate(request, { apiKey: 'k', profile: { modelId: 'm', maxReferenceImages: 0 } });
    assert.equal(calls[1].body.input_references, undefined);
    assert.match(globalThis.warnings.at(-1), /does not take reference images/);
});

test('Pollinations retries server errors but not bad requests', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const image = [200, new Blob(['x'], { type: 'image/jpeg' })];
    let calls = mockFetch(t, [503, 'busy'], image);
    const pending = pollinations.generate({ model: 'flux', prompt: 'a?b', aspect_ratio: '2:3' }, { apiKey: 'k' });
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    t.mock.timers.tick(1000);
    assert.equal((await pending).mimeType, 'image/jpeg');
    assert.equal(calls.length, 2);
    assert.match(calls[0].url, /image\/a%3Fb\?model=flux&width=832&height=1216/);
    assert.ok(!calls[0].url.includes('key'));
    calls = mockFetch(t, [400, 'needs 50 words']);
    await assert.rejects(pollinations.generate({ prompt: 'x' }, { apiKey: 'k' }), /400/);
    assert.equal(calls.length, 1);
});
