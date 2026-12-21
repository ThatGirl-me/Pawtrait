import { generateViaImagesEndpoint } from './images-endpoint.js';

export const nanogpt = {
    id: 'nano-gpt',
    name: 'NanoGPT',
    modelsUrl: 'https://nano-gpt.com/api/v1/image-models?detailed=true',
    modelsTestUrl: 'https://nano-gpt.com/api/v1/models',
    chatUrl: 'https://nano-gpt.com/api/v1/chat/completions',
    defaultApiEndpoint: 'https://nano-gpt.com/v1/images/generations',

    generate(request, { settings, apiKey }) {
        const url = settings.api_endpoint || this.defaultApiEndpoint;
        return generateViaImagesEndpoint(url, request, { label: this.name, apiKey });
    },
};
