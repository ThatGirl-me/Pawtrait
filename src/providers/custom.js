import { isTierImageSizeValue, toGeminiAspectRatio } from '../image-options.js';
import { generateViaImagesEndpoint } from './images-endpoint.js';
import { addAspectRatioDirective } from './request.js';

export const custom = {
    id: 'custom',
    name: 'Custom endpoint',

    generate(request, { settings, apiKey }) {
        const aspectRatio = toGeminiAspectRatio(request.aspect_ratio);
        const body = {
            ...request,
            aspect_ratio: aspectRatio,
            prompt: addAspectRatioDirective(request.prompt, aspectRatio),
        };
        // Gateways differ on which size field they read, so send both.
        if (!body.image_size && isTierImageSizeValue(settings.image_size)) {
            body.image_size = settings.image_size;
        }
        return generateViaImagesEndpoint(settings.api_endpoint, body, { label: this.name, apiKey });
    },
};
