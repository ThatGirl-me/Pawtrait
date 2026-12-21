/**
 * Turns a model from OpenRouter's or NanoGPT's image model list into what the controls and requests need:
 *   aspectRatios    ratios the model accepts, spelled as the provider spells them
 *   aspectField     request field that carries the ratio: 'aspect_ratio', 'resolution', or null if only the prompt can
 *   sizes           [{ value, raw, ratio? }]: value is shown and saved, raw is sent, ratio is set for exact dimensions
 *   minReferences, maxReferences   maxReferences is null when the list does not say
 *   negativePrompt, steps          true, false, or undefined when the list does not say
 */

import { normalizeAspectRatioValue, normalizeDimensionToken } from './image-options.js';

const NAMED_SIZE_RATIOS = {
    square_hd: '1:1',
    square: '1:1',
    portrait_4_3: '3:4',
    portrait_16_9: '9:16',
    landscape_4_3: '4:3',
    landscape_16_9: '16:9',
};
const COMMON_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4', '21:9', '9:21', '2:1', '1:2'];
const TIER_PATTERN = /^(?:\d+(?:\.\d+)?(?:k|mp)|\d{3,4}p?)$/i;
const MEGAPIXEL = 1024 * 1024;

const toNumber = ratio => {
    const [width, height] = ratio.split(':').map(Number);
    return width / height;
};
const ratioDistance = (a, b) => Math.abs(Math.log(toNumber(a) / toNumber(b)));

export function findNearestRatio(ratio, candidates) {
    return candidates.reduce((best, next) => (ratioDistance(next, ratio) < ratioDistance(best, ratio) ? next : best));
}

/** 880x1168 is really "3:4", which is friendlier than 55:73. */
function getDimensionRatio({ ratio }) {
    const nearest = findNearestRatio(ratio, COMMON_RATIOS);
    return ratioDistance(nearest, ratio) < 0.04 ? nearest : ratio;
}

function toDimensionSize(raw) {
    if (NAMED_SIZE_RATIOS[raw]) return { value: raw, raw, ratio: NAMED_SIZE_RATIOS[raw] };
    const dimension = normalizeDimensionToken(raw);
    return dimension && { value: dimension.value, raw, ratio: getDimensionRatio(dimension) };
}

const toTierSize = raw => ({ value: raw.replace(/k$/, 'K').replace(/mp$/, 'MP'), raw });
const isRatio = value => /^[\d.]+:[\d.]+$/.test(value) && !!normalizeAspectRatioValue(value);

/** Pixel count of a size, used to pick the closest one when a model lacks the chosen size. */
export function getSizeArea(size) {
    const value = String(size || '1K').toLowerCase();
    const dimension = normalizeDimensionToken(value);
    if (dimension) return dimension.width * dimension.height;
    if (NAMED_SIZE_RATIOS[value]) return value === 'square' ? MEGAPIXEL / 4 : MEGAPIXEL;

    const number = parseFloat(value) || 1;
    if (value.endsWith('mp')) return number * MEGAPIXEL;
    if (value.endsWith('k')) return number ** 2 * MEGAPIXEL;
    return value.endsWith('p') ? number ** 2 * 16 / 9 : number ** 2;
}

export function findNearestSize(size, candidates) {
    const distance = candidate => Math.abs(Math.log(getSizeArea(candidate) / getSizeArea(size)));
    return candidates.reduce((best, next) => (distance(next) < distance(best) ? next : best));
}

export function describeOpenRouterModel(model) {
    const parameters = model.supported_parameters || {};
    const aspectRatios = (parameters.aspect_ratio?.values || []).filter(isRatio);
    const references = parameters.input_references;
    return {
        aspectRatios,
        aspectField: aspectRatios.length > 0 ? 'aspect_ratio' : null,
        sizes: (parameters.resolution?.values || []).filter(value => TIER_PATTERN.test(value)).map(toTierSize),
        minReferences: references?.min ?? 0,
        maxReferences: references ? references.max ?? null : 0,
        // The image API has neither setting.
        negativePrompt: false,
        steps: false,
    };
}

export function describeNanoGptModel(model) {
    const parameters = model.supported_parameters || {};
    // `resolutions` mixes pixel dimensions, tiers and ratios, depending on the model.
    const resolutions = (parameters.resolutions || []).map(String);
    const dimensions = resolutions.map(toDimensionSize).filter(Boolean);
    const listedRatios = Array.isArray(parameters.aspect_ratio) ? parameters.aspect_ratio.filter(isRatio) : [];
    const resolutionRatios = resolutions.filter(isRatio);
    const tiers = resolutions.filter(value => TIER_PATTERN.test(value)).map(toTierSize);
    const references = model.capabilities?.image_to_image ? parameters.max_input_images ?? null : 0;

    const common = {
        minReferences: 0,
        maxReferences: references,
        negativePrompt: parameters.negative_prompt === undefined ? undefined : !!parameters.negative_prompt,
        steps: parameters.num_inference_steps ? true : undefined,
    };
    if (listedRatios.length > 0) {
        return { ...common, aspectRatios: listedRatios, aspectField: 'aspect_ratio', sizes: tiers };
    }
    if (dimensions.length > 0) {
        const aspectRatios = [...new Set(dimensions.map(size => size.ratio))];
        return { ...common, aspectRatios, aspectField: 'resolution', sizes: dimensions };
    }
    if (resolutionRatios.length > 0) {
        // One field takes either a ratio or a tier here, and the ratio matters more.
        return { ...common, aspectRatios: resolutionRatios, aspectField: 'resolution', sizes: [] };
    }
    return { ...common, aspectRatios: [], aspectField: null, sizes: tiers };
}

/**
 * The size and ratio fields for POST /images, holding only what the model lists.
 * @returns {{ fields: {resolution?: string, aspect_ratio?: string}, ratioInPrompt: boolean }}
 */
export function getSizeFields(request, catalog) {
    // Without the model list, the ratio is the one field nearly every model takes.
    if (!catalog) return { fields: { aspect_ratio: request.aspect_ratio }, ratioInPrompt: true };

    const fields = {};
    const size = catalog.sizes.find(({ value }) => value === request.image_size);
    if (size) fields.resolution = size.raw;
    else if (catalog.aspectField === 'resolution') fields.resolution = request.aspect_ratio;
    if (catalog.aspectField === 'aspect_ratio') fields.aspect_ratio = request.aspect_ratio;
    return { fields, ratioInPrompt: catalog.aspectField === null };
}
