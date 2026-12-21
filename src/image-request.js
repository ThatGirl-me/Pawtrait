/** Builds image requests and sends them to the active provider. */

import { isDimensionImageSizeValue, isTierImageSizeValue, normalizeImageDimensionValue } from './image-options.js';
import { addRuntimeLog } from './logs.js';
import {
    getEffectiveAspectRatioForModel,
    getEffectiveModelSizeOption,
    getModelRequestSize,
    getModelRuntimeProfile,
} from './model-profile.js';
import { getActiveProvider } from './providers/index.js';
import { getCurrentApiKey, getSettings } from './settings.js';

/** Throws a message the user can act on. */
export function requireApiAccess() {
    if (!getCurrentApiKey()) {
        throw new Error('API Key is not set. Please enter your API key in the extension settings.');
    }
    if (!getSettings().api_endpoint) {
        throw new Error('API Endpoint is not set. Please enter the endpoint URL in the extension settings.');
    }
}

/**
 * Builds the request every provider receives. Each provider translates it to its own API.
 * @param {object} options
 * @param {string} options.prompt
 * @param {string} options.aspectRatio The ratio the user picked; replaced if the model lacks it
 * @param {string} options.imageSize The size the user picked; replaced if the model lacks it
 * @param {string[]} [options.references] Reference images as data URLs
 */
export function buildImageRequest({ prompt, aspectRatio, imageSize, references = [] }) {
    const { model } = getSettings();
    const profile = getModelRuntimeProfile(model);
    const ratio = getEffectiveAspectRatioForModel(aspectRatio, model);
    const sizeOption = getEffectiveModelSizeOption(profile, imageSize, ratio);

    const request = {
        model,
        prompt,
        n: 1,
        size: isDimensionImageSizeValue(sizeOption)
            ? normalizeImageDimensionValue(sizeOption)
            : getModelRequestSize(profile, ratio),
        aspect_ratio: ratio,
        response_format: 'b64_json',
    };

    if (sizeOption && (profile.catalog || isTierImageSizeValue(sizeOption))) request.image_size = sizeOption;

    if (references.length === 1) {
        request.imageDataUrl = references[0];
    } else if (references.length > 1) {
        request.imageDataUrls = references;
    }

    return request;
}

/** @returns {Promise<{imageData: string, mimeType: string, seed?: number}>} */
export async function sendImageRequest(request) {
    const provider = getActiveProvider();
    addRuntimeLog('info', 'Image generation started', { provider: provider.id, model: request.model });

    const image = await provider.generate(request, {
        settings: getSettings(),
        apiKey: getCurrentApiKey(),
        profile: getModelRuntimeProfile(request.model, provider.id),
    });

    addRuntimeLog('info', 'Image generation succeeded', {
        provider: provider.id,
        model: request.model,
        mimeType: image.mimeType,
        imageDataLength: image.imageData.length,
    });
    return image;
}
