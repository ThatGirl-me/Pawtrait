import { isTierImageSizeValue, toGeminiAspectRatio } from '../image-options.js';
import { addRuntimeLog } from '../logs.js';
import { addAspectRatioDirective, extractImage, postJson } from './request.js';

/** Some gateways accept only imageDataUrl, others only imageDataUrls. */
function swapReferenceField({ imageDataUrl, imageDataUrls, ...rest }) {
    if (imageDataUrl) return { ...rest, imageDataUrls: [imageDataUrl] };
    if (imageDataUrls?.length === 1) return { ...rest, imageDataUrl: imageDataUrls[0] };
    return null;
}

async function generateViaImagesEndpoint(url, body, { label, apiKey }) {
    let result;
    try {
        result = await postJson(url, body, { label, apiKey });
    } catch (error) {
        const retryBody = [400, 422].includes(error.status) && swapReferenceField(body);
        if (!retryBody) throw error;
        addRuntimeLog('warn', 'Retrying with the other reference image field');
        result = await postJson(url, retryBody, { label, apiKey });
    }
    return extractImage(result, label);
}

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
