import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';

const { extractImage, fetchImage } = await import('../src/providers/request.js');
const { nanogpt } = await import('../src/providers/nanogpt.js');
const { openrouter } = await import('../src/providers/openrouter.js');
const { pollinations } = await import('../src/providers/pollinations.js');

const PNG = 'iVBORw0KGgo=';
const DATA_URL = `data:image/png;base64,${PNG}`;
const REF = 'data:image/png;base64,cmVm';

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

test('NanoGPT retries once with the other reference field, but only for 400 and 422', async (t) => {
    const request = { model: 'm', prompt: 'p', imageDataUrl: REF };
    const context = { settings: {}, apiKey: 'k', profile: {} };
    let calls = mockFetch(t, [400, 'bad'], [200, { data: [{ b64_json: PNG }] }]);
    await nanogpt.generate(request, context);
    assert.deepEqual(calls[1].body.imageDataUrls, [REF]);
    assert.equal(calls[1].body.imageDataUrl, undefined);
    calls = mockFetch(t, [401, { error: { message: 'bad key' } }]);
    await assert.rejects(nanogpt.generate(request, context), /NanoGPT error 401: bad key/);
    assert.equal(calls.length, 1);
});

test('OpenRouter falls back to chat when the Responses API fails, and limits references', async (t) => {
    const calls = mockFetch(t, [500, 'down'], [200, { b64_json: PNG }]);
    const profile = { modelId: 'm', family: 'openai-image', supportsImageInput: true, supportedParameters: [], maxReferenceImages: 1 };
    await openrouter.generate({ model: 'm', prompt: 'p', size: '1x1', aspect_ratio: '1:1', imageDataUrls: [REF, REF] }, { apiKey: 'k', profile });
    assert.deepEqual(calls.map(call => call.url.split('/v1/')[1]), ['responses', 'chat/completions']);
    assert.equal(calls[1].body.messages[0].content.length, 2);
    assert.match(globalThis.warnings.at(-1), /up to 1 reference/);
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
