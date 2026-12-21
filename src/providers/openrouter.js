import { describeOpenRouterModel, getSizeFields } from '../catalog.js';
import { addAspectRatioDirective, extractImage, getLimitedReferences, postJson, toInputReferences } from './request.js';

/** Background removers take no prompt, and SillyTavern cannot store the SVG files vector models make. */
function isUsable(model) {
    const formats = model.supported_parameters?.output_format?.values || [];
    return (model.architecture?.input_modalities || ['text']).includes('text')
        && !(formats.length === 1 && formats[0] === 'svg');
}

export const openrouter = {
    id: 'openrouter',
    name: 'OpenRouter',
    modelsUrl: 'https://openrouter.ai/api/v1/images/models',
    modelsTestUrl: 'https://openrouter.ai/api/v1/models',
    chatUrl: 'https://openrouter.ai/api/v1/chat/completions',
    defaultApiEndpoint: 'https://openrouter.ai/api/v1/images',
    listsModelsWithoutKey: true,

    parseModels(models) {
        return models.filter(isUsable).map(model => ({ ...model, _catalog: describeOpenRouterModel(model) }));
    },

    async generate(request, { apiKey, profile }) {
        const { fields, ratioInPrompt } = getSizeFields(request, profile.catalog);
        const references = getLimitedReferences(request, profile);
        if (references.length < (profile.catalog?.minReferences || 0)) {
            throw new Error(`${request.model} only works with a reference image. Turn on avatars or pick another model.`);
        }

        const result = await postJson(this.defaultApiEndpoint, {
            model: request.model,
            prompt: ratioInPrompt ? addAspectRatioDirective(request.prompt, request.aspect_ratio) : request.prompt,
            ...fields,
            ...toInputReferences(references),
        }, {
            label: this.name,
            apiKey,
            headers: { 'HTTP-Referer': window.location.origin, 'X-Title': 'SillyTavern Pawtrait' },
        });
        return extractImage(result, this.name);
    },
};
