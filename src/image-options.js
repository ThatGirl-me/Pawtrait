/** Aspect ratios and image sizes: names, parsing and conversion. */

export const ASPECT_RATIO_LABELS = {
    '1:1': '1:1 Square',
    '16:9': '16:9 Landscape',
    '9:16': '9:16 Portrait',
    '4:3': '4:3 Standard',
    '3:4': '3:4 Portrait',
    '3:2': '3:2 Photo',
    '2:3': '2:3 Portrait Photo',
    '4:5': '4:5 Portrait',
    '5:4': '5:4 Landscape',
    '21:9': '21:9 Cinematic',
    '9:21': '9:21 Tall',
    '2:1': '2:1 Wide',
    '1:2': '1:2 Tall',
};

export const DEFAULT_ASPECT_RATIO_OPTIONS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'];
export const GEMINI_ASPECT_RATIO_OPTIONS = ['1:1', '3:2', '2:3', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
export const POLLINATIONS_ASPECT_RATIO_OPTIONS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'];
export const OPENAI_IMAGE_ASPECT_RATIO_OPTIONS = ['1:1', '3:2', '2:3', '16:9', '9:16'];
const IMAGE_SIZE_TIER_OPTIONS = ['1K', '2K', '4K', '8K'];
export const COMMON_IMAGE_DIMENSION_OPTIONS = ['1024x1024', '1536x1024', '1024x1536', '1344x768', '768x1344', '1216x832', '832x1216'];
export const MINIMAX_IMAGE_DIMENSION_OPTIONS = ['1024x1024', '1280x720', '1152x864', '1248x832', '832x1248', '864x1152', '720x1280', '1344x576'];

function gcd(a, b) {
    let x = Math.abs(Number(a) || 0);
    let y = Math.abs(Number(b) || 0);
    if (!x || !y) return 1;
    while (y) {
        const t = y;
        y = x % y;
        x = t;
    }
    return x || 1;
}

// Ratios that are not written in their lowest terms.
const CONVENTIONAL_RATIOS = {
    '7:3': '21:9',
    '3:7': '9:21',
    '8:5': '16:10',
    '5:8': '10:16',
    '47:20': '2.35:1',
    '13:6': '19.5:9',
    '6:13': '9:19.5',
};

function normalizeRatioPair(widthRaw, heightRaw) {
    const width = Number(widthRaw);
    const height = Number(heightRaw);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return '';

    const widthDecimals = (String(widthRaw).split('.')[1] || '').length;
    const heightDecimals = (String(heightRaw).split('.')[1] || '').length;
    const precision = Math.min(4, Math.max(widthDecimals, heightDecimals));
    const scale = 10 ** precision;

    const widthInt = Math.round(width * scale);
    const heightInt = Math.round(height * scale);
    if (!Number.isFinite(widthInt) || !Number.isFinite(heightInt) || widthInt <= 0 || heightInt <= 0) return '';

    const d = gcd(widthInt, heightInt);
    const ratio = `${Math.round(widthInt / d)}:${Math.round(heightInt / d)}`;
    return CONVENTIONAL_RATIOS[ratio] || ratio;
}

export function normalizeDimensionToken(token) {
    const value = String(token || '').trim().toLowerCase();
    const match = value.match(/^(\d{2,5})\s*[*x]\s*(\d{2,5})$/);
    if (!match) return null;

    const width = Number(match[1]);
    const height = Number(match[2]);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;

    const simplified = `${Math.round(width)}x${Math.round(height)}`;
    const d = gcd(width, height);
    const ratio = `${Math.round(width / d)}:${Math.round(height / d)}`;

    return { width, height, value: simplified, ratio };
}

export function normalizeAspectRatioValue(value) {
    const raw = String(value || '').trim().toLowerCase();
    if (!raw) return '';

    const aliases = {
        square: '1:1',
        landscape: '16:9',
        portrait: '9:16',
    };
    if (aliases[raw]) return aliases[raw];

    const colonMatch = raw.match(/^(\d{1,3}(?:\.\d+)?)\s*:\s*(\d{1,3}(?:\.\d+)?)$/);
    if (colonMatch) return normalizeRatioPair(colonMatch[1], colonMatch[2]);

    const xMatch = raw.match(/^(\d{1,3}(?:\.\d+)?)\s*[x/]\s*(\d{1,3}(?:\.\d+)?)$/);
    if (xMatch) return normalizeRatioPair(xMatch[1], xMatch[2]);

    return '';
}

export function normalizeImageSizeTierValue(value) {
    const raw = String(value || '').trim().toUpperCase();
    if (!raw) return '';
    if (/^\d+K$/.test(raw)) return raw;
    if (IMAGE_SIZE_TIER_OPTIONS.includes(raw)) return raw;

    if (raw === '1024' || raw === '1') return '1K';
    if (raw === '2048' || raw === '2') return '2K';
    if (raw === '4096' || raw === '4') return '4K';
    if (raw === '8192' || raw === '8') return '8K';
    return '';
}

export function normalizeImageDimensionValue(value) {
    const dim = normalizeDimensionToken(value);
    return dim ? dim.value : '';
}

export function normalizeImageSizeOptionValue(value) {
    const tier = normalizeImageSizeTierValue(value);
    if (tier) return tier;
    return normalizeImageDimensionValue(value);
}

export function isTierImageSizeValue(value) {
    return /^\d+K$/i.test(String(value || '').trim());
}

export function isDimensionImageSizeValue(value) {
    return !!normalizeImageDimensionValue(value);
}

function getAspectRatioFloat(aspectRatio) {
    const normalized = normalizeAspectRatioValue(aspectRatio);
    if (!normalized) return null;
    const [w, h] = normalized.split(':').map(Number);
    if (!Number.isFinite(w) || !Number.isFinite(h) || h === 0) return null;
    return w / h;
}

export function getBestDimensionSizeForAspectRatio(aspectRatio, dimensionSizes) {
    if (!Array.isArray(dimensionSizes) || dimensionSizes.length === 0) return null;

    const targetRatio = getAspectRatioFloat(aspectRatio);
    let best = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const value of dimensionSizes) {
        const dim = normalizeDimensionToken(value);
        if (!dim) continue;

        const ratio = dim.width / dim.height;
        const diff = targetRatio === null ? 0 : Math.abs(ratio - targetRatio);
        const area = dim.width * dim.height;
        const score = diff * 1e9 - area; // prefer closest ratio, then larger size

        if (score < bestScore) {
            bestScore = score;
            best = dim.value;
        }
    }

    return best;
}

export function getImageSize(aspectRatio) {
    // Standard sizes that work with most OpenAI-compatible APIs
    const sizes = {
        '1:1': '1024x1024',
        '16:9': '1792x1024',  // OpenAI dall-e-3 landscape
        '9:16': '1024x1792',  // OpenAI dall-e-3 portrait
        '4:3': '1152x896',
        '3:4': '896x1152',
        '3:2': '1536x1024',   // gpt-image-1 landscape
        '2:3': '1024x1536',   // gpt-image-1 portrait
    };
    return sizes[aspectRatio] || '1024x1024';
}

/**
 * Dimensions of at most one megapixel, in multiples of 64 (NovelAI's normal resolution range)
 */
export function getOneMegapixelDimensions(aspectRatio) {
    const dimensions = {
        '1:1': { width: 1024, height: 1024 },
        '16:9': { width: 1344, height: 768 },
        '9:16': { width: 768, height: 1344 },
        '4:3': { width: 1152, height: 896 },
        '3:4': { width: 896, height: 1152 },
        '3:2': { width: 1216, height: 832 },
        '2:3': { width: 832, height: 1216 },
    };
    return dimensions[aspectRatio] || dimensions['1:1'];
}

/** Nearest thing to a common ratio list for chat-style image APIs. */
export function toGeminiAspectRatio(aspectRatio) {
    return GEMINI_ASPECT_RATIO_OPTIONS.includes(aspectRatio) ? aspectRatio : '1:1';
}
