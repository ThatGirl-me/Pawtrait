import { getBestDimensionSizeForAspectRatio, toGeminiAspectRatio } from '../image-options.js';
import { isGeminiTieredImageModel, isNaiModel } from '../model-profile.js';
import {
    addAspectRatioDirective,
    buildChatImageBody,
    extractImage,
    getLimitedReferences,
    postJson,
} from './request.js';

const IMAGE_MODEL_PATTERN = /-image|diffusion|dall-e|flux|midjourney|ideogram|recraft|^veo-.*generate/;
const REFERENCE_PATTERN = /gpt-image|flux.*kontext|kontext.*flux|gemini.*image|image.*gemini/;

/** Gemini models use Google's own request format. */
async function generateWithGemini(request, { label, apiKey, profile }) {
    const aspectRatio = toGeminiAspectRatio(request.aspect_ratio);
    const references = getLimitedReferences(request, profile);
    const images = references.map(toInlineDataPart).filter(Boolean);
    if (images.length < references.length) {
        toastr.warning(`Skipped ${references.length - images.length} invalid reference image(s) for ${request.model}.`, 'Pawtrait');
    }

    const imageConfig = { aspectRatio };
    if (isGeminiTieredImageModel(request.model)) imageConfig.imageSize = request.image_size || '1K';

    const result = await postJson(`https://api.linkapi.ai/v1beta/models/${request.model}:generateContent`, {
        // For image editing, the reference images go before the text.
        contents: [{ role: 'user', parts: [...images, { text: addAspectRatioDirective(request.prompt, aspectRatio) }] }],
        generationConfig: { responseModalities: ['IMAGE'], imageConfig },
    }, { label, apiKey });
    return extractImage(result, label);
}

function toInlineDataPart(dataUrl) {
    const match = dataUrl.match(/^data:(image\/[^;,]+)(?:;[^,]*)?;base64,(.+)$/i);
    return match ? { inlineData: { mimeType: match[1], data: match[2] } } : null;
}

/** Other models have no working /images/generations route, so they go through chat. */
async function generateWithChat(request, { label, apiKey, profile, chatUrl }) {
    const aspectRatio = toGeminiAspectRatio(request.aspect_ratio);
    // NAI prompts are tags; the size field already sets the ratio.
    const prompt = isNaiModel(request.model)
        ? request.prompt
        : addAspectRatioDirective(request.prompt, aspectRatio);
    const sizes = profile.dimensionSizes.length > 0 ? profile.dimensionSizes : ['1024x1024', '832x1216', '1216x832'];
    const size = getBestDimensionSizeForAspectRatio(aspectRatio, sizes) || request.size;

    const result = await postJson(chatUrl, {
        ...buildChatImageBody(request.model, prompt, getLimitedReferences(request, profile)),
        size: size.replace('x', ':'),
    }, { label, apiKey });
    return extractImage(result, label);
}

export const linkapi = {
    id: 'linkapi',
    name: 'LinkAPI.ai',
    modelsUrl: 'https://api.linkapi.ai/v1beta/models', // Unlike /v1/models, this lists image models.
    modelsTestUrl: 'https://api.linkapi.ai/v1/models',
    chatUrl: 'https://api.linkapi.ai/v1/chat/completions',
    defaultApiEndpoint: 'https://api.linkapi.ai/v1/images/generations',

    parseModels(models) {
        return models
            .map(model => {
                const plainName = model.name?.replace('models/', '') || '';
                const id = model.id || plainName;
                return {
                    ...model,
                    id,
                    name: model.displayName || plainName || id,
                    _supportsImageInput: REFERENCE_PATTERN.test(id.toLowerCase()),
                };
            })
            .filter(model => IMAGE_MODEL_PATTERN.test(model.id.toLowerCase()));
    },

    generate(request, { apiKey, profile }) {
        const send = profile.family === 'gemini-image' ? generateWithGemini : generateWithChat;
        return send(request, { label: this.name, apiKey, profile, chatUrl: this.chatUrl });
    },
};
