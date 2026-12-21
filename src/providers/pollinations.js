import { getOneMegapixelDimensions } from '../image-options.js';
import { addRuntimeLog } from '../logs.js';
import { fetchImage } from './request.js';

const MAX_RETRIES = 2;

export const pollinations = {
    id: 'pollinations',
    name: 'Pollinations.ai',
    modelsUrl: 'https://gen.pollinations.ai/image/models',
    modelsTestUrl: 'https://gen.pollinations.ai/text/models',
    chatUrl: 'https://gen.pollinations.ai/v1/chat/completions',
    defaultApiEndpoint: 'https://gen.pollinations.ai/image/',

    parseModels(models) {
        return models
            .filter(model => model.output_modalities?.includes('image') && !model.output_modalities.includes('video'))
            .map(model => ({
                ...model,
                id: model.name || model.id,
                _supportsImageInput: !!model.input_modalities?.includes('image'),
                _isPaidModel: model.paid_only === true,
            }))
            .sort((a, b) => b._isPaidModel - a._isPaidModel);
    },

    async generate(request, { apiKey }) {
        const { width, height } = getOneMegapixelDimensions(request.aspect_ratio);
        const params = new URLSearchParams({ model: request.model || 'flux', width, height, nologo: true, enhance: false });
        const url = `https://gen.pollinations.ai/image/${encodeURIComponent(request.prompt)}?${params}`;
        addRuntimeLog('debug', 'Sending Pollinations image request', { url });

        for (let attempt = 0; ; attempt++) {
            try {
                return await fetchImage(url, { label: this.name, apiKey });
            } catch (error) {
                // Their servers are often briefly overloaded.
                if (!(error.status >= 500) || attempt >= MAX_RETRIES) throw error;
                await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
            }
        }
    },
};
