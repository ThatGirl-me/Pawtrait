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

/** Cleans a description, keeping text in code blocks and the old placeholders, which some cards use. */
export function cleanDescription(text) {
    return cleanText(String(text || '')
        .replace(/\r\n/g, '\n')
        .replace(/^```.*$/gm, '')
        .replace(/<BOT>/gi, '{{char}}')
        .replace(/<USER>/gi, '{{user}}'));
}

/** The saved description, or else the original from the card or persona. Never shortened: text models need all of it. */
export function pickDescription(saved, original) {
    const own = cleanDescription(saved);
    const full = cleanDescription(original);
    // Until 2.3.2 the Characters tab only showed 1000 characters, so Save could store a cut copy.
    const isCutCopy = own.length >= 900 && own.length <= 1000 && full.length > own.length && full.startsWith(own);
    return isCutCopy ? full : own || full;
}

/**
 * Clean text from HTML tags, markdown, and other formatting
 */
export function cleanText(text) {
    if (!text) return '';

    return text
        // Remove HTML tags, but not "<3" or "under < 50 kg"
        .replace(/<[a-z/!][^>]*>/gi, '')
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
