/** Small helpers without dependencies on the rest of Pawtrait. */

export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** Compares values directly, so names with quotes cannot break a selector. */
export function hasOption(select, value) {
    return select.find('option').toArray().some(option => option.value === String(value));
}

/** Providers often mislabel image types, so read the type from the data itself. */
export function detectImageType(base64) {
    if (base64.startsWith('/9j/')) return { mimeType: 'image/jpeg', extension: 'jpg' };
    if (base64.startsWith('UklGR')) return { mimeType: 'image/webp', extension: 'webp' };
    return { mimeType: 'image/png', extension: 'png' };
}

export function toImageDataUrl(base64) {
    return `data:${detectImageType(base64).mimeType};base64,${base64}`;
}

/**
 * Clean text from HTML tags, markdown, and other formatting
 */
export function cleanText(text) {
    if (!text) return '';

    return text
        // Remove HTML tags
        .replace(/<[^>]*>/g, '')
        // Remove markdown bold/italic
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/_([^_]+)_/g, '$1')
        // Remove markdown headers
        .replace(/^#{1,6}\s+/gm, '')
        // Remove markdown links
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        // Remove markdown code blocks
        .replace(/```[\s\S]*?```/g, '')
        .replace(/`([^`]+)`/g, '$1')
        // Remove excessive whitespace
        .replace(/\n{3,}/g, '\n\n')
        .replace(/\s+/g, ' ')
        .trim();
}

export function escapeRegex(text) {
    return String(text || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
