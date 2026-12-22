// Run with: node --test "tests/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';

const { buildNovelAIRequest, novelai, splitCharacterPrompts, getNovelAIPromptFacts } = await import('../src/providers/novelai.js');

const size = { width: 832, height: 1216 };
const build = (extra = {}) => buildNovelAIRequest({ model: 'nai-diffusion-4-5-full', prompt: '1girl, forest | girl, red hair', ...extra }, size);

test('V4+ splits | into separate character prompts', () => {
    const body = build({ negative_prompt: 'lowres' });
    assert.equal(body.input, '1girl, forest');
    assert.equal(body.parameters.v4_prompt.caption.base_caption, '1girl, forest');
    assert.deepEqual(body.parameters.v4_prompt.caption.char_captions.map(c => c.char_caption), ['girl, red hair']);
    assert.equal(body.parameters.v4_negative_prompt.caption.base_caption, 'lowres');
    assert.equal(body.parameters.v4_negative_prompt.caption.char_captions.length, 1);
});

test('V3 keeps | because it means prompt mixing there', () => {
    const body = build({ model: 'nai-diffusion-3', sampler: 'ddim' });
    assert.equal(body.input, '1girl, forest | girl, red hair');
    assert.equal(body.parameters.v4_prompt, undefined);
    assert.equal(body.parameters.sampler, 'ddim_v3');
});

test('character limits differ by model', () => {
    const prompt = `base${' | girl'.repeat(7)}`;
    assert.throws(() => splitCharacterPrompts('nai-diffusion-4-5-full', prompt), /up to 6/);
    assert.equal(splitCharacterPrompts('nai-diffusion-5-full', prompt).characters.length, 7);
});

test('studio settings reach the request', () => {
    const { parameters } = build({ steps: 150, guidance_scale: 6.5, seed: 0, sampler: 'dpmpp_2m' });
    assert.equal(parameters.steps, 50);
    assert.equal(parameters.scale, 6.5);
    assert.equal(parameters.seed, 0);
    assert.equal(parameters.sampler, 'k_dpmpp_2m');
    assert.deepEqual([parameters.width, parameters.height], [832, 1216]);
});

test('defaults: V5 params version, random seed, unsupported sampler, negative prompt', () => {
    const { parameters } = build({ model: 'nai-diffusion-5-full', sampler: 'dpm_2' });
    assert.equal(parameters.params_version, 4);
    assert.equal(parameters.sampler, 'k_euler_ancestral');
    assert.ok(Number.isInteger(parameters.seed) && parameters.seed >= 0);
    assert.equal(parameters.negative_prompt, getNovelAIPromptFacts('nai-diffusion-5-full').negative);
    assert.equal(build({ negative_prompt: '' }).parameters.negative_prompt, '');
});

test('response parsing and errors', async (t) => {
    let call;
    const reply = (status, body) => t.mock.method(globalThis, 'fetch', async (...args) => { call = args; return new Response(body, { status }); });
    const generate = () => novelai.generate({ model: 'nai-diffusion-4-5-full', prompt: '1girl' }, { apiKey: 'pst-x' });
    reply(201, JSON.stringify({ images: [{ image: 'iVBORw0', index: 0, seed: 77 }] }));
    assert.deepEqual(await generate(), { imageData: 'iVBORw0', mimeType: 'image/png', seed: 77 });
    assert.equal(call[1].headers.Accept, 'application/json');
    assert.equal(call[1].headers.Authorization, 'Bearer pst-x');
    reply(401, '{"statusCode":401,"message":"Unauthorized"}');
    await assert.rejects(generate(), /401: Unauthorized\. The Persistent API Token/);
    reply(502, 'Bad gateway');
    await assert.rejects(generate(), /502: Bad gateway/);
});
