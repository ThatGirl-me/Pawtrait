/**
 * Checks Pawtrait against today's public model lists from OpenRouter and NanoGPT. Needs internet, but no key.
 *
 *   node --test tests/live/model-lists.mjs
 *
 * Builds requests for every model without sending them, and fails if one contains a value the model does not list.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import '../setup.mjs';

const { extension_settings } = await import('../../src/host.js');
const { buildImageRequest } = await import('../../src/image-request.js');
const { getModelRuntimeProfile, setCachedModels } = await import('../../src/model-profile.js');
const { nanogpt } = await import('../../src/providers/nanogpt.js');
const { openrouter } = await import('../../src/providers/openrouter.js');
const { getModelList } = await import('../../src/providers/request.js');

const REFERENCE = 'data:image/png;base64,iVBORw0KGgo=';
const toList = field => (Array.isArray(field) ? field : field?.type === 'enum' ? field.values : []);

const CASES = [];
for (const aspectRatio of ['1:1', '16:9', '2:3', '21:9']) {
    for (const imageSize of ['1K', '4K', '1536x1024']) {
        for (const count of [0, 3]) CASES.push({ prompt: 'x', aspectRatio, imageSize, references: Array(count).fill(REFERENCE) });
    }
}

for (const provider of [openrouter, nanogpt]) {
    test(`${provider.name}: every request uses only values the model lists`, async (t) => {
        const models = provider.parseModels(await getModelList(provider.modelsUrl, { label: provider.name }));
        assert.ok(models.length >= 20, `Only ${models.length} usable models. The list format may have changed.`);
        const described = models.filter(({ _catalog }) => _catalog.aspectRatios.length > 0).length;
        assert.ok(described > models.length / 2, `Ratios found for only ${described} of ${models.length} models.`);

        setCachedModels(models);
        let body;
        t.mock.method(globalThis, 'fetch', async (_url, init) => {
            body = JSON.parse(init.body);
            return new Response(JSON.stringify({ data: [{ b64_json: 'iVBORw0KGgo=' }] }));
        });

        const wrong = new Set();
        for (const model of models) {
            Object.assign(extension_settings.pawtrait, { provider: provider.id, model: model.id });
            const { resolution, resolutions, aspect_ratio: ratios } = model.supported_parameters || {};
            const { minReferences, maxReferences } = model._catalog;
            for (const options of CASES) {
                if (options.references.length < minReferences) continue;
                await provider.generate(buildImageRequest(options), { apiKey: 'none', profile: getModelRuntimeProfile(model.id) });
                const valid = (!body.resolution || toList(resolutions || resolution).includes(body.resolution))
                    && (!body.aspect_ratio || toList(ratios).includes(body.aspect_ratio))
                    && (body.input_references?.length || 0) <= (maxReferences ?? Infinity);
                if (!valid) wrong.add(`${model.id}: ${body.resolution} ${body.aspect_ratio} ${body.input_references?.length}`);
            }
        }
        assert.deepEqual([...wrong], []);
        t.diagnostic(`${models.length} models checked`);
    });
}
