/** Request and response handling shared by all providers. */

import { getBase64Async } from '../host.js';
import { addRuntimeLog } from '../logs.js';
import { detectImageType, escapeRegex } from '../util.js';

class ApiError extends Error {
    constructor(label, status, detail) {
        super(`${label} error ${status}${detail ? `: ${detail}` : ''}`);
        this.status = status;
    }
}

async function toApiError(response, label) {
    const text = await response.text();
    let detail = text.slice(0, 300);
    try {
        const json = JSON.parse(text);
        detail = json.error?.message || json.message || (typeof json.error === 'string' && json.error) || detail;
    } catch {
        // Plain text or HTML: show the start of it.
    }
    addRuntimeLog('error', `${label} request failed`, { status: response.status, errorText: text });
    return new ApiError(label, response.status, detail);
}

function authHeaders(apiKey) {
    return apiKey ? { 'Authorization': `Bearer ${apiKey}` } : {};
}

export async function postJson(url, body, { label, apiKey, headers = {} }) {
    addRuntimeLog('debug', `Sending ${label} request`, { url, body });
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(apiKey), ...headers },
        body: JSON.stringify(body),
    });
    if (!response.ok) throw await toApiError(response, label);

    let result;
    try {
        result = await response.json();
    } catch {
        throw new Error(`${label} returned something that is not JSON. Check the endpoint address.`);
    }
    addRuntimeLog('debug', `${label} response`, { status: response.status, result });
    return result;
}

async function getJson(url, { label, apiKey }) {
    const response = await fetch(url, { headers: { 'Accept': 'application/json', ...authHeaders(apiKey) } });
    if (!response.ok) throw await toApiError(response, label);

    // NanoGPT can send gzip data without saying so, which leaves unpacking to us.
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
        return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
    }
    return JSON.parse(new TextDecoder().decode(bytes));
}

/** Model lists arrive as { data }, { models } or a bare array. */
export async function getModelList(url, options) {
    const json = await getJson(url, options);
    return json.data || json.models || (Array.isArray(json) ? json : []);
}

export async function fetchImage(url, { label = 'Image download', apiKey } = {}) {
    const response = await fetch(url, { headers: authHeaders(apiKey) });
    if (!response.ok) throw await toApiError(response, label);
    const blob = await response.blob();
    return parseDataUrl(await getBase64Async(blob));
}

function parseDataUrl(url) {
    const match = url.match(/^data:([^;,]+)[^,]*;base64,(.+)$/s);
    return match ? { imageData: match[2], mimeType: match[1] } : null;
}

function fromBase64(imageData) {
    return { imageData, mimeType: detectImageType(imageData).mimeType };
}

async function fromUrl(url) {
    if (typeof url !== 'string') return null;
    if (url.startsWith('data:')) return parseDataUrl(url);
    return /^https?:\/\//i.test(url) ? fetchImage(url) : null;
}

function fromInlineData(part) {
    const inline = part?.inlineData || part?.inline_data;
    return inline?.data
        ? { imageData: inline.data, mimeType: inline.mimeType || inline.mime_type || 'image/png' }
        : null;
}

async function fromChatMessage(message) {
    for (const image of message.images || []) {
        const found = await fromUrl(image.image_url?.url || image.url);
        if (found) return found;
    }

    if (Array.isArray(message.content)) {
        for (const part of message.content) {
            const found = await fromUrl(part.image_url?.url) || fromInlineData(part);
            if (found) return found;
        }
        return null;
    }

    const text = String(message.content || '').trim();
    const looksLikeBase64 = text.length > 256 && /^[A-Za-z0-9+/\r\n]+=*$/.test(text);
    return looksLikeBase64 ? fromBase64(text) : fromUrl(text);
}

/**
 * Finds the image in any response shape the supported APIs are known to use.
 * @returns {Promise<{imageData: string, mimeType: string}>}
 */
export async function extractImage(result, label) {
    const message = result?.choices?.[0]?.message;
    let image = message ? await fromChatMessage(message) : null;

    for (const part of result?.candidates?.[0]?.content?.parts || []) {
        image ||= fromInlineData(part);
    }

    for (const entry of [result?.data?.[0], result?.images?.[0], result?.[0], result]) {
        if (image) break;
        const base64 = entry?.b64_json || entry?.b64;
        image = base64 ? fromBase64(base64) : await fromUrl(entry?.url);
    }

    if (image) return image;

    addRuntimeLog('error', `${label} response has no image`, { result });
    const text = getReplyText(result);
    throw new Error(`${label} returned no image.${text ? ` It said: ${text}` : ''}`);
}

/** Models often explain a refusal in words, which is more useful than "no image". */
function getReplyText(result) {
    const content = result?.choices?.[0]?.message?.content
        ?? result?.candidates?.[0]?.content?.parts
        ?? result?.output?.find(item => item?.type === 'message')?.content;
    const text = Array.isArray(content) ? content.map(part => part?.text).filter(Boolean).join(' ') : content;
    return typeof text === 'string' ? text.trim().slice(0, 300) : '';
}

export function getReferences(request) {
    return [request.imageDataUrl, ...(request.imageDataUrls || [])].filter(Boolean);
}

export function getLimitedReferences(request, profile) {
    const references = getReferences(request);
    const max = profile.maxReferenceImages ?? (profile.family === 'gemini-image' ? 5 : Infinity);
    if (references.length <= max) return references;

    if (max === 0) {
        toastr.warning(`${profile.modelId} does not take reference images. Generating without them.`, 'Pawtrait');
        return [];
    }

    toastr.warning(`${profile.modelId} supports up to ${max} reference images. Using the first ${max}.`, 'Pawtrait');
    return references.slice(0, max);
}

/** Reference images as OpenRouter's and NanoGPT's image APIs take them. */
export function toInputReferences(references) {
    if (references.length === 0) return {};
    return { input_references: references.map(url => ({ type: 'image_url', image_url: { url } })) };
}

/** Chat-style image APIs have no reliable ratio setting, so the prompt asks for it too. */
export function addAspectRatioDirective(prompt, aspectRatio) {
    const text = String(prompt || '').trim();
    if (new RegExp(`aspect\\s*ratio[^\\n]*${escapeRegex(aspectRatio)}`, 'i').test(text)) return text;
    return `Aspect ratio lock: ${aspectRatio}. Final image must strictly use ${aspectRatio}.\n\n${text}`.trim();
}

/** Body shared by providers that make images through /chat/completions. */
export function buildChatImageBody(model, prompt, references) {
    const content = references.length === 0 ? prompt : [
        { type: 'text', text: prompt },
        ...references.map(url => ({ type: 'image_url', image_url: { url } })),
    ];
    return { model, messages: [{ role: 'user', content }], modalities: ['image', 'text'], stream: false };
}
