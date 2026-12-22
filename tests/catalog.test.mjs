import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';

const { extension_settings } = await import('../src/host.js');
const { buildImageRequest } = await import('../src/image-request.js');
const { normalizeAspectRatioValue } = await import('../src/image-options.js');
const { getModelImageSizeOptions, getModelRuntimeProfile, setCachedModels } = await import('../src/model-profile.js');
const { nanogpt } = await import('../src/providers/nanogpt.js');
const { openrouter } = await import('../src/providers/openrouter.js');

// Entries copied from the live lists, shortened.
const both = { input_modalities: ['text', 'image'] };
const values = (...list) => ({ type: 'enum', values: list });
const OPENROUTER = [
    { id: 'gemini', architecture: both, supported_parameters: { resolution: values('512', '1K', '2K', '4K'), aspect_ratio: values('1:1', '16:9', '21:9'), input_references: { type: 'range', min: 0, max: 14 } } },
    { id: 'gpt-image', architecture: both, supported_parameters: { aspect_ratio: values('1:1', '2:3', 'auto') } },
    { id: 'edit', architecture: both, supported_parameters: { aspect_ratio: values('1:1'), input_references: { type: 'range', min: 1, max: 8 } } },
    { id: 'panorama', architecture: both, supported_parameters: { n: { type: 'range', min: 1, max: 1 } } },
    { id: 'vector', architecture: both, supported_parameters: { output_format: values('svg') } },
    { id: 'remove-background', architecture: { input_modalities: ['image'] }, supported_parameters: {} },
];
const NANOGPT = [
    { id: 'hidream', capabilities: { image_to_image: false }, supported_parameters: { resolutions: ['1024x1024', '768x1360', '880x1168', '2048x2048'], max_images: 20 } },
    { id: 'qwen', capabilities: { image_to_image: true }, supported_parameters: { resolutions: ['1024*1024', '1024*1536', 'auto'], max_images: 4, max_input_images: 3 } },
    { id: 'banana', capabilities: { image_to_image: true }, supported_parameters: { resolutions: ['1k', '2k', '4k'], aspect_ratio: ['auto', '1:1', '21:9'], max_input_images: 10 } },
    { id: 'midjourney', capabilities: { image_to_image: true }, supported_parameters: { resolutions: ['1:1', '21:9', '1k'] } },
    { id: 'kling', capabilities: { image_to_image: true }, supported_parameters: { resolutions: ['1k', '2k'] } },
    { id: 'sdxl', capabilities: {}, supported_parameters: { resolutions: ['square_hd', 'portrait_4_3'] } },
    { id: 'text-to-vector', capabilities: {}, supported_parameters: {} },
];

async function send(t, provider, list, model, options) {
    Object.assign(extension_settings.pawtrait, { provider: provider.id, model });
    setCachedModels(provider.parseModels(list));
    let sent;
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        sent = JSON.parse(init.body);
        return new Response(JSON.stringify({ data: [{ b64_json: 'iVBORw0KGgo=' }] }));
    });
    const request = buildImageRequest({ prompt: 'a cat', aspectRatio: '1:1', imageSize: '1K', ...options });
    await provider.generate({ ...request, ...options.extra }, { apiKey: 'k', profile: getModelRuntimeProfile(model) });
    const { model: _, prompt, ...fields } = sent;
    return { ...fields, ...(prompt === 'a cat' ? {} : { prompt }) };
}

test('ratios keep the names providers use', () => {
    for (const ratio of ['21:9', '9:21', '16:10', '10:16', '2.35:1', '19.5:9', '9:19.5', '20:9', '7:5', '1:8']) {
        assert.equal(normalizeAspectRatioValue(ratio), ratio);
    }
});

test('OpenRouter gets only the fields the model lists', async (t) => {
    const run = (model, options) => send(t, openrouter, OPENROUTER, model, options);
    assert.deepEqual(await run('gemini', { aspectRatio: '21:9', imageSize: '4K' }), { resolution: '4K', aspect_ratio: '21:9' });
    assert.deepEqual(await run('gemini', { aspectRatio: '9:16', imageSize: '8K' }), { resolution: '4K', aspect_ratio: '1:1' });
    assert.deepEqual(await run('gpt-image', { aspectRatio: '2:3', imageSize: '4K' }), { aspect_ratio: '2:3' });
    assert.match((await run('panorama', { aspectRatio: '16:9' })).prompt, /Aspect ratio lock: 16:9/);
    await assert.rejects(run('edit', {}), /only works with a reference image/);
    assert.deepEqual(openrouter.parseModels(OPENROUTER).map(model => model.id), ['gemini', 'gpt-image', 'edit', 'panorama']);
});

test('NanoGPT gets sizes and ratios in the spelling and field each model uses', async (t) => {
    const run = (model, options) => send(t, nanogpt, NANOGPT, model, options);
    assert.deepEqual(await run('hidream', { aspectRatio: '1:1' }), { resolution: '1024x1024' });
    assert.deepEqual(await run('hidream', { aspectRatio: '3:4' }), { resolution: '880x1168' });
    assert.deepEqual(await run('hidream', { imageSize: '4K' }), { resolution: '2048x2048' });
    assert.deepEqual(await run('qwen', { aspectRatio: '2:3', imageSize: '1024x1024' }), { resolution: '1024*1536' });
    assert.deepEqual(await run('banana', { aspectRatio: '21:9', imageSize: '2K' }), { resolution: '2k', aspect_ratio: '21:9' });
    assert.deepEqual(await run('midjourney', { aspectRatio: '21:9' }), { resolution: '21:9' });
    assert.deepEqual(await run('sdxl', { aspectRatio: '3:4' }), { resolution: 'portrait_4_3' });
    const kling = await run('kling', { aspectRatio: '16:9', imageSize: '2K' });
    assert.equal(kling.resolution, '2k');
    assert.match(kling.prompt, /16:9/);
    const advanced = await run('sdxl', { extra: { steps: 30, guidance_scale: 5, negative_prompt: 'bad', sampler: 'euler' } });
    assert.deepEqual(advanced, { resolution: 'square_hd', negative_prompt: 'bad', num_inference_steps: 30, guidance_scale: 5 });
    assert.ok(!nanogpt.parseModels(NANOGPT).some(model => model.id === 'text-to-vector'));
});

test('limits and controls come from the list, and only sizes of the chosen shape are offered', () => {
    extension_settings.pawtrait.provider = 'nano-gpt';
    setCachedModels(nanogpt.parseModels(NANOGPT));
    assert.equal(getModelRuntimeProfile('qwen').maxReferenceImages, 3);
    assert.equal(getModelRuntimeProfile('hidream').supportsImageInput, false);
    assert.deepEqual(getModelImageSizeOptions(getModelRuntimeProfile('hidream'), '1:1'), ['1024x1024', '2048x2048']);
    extension_settings.pawtrait.provider = 'openrouter';
    setCachedModels(openrouter.parseModels(OPENROUTER));
    assert.equal(getModelRuntimeProfile('gemini').supportsNegativePrompt, false);
});

test('saved ratio and size survive until the model list arrives', () => {
    Object.assign(extension_settings.pawtrait, { provider: 'nano-gpt', model: 'banana' });
    setCachedModels([]);
    const request = buildImageRequest({ prompt: 'p', aspectRatio: '9:21', imageSize: '2K' });
    assert.equal(request.aspect_ratio, '9:21');
    assert.equal(request.image_size, '2K');
});
