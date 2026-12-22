/**
 * The image gallery.
 *
 * Settings hold { url, prompt, describes, timestamp, messageId, source } per image, newest first. describes lists the
 * characters that Enhance put into the prompt, or is null without Enhance. Versions before 2.3.1 have no describes and cut prompts to 200 characters. The image itself is a file in
 * user/images/pawtrait-gallery. An item with imageData (base64) instead of url has no file yet: it is new, comes from
 * a version before 1.7.0, or could not be saved.
 *
 * These files are copies made for the gallery, so deleting one never breaks a chat, and the other way round.
 */

import { getBase64Async, getRequestHeaders, saveBase64AsFile, saveSettingsDebounced } from './host.js';
import { addRuntimeLog } from './logs.js';
import { showCreateTab } from './panel.js';
import { getSettings } from './settings.js';
import { detectImageType, escapeHtml, toImageDataUrl } from './util.js';

const MAX_GALLERY_SIZE = 50;
const GALLERY_FOLDER = 'pawtrait-gallery';

/** @returns {string} An address for <img src>, either the file or a data URL */
export function getGalleryImageSrc(item) {
    return item.url || toImageDataUrl(item.imageData || '');
}

function getByteLength(base64) {
    const text = base64.replace(/[\s=]/g, '');
    return Math.floor(text.length * 3 / 4);
}

async function deleteGalleryFile(item) {
    if (!item.url) return;
    try {
        const response = await fetch('/api/images/delete', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({ path: item.url }),
        });
        // 404 means it is already gone.
        if (!response.ok && response.status !== 404) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
        addRuntimeLog('warn', 'Could not delete gallery file', { url: item.url, error });
    }
}

/**
 * Moves an item's image from settings into a file. The image leaves settings only once the file is known to be complete.
 * @returns {Promise<boolean>} Whether the item now uses a file
 */
async function moveToFile(item) {
    const { imageData, timestamp } = item;
    try {
        const size = getByteLength(imageData);
        // The same image always gets the same name, so an interrupted move leaves no duplicates.
        const name = `${timestamp}_${size}`;
        const url = await saveBase64AsFile(imageData, GALLERY_FOLDER, name, detectImageType(imageData).extension);

        const response = await fetch(url, { cache: 'no-store' });
        const savedSize = response.ok ? (await response.blob()).size : 0;
        if (savedSize !== size) throw new Error(`Saved file has ${savedSize} of ${size} bytes`);

        item.url = url;
        delete item.imageData;
    } catch (error) {
        addRuntimeLog('warn', 'Could not save gallery image as a file, keeping it in settings', { error });
        return false;
    }

    // Deleted by the user while it was being saved.
    if (!getSettings().gallery.includes(item)) await deleteGalleryFile(item);
    return true;
}

/**
 * Adds an image. Never throws: an image that cannot be saved as a file stays in settings.
 * @param {string} imageData base64
 * @param {string} prompt The whole prompt, so that it can be used again
 * @param {{messageId?: number | null, source?: 'message' | 'studio', describes?: string[] | null}} [options]
 */
export async function addToGallery(imageData, prompt, { messageId = null, source = 'message', describes = null } = {}) {
    const settings = getSettings();
    const item = {
        imageData,
        prompt,
        describes,
        timestamp: Date.now(),
        messageId,
        source,
    };
    // Files of images that drop off the end are kept; only the user deletes files.
    settings.gallery = [item, ...(settings.gallery || [])].slice(0, MAX_GALLERY_SIZE);
    renderGallery();

    await moveToFile(item);
    saveSettingsDebounced();
    renderGallery();
}

/** Moves images saved by older versions, and any that failed before, out of settings. */
export async function moveGalleryToFiles() {
    const items = (getSettings().gallery || []).filter(item => item?.imageData);
    if (items.length === 0) return;

    let moved = 0;
    for (const item of items) {
        if (await moveToFile(item)) moved++;
    }
    const failed = items.length - moved;
    addRuntimeLog('info', 'Gallery images moved to files', { moved, failed });

    if (moved > 0) {
        saveSettingsDebounced();
        renderGallery();
        toastr.success(`Moved ${moved} gallery image${moved === 1 ? '' : 's'} out of settings into files.`, 'Pawtrait');
    }
    if (failed > 0) {
        toastr.warning(`${failed} gallery image${failed === 1 ? '' : 's'} could not be saved as files. Nothing was lost; Pawtrait will try again after a reload.`, 'Pawtrait');
    }
}

/** The newest gallery image as a data URL for use as a reference, or null. */
export async function getPreviousImage() {
    const item = getSettings().gallery?.[0];
    if (!item) return null;
    if (item.imageData) return toImageDataUrl(item.imageData);

    try {
        const response = await fetch(item.url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const dataUrl = await getBase64Async(await response.blob());
        return toImageDataUrl(dataUrl.split(',')[1]);
    } catch (error) {
        addRuntimeLog('warn', 'Previous image could not be read', { url: item.url, error });
        toastr.warning('The previous image file is missing. Generating without it.', 'Pawtrait');
        return null;
    }
}

export function renderGallery() {
    const gallery = getSettings().gallery || [];
    const container = $('#nig_gallery_container');
    const emptyMsg = $('#nig_gallery_empty');

    container.empty();
    if (gallery.length === 0) {
        emptyMsg.show();
        return;
    }
    emptyMsg.hide();

    gallery.forEach(item => {
        const sourceBadge = item.source === 'studio'
            ? '<span class="nig_gallery_badge" title="Made in the Create tab"><i class="fa-solid fa-paintbrush"></i></span>'
            : '';
        const galleryItem = $(`
            <div class="nig_gallery_item" title="${escapeHtml(item.prompt.slice(0, 200))}">
                <button type="button" class="nig_gallery_view" aria-label="View picture"><img src="${escapeHtml(getGalleryImageSrc(item))}" alt="Image file is missing" loading="lazy" /></button>
                ${sourceBadge}
                <button type="button" class="nig_gallery_delete" title="Delete" aria-label="Delete"><i class="fa-solid fa-trash"></i></button>
            </div>
        `);

        // Attach click handlers directly to the elements
        galleryItem.find('.nig_gallery_view').on('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            viewGalleryImage(item);
        });

        galleryItem.find('.nig_gallery_delete').on('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            deleteGalleryImage(item);
        });

        container.append(galleryItem);
    });
}

export function clearGallery() {
    if (!confirm('Clear the gallery? This also deletes its image files. Images in your chats stay.')) return;
    addRuntimeLog('info', 'Gallery cleared');
    const items = getSettings().gallery || [];
    getSettings().gallery = [];
    saveSettingsDebounced();
    renderGallery();
    items.forEach(deleteGalleryFile);
    toastr.info('Gallery cleared.', 'Pawtrait');
}

function isCutPrompt(item) {
    return item.describes === undefined && item.prompt.length === 200;
}

/** Puts a picture's prompt back into the Create tab. */
function reusePrompt(item) {
    const settings = getSettings();
    // Create adds its style by itself, so do not send it twice.
    const style = String(settings.studio_style_prefix || '').trim();
    const text = style && item.prompt.startsWith(style) ? item.prompt.slice(style.length).trim() : '';
    const prompt = text || item.prompt;

    settings.studio_enhanced = item.describes ? { text: prompt, people: item.describes } : null;
    $('#nig_studio_prompt').val(prompt).trigger('input');
    showCreateTab();
}

export function viewGalleryImage(item, src = getGalleryImageSrc(item)) {
    // Remove any existing popup first
    $('.nig_popup_overlay').remove();

    const popup = $(`
        <div class="nig_ui nig_popup_overlay">
            <div class="nig_sheet nig_popup" role="dialog" aria-modal="true" aria-label="Picture">
                <div class="nig_sheet_head">
                    <span>${new Date(item.timestamp).toLocaleString()}</span>
                    <button type="button" class="nig_btn nig_icon_btn nig_popup_close" title="Close" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <img src="${escapeHtml(src)}" alt="Image file is missing" />
                <div class="nig_popup_prompt">${escapeHtml(item.prompt)}</div>
                ${isCutPrompt(item) ? '<small class="nig_hint nig_popup_note">An older version of Pawtrait saved only the start of this prompt.</small>' : ''}
                <div class="nig_sheet_foot">
                    <button type="button" class="nig_btn nig_soft nig_popup_reuse"><i class="fa-solid fa-paintbrush"></i><span>Use this prompt again</span></button>
                </div>
            </div>
        </div>
    `);

    $('body').append(popup);

    // Close on X button click/tap
    popup.find('.nig_popup_close').on('click', function(e) {
        e.stopPropagation();
        popup.remove();
    });

    popup.find('.nig_popup_reuse').on('click', () => {
        popup.remove();
        reusePrompt(item);
    });

    // Close on overlay click (but not on popup content)
    popup.on('click', function(e) {
        if ($(e.target).hasClass('nig_popup_overlay')) {
            popup.remove();
        }
    });
}

function deleteGalleryImage(item) {
    // Show confirmation popup
    const popup = $(`
        <div class="nig_ui nig_popup_overlay">
            <div class="nig_sheet nig_small_sheet" role="dialog" aria-modal="true" aria-label="Delete this picture?">
                <div class="nig_sheet_head"><span>Delete this picture?</span></div>
                <div class="nig_sheet_body">It is removed from the gallery and its file is deleted. Pictures in your chats stay.</div>
                <div class="nig_sheet_foot">
                    <button type="button" class="nig_btn nig_confirm_cancel">Keep it</button>
                    <button type="button" class="nig_btn nig_danger nig_confirm_delete">Delete</button>
                </div>
            </div>
        </div>
    `);

    popup.on('click', '.nig_confirm_cancel', function() {
        popup.remove();
    });

    popup.on('click', '.nig_confirm_delete', function() {
        const settings = getSettings();
        settings.gallery = settings.gallery.filter(other => other !== item);
        saveSettingsDebounced();
        renderGallery();
        popup.remove();
        deleteGalleryFile(item);
        toastr.info('Image deleted.', 'Pawtrait');
    });

    popup.on('click', function(e) {
        if ($(e.target).hasClass('nig_popup_overlay')) {
            popup.remove();
        }
    });

    $('body').append(popup);
}
