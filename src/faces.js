/** Round pictures of characters and personas that can be switched on and off. */

import { getContext } from './host.js';
import { escapeHtml } from './util.js';

/** @param {'avatar' | 'persona'} type */
export function getFaceUrl(type, file) {
    if (!file) return '';
    const { getThumbnailUrl } = getContext();
    return getThumbnailUrl?.(type, file) || '';
}

/** The picture and name. Without a picture, or if it does not load, the first letter shows. */
export function getFaceHtml(name, url) {
    const letter = [...String(name || '?').trim()][0] || '?';
    return `
        <span class="nig_face_picture" data-letter="${escapeHtml(letter.toUpperCase())}">
            ${url ? `<img src="${escapeHtml(url)}" alt="" onerror="this.remove()" />` : ''}
        </span>
        <span class="nig_face_name">${escapeHtml(name)}</span>`;
}
