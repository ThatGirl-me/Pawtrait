import './setup.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { extension_settings } = await import('../src/host.js');
const { ensureSettings } = await import('../src/settings.js');
const { getPromptFormat } = await import('../src/model-profile.js');
const {
    buildEnhanceRequest,
    buildNegativeRequest,
    buildSummarizeRequest,
    builtInPrompts,
    cleanPromptAnswer,
    fitDescriptions,
    readEnhanceAnswer,
    savePromptTemplate,
} = await import('../src/prompts.js');

function use(settings) {
    extension_settings.pawtrait = { provider: 'custom', ...settings };
    return ensureSettings();
}

const NO_PLACEHOLDER = /\{\{[A-Z_#/]|undefined/;
const context = { people: ['Miso: orange cat'], style: 'Watercolor.', artists: '' };

test('each image model gets the kind of prompt it reads', () => {
    const expected = {
        'gpt-image-2': 'natural',
        'google/gemini-3.1-flash-image': 'natural',
        'black-forest-labs/flux.2-pro': 'natural',
        hidream: 'natural',
        'qwen-image': 'natural',
        'stable-diffusion-3.5-large': 'natural',
        'my-own-model': 'natural',
        '': 'natural',
        'stable-diffusion-xl-base-1.0': 'tags',
        'animagine-xl-4.0': 'tags',
        'noobai-XL-1.1': 'tags',
        'pony-diffusion-v6': 'tags',
        'nai-diffusion-5-full': 'nai',
        'nai-diffusion-3': 'nai',
    };
    for (const [model, format] of Object.entries(expected)) {
        use({ model });
        assert.equal(getPromptFormat(), format, model);
        for (const length of ['concise', 'detailed']) {
            use({ model, studio_enhance_length: length });
            for (const { system, user } of [
                buildSummarizeRequest('She waves.', [{ name: 'Miso', description: 'orange cat' }], 'Robin'),
                buildEnhanceRequest('a cat', context),
                buildNegativeRequest('a cat'),
            ]) {
                assert.doesNotMatch(system + user, NO_PLACEHOLDER, model);
            }
        }
    }
    use({ model: 'my-own-model', prompt_format: 'tags' });
    assert.equal(getPromptFormat(), 'tags');
});

test('NovelAI rules follow the model version', () => {
    const getSystem = model => { use({ model }); return buildEnhanceRequest('a cat', context).system; };
    assert.match(getSystem('nai-diffusion-5-full'), /"very aesthetic, masterpiece, no text"[\s\S]*source#hug/);
    assert.match(getSystem('nai-diffusion-4-5-full'), /"location, very aesthetic, masterpiece, no text"/);
    const v3 = getSystem('nai-diffusion-3');
    assert.match(v3, /without the \| sign/);
    assert.doesNotMatch(v3, /source#|::|Text:/);
});

test('Summarize: names, newest text and special characters survive', () => {
    use({ model: 'gpt-image-2' });
    const { system, user } = buildSummarizeRequest(`OLD${'x'.repeat(7000)}NEW`, [
        { name: 'Miso', description: '{{char}} costs $& and likes {{user}}' },
        { name: 'Bram', description: '', mustAppear: true },
    ], 'Robin');
    assert.match(system, /Miso: Miso costs \$& and likes Robin/);
    assert.match(system, /\[must appear\] Bram: no description/);
    assert.match(user, /NEW\n<\/scene>$/);
    assert.doesNotMatch(user, /OLD/);
});

test('Enhance: the characters block goes when nobody is chosen', () => {
    use({ model: 'gpt-image-2' });
    assert.match(buildEnhanceRequest('a cat', context).system, /<characters>\nMiso: orange cat/);
    assert.doesNotMatch(buildEnhanceRequest('a cat', { ...context, people: [] }).system, /<characters>|These characters/);
});

test('the user\'s own instructions are kept, and learn the format', () => {
    use({ model: 'gpt-image-2', studio_enhance_system_prompt: 'Be brief. {{CHARACTERS}}' });
    const { system, user } = buildEnhanceRequest('a cat', context);
    assert.equal(system, 'Be brief. Miso: orange cat');
    assert.match(user, /clear English sentences/);

    const settings = use({ model: 'x' });
    savePromptTemplate('studio_enhance_system_prompt', 'Mine');
    assert.equal(settings.studio_enhance_system_prompt, 'Mine');
    savePromptTemplate('studio_enhance_system_prompt', builtInPrompts.studio_enhance_system_prompt);
    assert.equal(settings.studio_enhance_system_prompt, '');
});

test('old built-in values are replaced once, changed ones never', () => {
    const oldNegativeRule = 'You are an image prompt generator for AI art. The user will give you a brief description of what they want to see. Your job is to expand it into a detailed image generation prompt.\n{{#if CHARACTERS}}\nCHARACTER APPEARANCES (COPY THESE EXACTLY — do not paraphrase, omit, or simplify details):\n{{CHARACTERS}}\n{{/if}}\nRULES:\n- Output ONLY the final image prompt, no commentary or explanation.\n- CRITICAL: Every physical trait listed in the character appearance MUST appear in the output. Do not drop details to save space. Hair, eyes, mouth, clothing, accessories, body features — include ALL of them.\n- Describe the character\'s appearance first, then the scene/environment.\n- After the character block, add composition, lighting, mood, and environment details (1-2 sentences).\n- Do not invent or change any character details. If it says "all-black pupil-less eyes," do not write "half-lidded eyes."\n- Do not add characters that weren\'t mentioned or provided.';
    const settings = use({
        studio_enhance_system_prompt: oldNegativeRule,
        summarizer_system_prompt_template: 'My own words',
        system_instruction: 'Detailed illustration, high quality.',
        studio_style_prefix: 'Oil painting',
        max_prompt_length: 1000,
        studio_max_prompt_length: 1500,
    });
    assert.equal(settings.studio_enhance_system_prompt, '');
    assert.equal(settings.summarizer_system_prompt_template, 'My own words');
    assert.equal(settings.system_instruction, 'Detailed illustration.');
    assert.equal(settings.studio_style_prefix, 'Oil painting');
    assert.equal(settings.max_prompt_length, 3000);
    assert.equal(settings.studio_max_prompt_length, 1500);

    settings.max_prompt_length = 1000;
    assert.equal(ensureSettings().max_prompt_length, 1000);
});

test('answers are cleaned', () => {
    assert.equal(cleanPromptAnswer('<think>hm</think>\n```\n**Prompt:** A cat.\n```'), 'A cat.');
    assert.equal(cleanPromptAnswer('"A cat."'), 'A cat.');
    assert.equal(cleanPromptAnswer('"Hi" says a cat with a sign "Bye"'), '"Hi" says a cat with a sign "Bye"');
    assert.deepEqual(readEnhanceAnswer('Sure!\n```json\n{"prompt": "1girl | girl", "negative_prompt": "lowres"}\n```'), { prompt: '1girl | girl', negative: 'lowres' });
    assert.deepEqual(readEnhanceAnswer('1girl, {red scarf}'), { prompt: '1girl, {red scarf}', negative: '' });
    assert.throws(() => readEnhanceAnswer('{"prompt": "1girl, long'), /incomplete/);
});

test('descriptions share the room that is left', () => {
    const long = 'Bram: tall. '.repeat(100);
    const { descriptions, isCut } = fitDescriptions([long, 'Miso: orange cat'], 300);
    assert.equal(isCut, true);
    assert.equal(descriptions[1], 'Miso: orange cat');
    assert.ok(descriptions.join('\n').length <= 300);
    assert.match(descriptions[0], /tall\.$/);
    assert.deepEqual(fitDescriptions(['a: b'], 100), { descriptions: ['a: b'], isCut: false });
    assert.deepEqual(fitDescriptions(['a: b'], -5).descriptions, []);
});
