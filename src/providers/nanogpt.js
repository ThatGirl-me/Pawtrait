import { describeNanoGptModel, getSizeFields } from '../catalog.js';
import { addRuntimeLog } from '../logs.js';
import { addAspectRatioDirective, extractImage, getLimitedReferences, postJson, toInputReferences } from './request.js';

/** Upscalers and background removers take no prompt, and SillyTavern cannot store SVG files. */
function isUsable(model) {
    return (model.architecture?.input_modalities || ['text']).includes('text') && !/vector|svg/i.test(model.id);
}

export const nanogpt = {
    id: 'nano-gpt',
    name: 'NanoGPT',
    modelsUrl: 'https://nano-gpt.com/api/v1/images/models',
    modelsTestUrl: 'https://nano-gpt.com/api/v1/models',
    chatUrl: 'https://nano-gpt.com/api/v1/chat/completions',
    defaultApiEndpoint: 'https://nano-gpt.com/api/v1/images',

    parseModels(models) {
        return models.filter(isUsable).map(model => ({ ...model, _catalog: describeNanoGptModel(model) }));
    },

    async generate(request, { apiKey, profile }) {
        const { fields, ratioInPrompt } = getSizeFields(request, profile.catalog);
        const references = getLimitedReferences(request, profile);
        const options = { label: this.name, apiKey };
        const body = {
            model: request.model,
            prompt: ratioInPrompt ? addAspectRatioDirective(request.prompt, request.aspect_ratio) : request.prompt,
            ...fields,
            ...toInputReferences(references),
            // Only set for models whose Studio controls are shown.
            negative_prompt: request.negative_prompt,
            num_inference_steps: request.steps,
            guidance_scale: request.guidance_scale,
            seed: request.seed,
        };

        let result;
        try {
            result = await postJson(this.defaultApiEndpoint, body, options);
        } catch (error) {
            // Some models do not list their reference limit, and one is all that some of those take.
            const limitUnknown = references.length > 1 && !profile.maxReferenceImages;
            if (!limitUnknown || ![400, 422].includes(error.status)) throw error;
            addRuntimeLog('warn', 'Retrying with one reference image', { error });
            result = await postJson(this.defaultApiEndpoint, { ...body, ...toInputReferences(references.slice(0, 1)) }, options);
            toastr.warning(`${request.model} did not accept ${references.length} reference images. Only the first was used.`, 'Pawtrait');
        }
        return extractImage(result, this.name);
    },
};
