import { toGeminiAspectRatio } from '../image-options.js';
import { addRuntimeLog } from '../logs.js';
import { isGeminiTieredImageModel } from '../model-profile.js';
import {
    addAspectRatioDirective,
    buildChatImageBody,
    extractImage,
    getLimitedReferences,
    getReferences,
    postJson,
} from './request.js';

const ROUTER_PATTERN = /\/auto|\/free|router/;
const IMAGE_MODEL_PATTERN = /dall-e|gpt-image|flux|stable-diffusion|sdxl|midjourney|ideogram|recraft|playground|kandinsky|imagen|riverflow|gemini.*image/;
const REFERENCE_PATTERN = /gpt-image|flux.*(kontext|redux|canny|depth|flex)|gemini.*image|img2img|image-to-image|riverflow/;

const getHeaders = () => ({
    'HTTP-Referer': window.location.origin,
    'X-Title': 'SillyTavern Pawtrait',
});

async function generateWithChat(request, { label, apiKey, profile, chatUrl }) {
    const aspectRatio = toGeminiAspectRatio(request.aspect_ratio);
    const imageConfig = profile.family === 'openai-image' || profile.prefersDimensionSize
        ? { size: request.size }
        : { aspect_ratio: aspectRatio };
    if (isGeminiTieredImageModel(request.model)) imageConfig.image_size = request.image_size || '1K';

    const prompt = addAspectRatioDirective(request.prompt, aspectRatio);
    const result = await postJson(chatUrl, {
        ...buildChatImageBody(request.model, prompt, getLimitedReferences(request, profile)),
        image_config: imageConfig,
    }, { label, apiKey, headers: getHeaders() });
    return extractImage(result, label);
}

async function generateWithResponses(request, { label, apiKey, profile }) {
    const prompt = addAspectRatioDirective(request.prompt, toGeminiAspectRatio(request.aspect_ratio));
    const result = await postJson('https://openrouter.ai/api/v1/responses', {
        model: request.model,
        input: [{
            role: 'user',
            content: [
                { type: 'input_text', text: prompt },
                ...getLimitedReferences(request, profile).map(url => ({ type: 'input_image', detail: 'high', image_url: url })),
            ],
        }],
        modalities: ['image', 'text'],
        stream: false,
        image_config: { size: request.size },
    }, { label, apiKey, headers: getHeaders() });

    const image = result.output?.find(item => item?.type === 'image_generation_call' && item.result)?.result;
    return extractImage(image ? { b64_json: image } : result, label);
}

/** OpenAI-style models handle reference images better through the Responses API. */
function prefersResponsesApi(request, profile) {
    return getReferences(request).length > 0
        && profile.supportsImageInput
        && (profile.family === 'openai-image' || profile.supportedParameters.includes('input_image'));
}

export const openrouter = {
    id: 'openrouter',
    name: 'OpenRouter',
    modelsUrl: 'https://openrouter.ai/api/v1/models',
    modelsTestUrl: 'https://openrouter.ai/api/v1/models',
    chatUrl: 'https://openrouter.ai/api/v1/chat/completions',
    defaultApiEndpoint: 'https://openrouter.ai/api/v1/chat/completions',
    listsModelsWithoutKey: true,

    parseModels(models) {
        return models
            .filter(model => {
                const id = String(model.id || model.name || '').toLowerCase();
                const output = model.architecture?.output_modalities || model.output_modalities || [];
                return !ROUTER_PATTERN.test(id) && (output.includes('image') || IMAGE_MODEL_PATTERN.test(id));
            })
            .map(model => {
                const id = String(model.id || model.name || '').toLowerCase();
                const input = model.architecture?.input_modalities || model.input_modalities || [];
                return { ...model, _supportsImageInput: input.includes('image') || REFERENCE_PATTERN.test(id) };
            });
    },

    async generate(request, { apiKey, profile }) {
        const options = { label: this.name, apiKey, profile, chatUrl: this.chatUrl };
        if (prefersResponsesApi(request, profile)) {
            try {
                return await generateWithResponses(request, options);
            } catch (error) {
                addRuntimeLog('warn', 'OpenRouter Responses failed, trying chat instead', { error });
            }
        }
        return generateWithChat(request, options);
    },
};
