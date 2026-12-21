/**
 * Direct NovelAI image generation.
 * Request shape follows NovelAI's own spec: https://image.novelai.net/docs/openapi.json
 */

import { getOneMegapixelDimensions } from '../image-options.js';
import { getReferences, postJson } from './request.js';

const NOVELAI_IMAGE_URL = 'https://image.novelai.net/ai/generate-image';

// NovelAI has no public endpoint that lists image models.
const NOVELAI_MODELS = [
    { id: 'nai-diffusion-5-full', name: 'NAI Diffusion V5 Full' },
    { id: 'nai-diffusion-5-curated', name: 'NAI Diffusion V5 Curated' },
    { id: 'nai-diffusion-4-5-full', name: 'NAI Diffusion V4.5 Full' },
    { id: 'nai-diffusion-4-5-curated', name: 'NAI Diffusion V4.5 Curated' },
    { id: 'nai-diffusion-4-full', name: 'NAI Diffusion V4 Full' },
    { id: 'nai-diffusion-4-curated-preview', name: 'NAI Diffusion V4 Curated' },
    { id: 'nai-diffusion-3', name: 'NAI Diffusion Anime V3' },
    { id: 'nai-diffusion-furry-3', name: 'NAI Diffusion Furry V3' },
];

// Used only when the caller has no negative prompt field (message button, quick generate, /pawtrait).
export const NOVELAI_DEFAULT_NEGATIVE = 'lowres, bad hands, bad anatomy, artistic error, worst quality, bad quality, very displeasing, jpeg artifacts';

const DEFAULT_SAMPLER = 'k_euler_ancestral';
const SAMPLERS = new Set([
    DEFAULT_SAMPLER,
    'k_euler',
    'k_dpmpp_2s_ancestral',
    'k_dpmpp_2m_sde',
    'k_dpmpp_2m',
    'k_dpmpp_sde',
]);
const MAX_STEPS = 50;
const MAX_SEED = 4294967295;

export function isNovelAIV5(model) {
    return /^nai-diffusion-5-/.test(model);
}

function usesCharacterPrompts(model) {
    return /^nai-diffusion-[45]-/.test(model);
}

/**
 * Split "base | character | character" the way NovelAI's own site does.
 * V3 treats | as prompt mixing, so its prompt must stay whole.
 */
export function splitCharacterPrompts(model, prompt) {
    if (!usesCharacterPrompts(model)) return { base: prompt, characters: [] };

    const [base, ...rest] = prompt.split('|').map(part => part.trim());
    const characters = rest.filter(Boolean);
    const limit = isNovelAIV5(model) ? 22 : 6;
    if (characters.length > limit) {
        throw new Error(`This NovelAI model supports up to ${limit} characters, but the prompt has ${characters.length}.`);
    }
    return { base, characters };
}

function toNovelAISampler(sampler, model) {
    if (sampler === 'ddim' && !usesCharacterPrompts(model)) return 'ddim_v3';
    const candidate = `k_${sampler || ''}`;
    return SAMPLERS.has(candidate) ? candidate : DEFAULT_SAMPLER;
}

function toCondition(base, characters) {
    return {
        caption: {
            base_caption: base,
            char_captions: characters.map(text => ({ char_caption: text, centers: [{ x: 0.5, y: 0.5 }] })),
        },
        use_coords: false,
        use_order: true,
    };
}

/**
 * @param {object} request Pawtrait's shared image request body
 * @param {{width: number, height: number}} dimensions
 */
export function buildNovelAIRequest(request, { width, height }) {
    const { model } = request;
    const prompt = String(request.prompt || '');
    const negative = request.negative_prompt ?? NOVELAI_DEFAULT_NEGATIVE;
    const { base, characters } = splitCharacterPrompts(model, prompt);
    const steps = Math.min(MAX_STEPS, Math.max(1, Number(request.steps) || 28));

    const parameters = {
        params_version: isNovelAIV5(model) ? 4 : 3,
        width,
        height,
        steps,
        scale: Number(request.guidance_scale) || 5,
        sampler: toNovelAISampler(request.sampler, model),
        noise_schedule: 'karras',
        seed: request.seed >= 0 ? Math.min(MAX_SEED, Math.floor(request.seed)) : Math.floor(Math.random() * MAX_SEED),
        n_samples: 1,
        ucPreset: 0,
        qualityToggle: false,
        prefer_brownian: true,
        deliberate_euler_ancestral_bug: false,
        negative_prompt: negative,
    };

    if (usesCharacterPrompts(model)) {
        parameters.v4_prompt = toCondition(base, characters);
        parameters.v4_negative_prompt = toCondition(negative, characters.map(() => ''));
    }

    return { action: 'generate', input: base, model, parameters };
}

const ERROR_HINTS = {
    401: 'The Persistent API Token was rejected. Copy it again from NovelAI: User Settings > Account.',
    402: 'An active NovelAI subscription or more Anlas is needed.',
    429: 'NovelAI is still working on another generation, or you are sending too many. Wait a moment and try again.',
};

export const novelai = {
    id: 'novelai',
    name: 'NovelAI',
    staticModels: NOVELAI_MODELS,
    defaultModel: 'nai-diffusion-4-5-full', // V5 has a usage limit even on Opus.
    modelsTestUrl: 'https://image.novelai.net/user/subscription',
    chatModelsUrl: 'https://text.novelai.net/oa/v1/models',
    chatUrl: 'https://text.novelai.net/oa/v1/chat/completions',
    defaultApiEndpoint: NOVELAI_IMAGE_URL,

    /** Sends exactly one request. NovelAI asks that every generation be started by a person, so never retry here. */
    async generate(request, { apiKey }) {
        if (getReferences(request).length > 0) {
            toastr.warning('Reference images are not supported for NovelAI yet, so they were left out.', 'Pawtrait');
        }

        const body = buildNovelAIRequest(request, getOneMegapixelDimensions(request.aspect_ratio));
        let result;
        try {
            // Without this Accept header the API answers with a ZIP file.
            result = await postJson(NOVELAI_IMAGE_URL, body, { label: this.name, apiKey, headers: { 'Accept': 'application/json' } });
        } catch (error) {
            const hint = ERROR_HINTS[error.status];
            throw hint ? new Error(`${error.message}. ${hint}`) : error;
        }

        const image = result.images?.[0];
        if (!image?.image) throw new Error('NovelAI returned no image.');
        return { imageData: image.image, mimeType: 'image/png', seed: image.seed ?? body.parameters.seed };
    },
};
