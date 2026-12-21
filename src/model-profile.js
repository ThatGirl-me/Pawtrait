/** Works out what a model can do from its id and the provider's model list. */

import { findNearestRatio, findNearestSize } from './catalog.js';
import {
    COMMON_IMAGE_DIMENSION_OPTIONS,
    DEFAULT_ASPECT_RATIO_OPTIONS,
    GEMINI_ASPECT_RATIO_OPTIONS,
    getBestDimensionSizeForAspectRatio,
    getImageSize,
    isDimensionImageSizeValue,
    isTierImageSizeValue,
    MINIMAX_IMAGE_DIMENSION_OPTIONS,
    normalizeAspectRatioValue,
    normalizeDimensionToken,
    normalizeImageSizeOptionValue,
    normalizeImageSizeTierValue,
    OPENAI_IMAGE_ASPECT_RATIO_OPTIONS,
    POLLINATIONS_ASPECT_RATIO_OPTIONS,
} from './image-options.js';
import { defaultSettings, getProviderId, getSettings } from './settings.js';

// Their model lists say exactly what each model takes, so nothing is guessed from names.
const CATALOG_PROVIDERS = ['nano-gpt', 'openrouter'];

// Models that support imageDataUrl/imageDataUrls for reference images
const MODELS_WITH_IMAGE_INPUT = [
    'gpt-4o-image',
    'gpt-image-1',
    'gpt-image-1.5',
    'flux-kontext',
    'flux-kontext-pro',
    'flux-kontext-max',
    'gemini-2.0-flash-exp-image',
    'gemini-2.5-flash-preview-native-image',
];

function getModelCapabilityPreset(modelId, family = 'generic-image') {
    const id = String(modelId || '').toLowerCase();

    const toPreset = (aspectRatios = [], imageSizes = []) => ({
        aspectRatios: [...new Set(aspectRatios
            .map(normalizeAspectRatioValue)
            .filter(Boolean))],
        imageSizes: [...new Set(imageSizes
            .map(normalizeImageSizeOptionValue)
            .filter(Boolean))],
    });

    if (
        family === 'gemini-image' ||
        /(^|[\/\-_])gemini([\/\-_]|$)/.test(id) ||
        /nano[- ]?banana|nanobanana/.test(id)
    ) {
        return toPreset(GEMINI_ASPECT_RATIO_OPTIONS, ['1K', '2K', '4K']);
    }

    if (
        family === 'openai-image' ||
        /gpt[-_]?image|gptimage|dall[- ]?e|gpt-5-image|gpt-4o-image/.test(id)
    ) {
        return toPreset(OPENAI_IMAGE_ASPECT_RATIO_OPTIONS, ['1024x1024', '1536x1024', '1024x1536']);
    }

    if (/minimax[-_/].*image|minimax-image|image-01/.test(id)) {
        return toPreset(
            ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9'],
            MINIMAX_IMAGE_DIMENSION_OPTIONS,
        );
    }

    if (/runwayml-gen4-image|gen4-image/.test(id)) {
        return toPreset(
            ['1:1', '16:9', '9:16', '4:3', '3:4'],
            ['1280x720', '1920x1080'],
        );
    }

    if (
        /flux|nai-diffusion|stable[-_ ]?diffusion|sdxl|ideogram|recraft|hidream|z-image|qwen-image|seedream|hunyuan-image|glm-image|longcat-image|grok-.*image|imagen|kling-image|bria|lucid|riverflow|klein/.test(id)
    ) {
        return toPreset(DEFAULT_ASPECT_RATIO_OPTIONS, COMMON_IMAGE_DIMENSION_OPTIONS);
    }

    return null;
}

// Cache for fetched models data
let cachedModels = [];

function normalizeModelIdentifier(modelOrId) {
    if (!modelOrId) return '';
    if (typeof modelOrId === 'string') return modelOrId.trim();
    return String(modelOrId.id || modelOrId.name || '').trim();
}

function readNestedField(source, path) {
    if (!source || !path) return undefined;
    const segments = String(path).split('.');
    let current = source;
    for (const segment of segments) {
        if (current == null || typeof current !== 'object') return undefined;
        current = current[segment];
    }
    return current;
}

export function findCachedModelById(modelId) {
    const normalized = normalizeModelIdentifier(modelId).toLowerCase();
    if (!normalized) return null;
    return cachedModels.find(m => normalizeModelIdentifier(m).toLowerCase() === normalized) || null;
}

function getModelModalities(model, kind = 'input') {
    if (!model || typeof model !== 'object') return [];

    const candidates = kind === 'output'
        ? [
            model.architecture?.output_modalities,
            model.output_modalities,
            model.capabilities?.output_modalities,
        ]
        : [
            model.architecture?.input_modalities,
            model.input_modalities,
            model.capabilities?.input_modalities,
        ];

    for (const value of candidates) {
        if (Array.isArray(value) && value.length > 0) {
            return value.map(v => String(v).toLowerCase());
        }
    }

    return [];
}

function getModelSupportedParameters(model) {
    const values = model?.supported_parameters || model?.supportedParameters;
    if (Array.isArray(values)) return values.map(v => String(v).toLowerCase());
    if (values && typeof values === 'object') return Object.keys(values).map(v => String(v).toLowerCase());
    return [];
}

function inferModelFamily(modelId, modelData = null) {
    const id = String(modelId || '').toLowerCase();
    const name = String(modelData?.name || '').toLowerCase();
    const displayName = String(modelData?.displayName || '').toLowerCase();
    const description = String(modelData?.description || '').toLowerCase();
    const owner = String(modelData?.owned_by || modelData?.ownedBy || '').toLowerCase();
    const outputModalities = getModelModalities(modelData, 'output');
    const source = [id, name, displayName, description, owner].filter(Boolean).join(' ');

    if (!source) return 'generic-image';
    if (owner.includes('gemini') && outputModalities.includes('image')) return 'gemini-image';
    if (owner.includes('openai') && outputModalities.includes('image')) return 'openai-image';
    if (source.includes('nanobanana') || source.includes('nano-banana')) return 'gemini-image';
    if (source.includes('gemini') && source.includes('image')) return 'gemini-image';
    if (source.includes('gptimage') || source.includes('gpt-image') || source.includes('dall-e') || (source.includes('image') && (source.includes('openai') || source.includes('gpt-5-image') || source.includes('gpt-4o-image')))) {
        return 'openai-image';
    }
    if (source.includes('minimax') && source.includes('image')) return 'minimax-image';
    if (source.includes('flux')) return 'flux';
    if (source.includes('ideogram')) return 'ideogram';
    if (source.includes('recraft')) return 'recraft';
    if (source.includes('stable-diffusion') || source.includes('sdxl')) return 'stable-diffusion';
    if (source.includes('seedream')) return 'seedream';
    if (source.includes('qwen-image')) return 'qwen-image';
    if (source.includes('hidream')) return 'hidream';
    if (source.includes('imagen')) return 'imagen';
    if (source.includes('midjourney')) return 'midjourney';
    if (source.includes('riverflow')) return 'riverflow';
    return 'generic-image';
}

export function isNaiModel(modelId) {
    return /nai-diffusion/i.test(modelId || '');
}

export function getStudioEnhanceFormat() {
    const settings = getSettings();
    const modelId = settings.model || '';
    const provider = settings.provider || '';
    const profile = getModelRuntimeProfile(modelId);
    const family = profile?.family || inferModelFamily(modelId);

    // NAI format (must be checked before generic tags)
    if (isNaiModel(modelId)) return 'nai';

    // Tag-based formats
    if (family === 'stable-diffusion' || family === 'hidream') return 'tags';
    if (/sdxl|animagine|pony[-_]?diffusion/i.test(modelId)) return 'tags';
    if (provider === 'custom') return 'tags';

    // Natural language formats
    if (['gemini-image', 'openai-image', 'flux', 'ideogram', 'recraft', 'seedream'].includes(family)) return 'natural';
    if (provider === 'pollinations') return 'natural';

    return 'natural';
}

function collectResolutionTokensFromValue(value, tokens, depth = 0) {
    if (!tokens || depth > 6 || value == null) return;

    if (typeof value === 'string') {
        const token = String(value).trim();
        if (token) tokens.add(token);
        return;
    }

    if (typeof value === 'number') {
        if (Number.isFinite(value) && Math.abs(value) >= 64) {
            tokens.add(String(value));
        }
        return;
    }

    if (Array.isArray(value)) {
        for (const item of value) {
            collectResolutionTokensFromValue(item, tokens, depth + 1);
        }
        return;
    }

    if (typeof value !== 'object') return;

    const valueKeys = [
        'enum',
        'enums',
        'options',
        'choices',
        'values',
        'allowed_values',
        'allowedValues',
        'supported_values',
        'supportedValues',
        'oneOf',
        'anyOf',
        'allOf',
        'const',
        'default',
        'items',
    ];

    let extractedByValueKey = false;
    for (const key of valueKeys) {
        if (Object.prototype.hasOwnProperty.call(value, key)) {
            extractedByValueKey = true;
            collectResolutionTokensFromValue(value[key], tokens, depth + 1);
        }
    }

    for (const [key, nested] of Object.entries(value)) {
        if (typeof nested === 'number' && /(min|max|minimum|maximum|step|default)/i.test(key)) {
            continue;
        }

        if (/^\d{2,5}\s*[*x]\s*\d{2,5}$/i.test(key) ||
            /^\d+\s*k$/i.test(key) ||
            /^\d{3,4}\s*p$/i.test(key) ||
            /^\d{3,5}$/.test(key) ||
            /^\d{1,3}(?:\.\d+)?\s*:\s*\d{1,3}(?:\.\d+)?$/.test(key)) {
            tokens.add(key);
        }

        if (!extractedByValueKey || typeof nested === 'object') {
            collectResolutionTokensFromValue(nested, tokens, depth + 1);
        }
    }
}

function parseModelResolutionMetadata(modelData) {
    const tokens = new Set();

    const valuePaths = [
        'supported_parameters.resolutions',
        'supported_parameters.resolution',
        'supported_parameters.image_sizes',
        'supported_parameters.image_size_tiers',
        'supported_parameters.sizes',
        'supported_parameters.aspect_ratios',
        'supported_parameters.aspect_ratio',
        'supportedParameters.resolutions',
        'supportedParameters.resolution',
        'supportedParameters.imageSizes',
        'supportedParameters.imageSizeTiers',
        'supportedParameters.sizes',
        'supportedParameters.aspectRatios',
        'supportedParameters.aspectRatio',
        'per_request_limits.resolutions',
        'per_request_limits.image_sizes',
        'per_request_limits.aspect_ratios',
        'capabilities.resolutions',
        'capabilities.image_sizes',
        'capabilities.image_size_tiers',
        'capabilities.aspect_ratios',
        'supports.resolutions',
        'supports.image_sizes',
        'supports.image_size_tiers',
        'supports.aspect_ratios',
        'image_config.resolutions',
        'image_config.image_sizes',
        'image_config.aspect_ratios',
        'imageConfig.resolutions',
        'imageConfig.imageSizes',
        'imageConfig.aspectRatios',
    ];
    for (const path of valuePaths) {
        const value = readNestedField(modelData, path);
        collectResolutionTokensFromValue(value, tokens);
    }

    const objectKeyPaths = [
        'pricing.per_image',
        'pricing.perImage',
    ];
    for (const path of objectKeyPaths) {
        const value = readNestedField(modelData, path);
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            for (const key of Object.keys(value)) {
                const token = String(key || '').trim();
                if (token) tokens.add(token);
            }
        }
    }

    // Fallback extraction from free-text metadata when explicit fields are missing.
    const textSources = [
        modelData?.id,
        modelData?.name,
        modelData?.displayName,
        modelData?.description,
        modelData?.owned_by,
        modelData?.ownedBy,
        ...(Array.isArray(modelData?.tags) ? modelData.tags : []),
    ].map(v => String(v || ''));

    for (const text of textSources) {
        if (!text) continue;

        const tierMatches = text.match(/\b(\d{1,2})\s*k\b/ig) || [];
        for (const match of tierMatches) {
            tokens.add(String(match).replace(/\s+/g, '').toUpperCase());
        }

        const ratioMatches = text.match(/\b\d{1,3}(?:\.\d+)?\s*:\s*\d{1,3}(?:\.\d+)?\b/g) || [];
        for (const match of ratioMatches) {
            tokens.add(String(match).replace(/\s+/g, ''));
        }

        const dimMatches = text.match(/\b\d{3,5}\s*[*x]\s*\d{3,5}\b/ig) || [];
        for (const match of dimMatches) {
            tokens.add(String(match).replace(/\s+/g, ''));
        }

        const pMatches = text.match(/\b\d{3,4}\s*p\b/ig) || [];
        for (const match of pMatches) {
            tokens.add(String(match).replace(/\s+/g, '').toLowerCase());
        }
    }

    const tierSizes = [];
    const dimensionSizes = [];
    const aspectRatios = [];

    for (const tokenRaw of tokens) {
        const token = String(tokenRaw).trim();
        const tokenLower = token.toLowerCase();
        if (!token || ['auto', 'default', 'native', 'original'].includes(tokenLower)) continue;

        const tierMatch = token.match(/^(\d+)\s*k$/i);
        if (tierMatch) {
            const normalizedTier = `${Number(tierMatch[1])}K`;
            if (!tierSizes.includes(normalizedTier)) tierSizes.push(normalizedTier);
            continue;
        }

        const pMatch = token.match(/^(\d{3,4})\s*p$/i);
        if (pMatch) {
            const height = Number(pMatch[1]);
            if (Number.isFinite(height) && height > 0) {
                const width = Math.round((height * 16) / 9);
                const normalizedDim = normalizeDimensionToken(`${width}x${height}`);
                if (normalizedDim) {
                    if (!dimensionSizes.includes(normalizedDim.value)) dimensionSizes.push(normalizedDim.value);
                    if (!aspectRatios.includes(normalizedDim.ratio)) aspectRatios.push(normalizedDim.ratio);
                }
            }
            continue;
        }

        if (/^\d{3,5}$/.test(token)) {
            const square = Number(token);
            const normalizedDim = normalizeDimensionToken(`${square}x${square}`);
            if (normalizedDim) {
                if (!dimensionSizes.includes(normalizedDim.value)) dimensionSizes.push(normalizedDim.value);
                if (!aspectRatios.includes(normalizedDim.ratio)) aspectRatios.push(normalizedDim.ratio);
            }
            continue;
        }

        const ratioToken = normalizeAspectRatioValue(token);
        if (ratioToken) {
            if (!aspectRatios.includes(ratioToken)) aspectRatios.push(ratioToken);
            continue;
        }

        const dim = normalizeDimensionToken(token);
        if (dim) {
            if (!dimensionSizes.includes(dim.value)) dimensionSizes.push(dim.value);
            if (!aspectRatios.includes(dim.ratio)) aspectRatios.push(dim.ratio);
        }
    }

    tierSizes.sort((a, b) => Number(a.replace(/k/i, '')) - Number(b.replace(/k/i, '')));
    dimensionSizes.sort((a, b) => {
        const [aw, ah] = a.split('x').map(Number);
        const [bw, bh] = b.split('x').map(Number);
        return (aw * ah) - (bw * bh);
    });

    return {
        tierSizes,
        dimensionSizes,
        aspectRatios,
    };
}

function inferMaxReferenceImages(modelId, modelData = null) {
    const id = String(modelId || '').toLowerCase();

    // Try provider metadata first when available.
    const numericPaths = [
        'max_input_images',
        'supportedParameters.maxImages',
        'capabilities.max_input_images',
        'supports.max_input_images',
        'limits.max_input_images',
        'per_request_limits.max_input_images',
        'per_request_limits.max_images',
    ];
    for (const path of numericPaths) {
        const value = Number(readNestedField(modelData, path));
        if (Number.isFinite(value) && value > 0) {
            return Math.floor(value);
        }
    }

    // Known limits by model family/version.
    if (isGemini25FlashImageModel(id)) return 3;
    if (isGeminiTieredImageModel(id)) return 14;
    if (id.includes('gemini') && id.includes('image')) return 5;

    return null;
}

export function getModelRuntimeProfile(modelOrId, providerId = null) {
    const activeProviderId = providerId || getProviderId();
    const modelId = normalizeModelIdentifier(modelOrId);
    const modelDataFromArg = (typeof modelOrId === 'object' && modelOrId)
        ? modelOrId
        : findCachedModelById(modelId);
    let modelData = modelDataFromArg;
    const id = modelId.toLowerCase();

    // Some providers use opaque IDs; fall back to the selected option text for family inference.
    if (!modelData && id && typeof $ === 'function') {
        const selectedOption = $('#nig_model option:selected');
        const selectedValue = String(selectedOption.val() || '').trim().toLowerCase();
        if (selectedOption.length && selectedValue === id) {
            modelData = { name: String(selectedOption.text() || '') };
        }
    }

    const usesCatalog = CATALOG_PROVIDERS.includes(activeProviderId);
    const catalog = (usesCatalog && modelData?._catalog) || null;
    const inputModalities = getModelModalities(modelData, 'input');
    const outputModalities = getModelModalities(modelData, 'output');
    const supportedParameters = getModelSupportedParameters(modelData);
    const resolutionMeta = parseModelResolutionMetadata(modelData);
    const features = Array.isArray(modelData?.features)
        ? modelData.features.map(f => String(f).toLowerCase())
        : [];
    const family = inferModelFamily(modelId, modelData);
    const preset = getModelCapabilityPreset(modelId, family);
    const presetImageSizes = Array.isArray(preset?.imageSizes) ? preset.imageSizes : [];
    const presetAspectRatios = Array.isArray(preset?.aspectRatios) ? preset.aspectRatios : [];
    const presetHasTierSizes = presetImageSizes.some(isTierImageSizeValue);
    const presetHasDimensionSizes = presetImageSizes.some(isDimensionImageSizeValue);

    const supportsImageInputFromMetadata = (
        modelData?._supportsImageInput === true ||
        inputModalities.includes('image') ||
        modelData?.capabilities?.image_to_image === true ||
        modelData?.capabilities?.image_input === true ||
        modelData?.supports?.image_to_image === true ||
        modelData?.supports?.image_input === true
    );

    const supportsImageInputFromHeuristics = (
        MODELS_WITH_IMAGE_INPUT.some(m => id.includes(m.toLowerCase())) ||
        ['image-to-image', 'image_to_image', 'img2img', 'kontext', 'redux', 'canny', 'depth', 'gpt-image', 'gpt-5-image', 'gpt-4o-image', 'riverflow']
            .some(h => id.includes(h)) ||
        family === 'gemini-image' ||
        features.some(f => /image_to_image|image-input|img2img/.test(f))
    );

    const supportsImageInput = catalog
        ? catalog.maxReferences !== 0
        : supportsImageInputFromMetadata || supportsImageInputFromHeuristics;

    // This controls visibility of model-specific image size/resolution options.
    const supportsTieredImageSize = (
        resolutionMeta.tierSizes.length > 0 ||
        resolutionMeta.dimensionSizes.length > 0 ||
        presetHasTierSizes ||
        presetHasDimensionSizes ||
        modelData?._supportsImageSizeControl === true ||
        modelData?.capabilities?.image_size === true ||
        modelData?.supports?.image_size === true ||
        supportedParameters.includes('image_size') ||
        supportedParameters.includes('size') ||
        supportedParameters.includes('resolutions') ||
        features.some(f => /image[_-]?size|size[_-]?tier/.test(f)) ||
        isGeminiTieredImageModel(id)
    );

    const prefersDimensionSize = (
        resolutionMeta.dimensionSizes.length > 0 ||
        presetHasDimensionSizes ||
        family === 'openai-image' ||
        supportedParameters.includes('size') ||
        supportedParameters.includes('resolutions')
    );

    const supportsNegativePrompt = catalog?.negativePrompt ?? (() => {
        if (['gemini-image', 'openai-image'].includes(family)) return false;
        if (id.includes('kontext')) return false;
        if (activeProviderId === 'pollinations') return false;
        if (/nai-diffusion|stable[-_]?diffusion|sdxl|hidream|z-image|ideogram|recraft/.test(id)) return true;
        if (activeProviderId === 'custom') return true;
        return false;
    })();

    const supportsAdvancedParams = catalog?.steps ?? (() => {
        if (['gemini-image', 'openai-image'].includes(family)) return false;
        if (activeProviderId === 'pollinations') return false;
        if (/nai-diffusion|stable[-_]?diffusion|sdxl/.test(id)) return true;
        if (activeProviderId === 'custom') return true;
        return false;
    })();

    return {
        modelId,
        providerId: activeProviderId,
        family,
        inputModalities,
        outputModalities,
        supportedParameters,
        supportsImageInput,
        supportsNegativePrompt,
        supportsAdvancedParams,
        supportsTieredImageSize,
        prefersDimensionSize,
        tierImageSizes: resolutionMeta.tierSizes,
        dimensionSizes: resolutionMeta.dimensionSizes,
        resolutionAspectRatios: resolutionMeta.aspectRatios,
        presetAspectRatios,
        presetImageSizes,
        maxReferenceImages: catalog ? catalog.maxReferences : inferMaxReferenceImages(modelId, modelData),
        catalog,
        // The list has not arrived yet, so the saved ratio and size must be left alone.
        catalogPending: usesCatalog && !catalog,
        modelData,
    };
}

function extractStringArrayByPaths(source, paths) {
    if (!source || !Array.isArray(paths)) return [];
    for (const path of paths) {
        const value = readNestedField(source, path);
        if (Array.isArray(value) && value.length > 0) {
            return value.map(v => String(v)).filter(Boolean);
        }
    }
    return [];
}

export function getModelAspectRatioOptions(profile) {
    if (profile?.catalog?.aspectRatios.length > 0) return [...profile.catalog.aspectRatios];
    if (profile?.catalog || profile?.catalogPending) return [...DEFAULT_ASPECT_RATIO_OPTIONS];

    const rawAspectRatios = extractStringArrayByPaths(profile?.modelData, [
        'supported_parameters.aspect_ratios',
        'supported_parameters.supported_aspect_ratios',
        'supportedParameters.aspectRatios',
        'capabilities.aspect_ratios',
        'capabilities.supported_aspect_ratios',
        'supports.aspect_ratios',
        'supports.supported_aspect_ratios',
        'image_config.aspect_ratios',
        'imageConfig.aspectRatios',
    ]);

    const normalizedFromMetadata = [...new Set(rawAspectRatios
        .map(normalizeAspectRatioValue)
        .filter(Boolean))];
    const normalizedFromResolutions = [...new Set((profile?.resolutionAspectRatios || [])
        .map(normalizeAspectRatioValue)
        .filter(Boolean))];
    const normalizedFromPreset = [...new Set((profile?.presetAspectRatios || [])
        .map(normalizeAspectRatioValue)
        .filter(Boolean))];
    const merged = [...new Set([
        ...normalizedFromMetadata,
        ...normalizedFromResolutions,
        ...normalizedFromPreset,
    ])];

    if (merged.length > 0) return merged;

    if (profile?.providerId === 'pollinations') return [...POLLINATIONS_ASPECT_RATIO_OPTIONS];
    if (profile?.family === 'gemini-image') return [...GEMINI_ASPECT_RATIO_OPTIONS];
    if (profile?.family === 'openai-image') return [...OPENAI_IMAGE_ASPECT_RATIO_OPTIONS];
    return [...DEFAULT_ASPECT_RATIO_OPTIONS];
}

/** @param {string} [aspectRatio] Leaves out exact dimensions of any other shape */
export function getModelImageSizeOptions(profile, aspectRatio = '') {
    if (profile?.catalogPending) return [];
    if (profile?.catalog) {
        return profile.catalog.sizes
            .filter(size => !size.ratio || !aspectRatio || size.ratio === aspectRatio)
            .map(size => size.value);
    }

    // These two take exact dimensions, which come from the aspect ratio.
    if (['pollinations', 'novelai'].includes(profile?.providerId)) {
        return [];
    }

    if (Array.isArray(profile?.tierImageSizes) && profile.tierImageSizes.length > 0) {
        return [...profile.tierImageSizes];
    }
    if (Array.isArray(profile?.dimensionSizes) && profile.dimensionSizes.length > 0) {
        return [...profile.dimensionSizes];
    }
    if (!profile?.supportsTieredImageSize) return [];

    const rawSizes = extractStringArrayByPaths(profile?.modelData, [
        'supported_parameters.image_sizes',
        'supported_parameters.image_size_tiers',
        'supportedParameters.imageSizes',
        'capabilities.image_sizes',
        'capabilities.image_size_tiers',
        'supports.image_sizes',
        'supports.image_size_tiers',
        'image_config.image_sizes',
        'image_config.image_size_tiers',
        'imageConfig.imageSizes',
    ]);

    const normalized = [...new Set(rawSizes
        .map(normalizeImageSizeOptionValue)
        .filter(Boolean))];

    if (normalized.length > 0) return normalized;

    const presetSizes = Array.isArray(profile?.presetImageSizes)
        ? [...new Set(profile.presetImageSizes
            .map(normalizeImageSizeOptionValue)
            .filter(Boolean))]
        : [];
    if (presetSizes.length > 0) return presetSizes;

    // Provider-agnostic fallbacks when APIs don't expose explicit image-size metadata.
    if (profile?.family === 'gemini-image') return ['1K', '2K', '4K'];
    if (profile?.family === 'openai-image') return ['1024x1024', '1536x1024', '1024x1536'];
    if (profile?.family === 'minimax-image') return [...MINIMAX_IMAGE_DIMENSION_OPTIONS];
    if (profile?.providerId !== 'pollinations') return [...COMMON_IMAGE_DIMENSION_OPTIONS];

    return [];
}

export function getEffectiveAspectRatioForModel(aspectRatio, modelOrId) {
    const profile = getModelRuntimeProfile(modelOrId);
    const available = getModelAspectRatioOptions(profile);
    if (available.length === 0) return defaultSettings.aspect_ratio;

    const normalized = normalizeAspectRatioValue(aspectRatio) || defaultSettings.aspect_ratio;
    if (profile.catalogPending) return normalized;
    return available.find(ratio => normalizeAspectRatioValue(ratio) === normalized) || findNearestRatio(normalized, available);
}

export function getModelRequestSize(profile, aspectRatio) {
    const fallback = getImageSize(aspectRatio);
    if (!profile || !profile.prefersDimensionSize) return fallback;

    const selected = getBestDimensionSizeForAspectRatio(aspectRatio, profile.dimensionSizes || []);
    return selected || fallback;
}

export function getEffectiveModelSizeOption(profile, requestedSize, aspectRatio) {
    if (profile?.catalogPending) return requestedSize || '';

    const options = getModelImageSizeOptions(profile, aspectRatio);
    if (options.length === 0) return '';
    if (profile.catalog) return options.includes(requestedSize) ? requestedSize : findNearestSize(requestedSize, options);

    const normalizedRequested = normalizeImageSizeOptionValue(requestedSize);
    if (normalizedRequested && options.includes(normalizedRequested)) {
        return normalizedRequested;
    }

    if (Array.isArray(profile?.dimensionSizes) && profile.dimensionSizes.length > 0) {
        return getBestDimensionSizeForAspectRatio(aspectRatio, profile.dimensionSizes) || options[0];
    }

    const defaultTier = normalizeImageSizeTierValue(defaultSettings.image_size);
    if (defaultTier && options.includes(defaultTier)) {
        return defaultTier;
    }

    return options[0];
}

export function supportsImageInput(modelOrId) {
    const profile = getModelRuntimeProfile(modelOrId);
    return profile.supportsImageInput === true;
}

/** Gemini image models that accept 1K/2K/4K sizes and up to 14 reference images. */
export function isGeminiTieredImageModel(modelId) {
    return /gemini-(3-pro-image|3\.1-flash-image|nano-banana-(2\.1|3))/i.test(modelId || '');
}

function isGemini25FlashImageModel(modelId) {
    return (modelId || '').toString().toLowerCase().includes('gemini-2.5-flash-image');
}

export function setCachedModels(models) {
    cachedModels = models;
}
