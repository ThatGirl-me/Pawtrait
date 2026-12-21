/** OpenAI-style /images/generations requests, used by NanoGPT and custom endpoints. */

import { addRuntimeLog } from '../logs.js';
import { extractImage, postJson } from './request.js';

/** Some gateways accept only imageDataUrl, others only imageDataUrls. */
function swapReferenceField({ imageDataUrl, imageDataUrls, ...rest }) {
    if (imageDataUrl) return { ...rest, imageDataUrls: [imageDataUrl] };
    if (imageDataUrls?.length === 1) return { ...rest, imageDataUrl: imageDataUrls[0] };
    return null;
}

export async function generateViaImagesEndpoint(url, body, { label, apiKey }) {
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
