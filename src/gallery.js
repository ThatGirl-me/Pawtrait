/** The image gallery. */

import { saveSettingsDebounced } from './host.js';
import { addRuntimeLog } from './logs.js';
import { getSettings } from './settings.js';
import { escapeHtml, toImageDataUrl } from './util.js';

const MAX_GALLERY_SIZE = 50;

export function addToGallery(imageData, prompt, messageId = null, source = 'message') {
    const settings = getSettings();
    if (!settings.gallery) settings.gallery = [];

    settings.gallery.unshift({
        imageData,
        prompt: prompt.substring(0, 200),
        timestamp: Date.now(),
        messageId,
        source,
    });

    if (settings.gallery.length > MAX_GALLERY_SIZE) {
        settings.gallery = settings.gallery.slice(0, MAX_GALLERY_SIZE);
    }

    saveSettingsDebounced();
    renderGallery();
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

    gallery.forEach((item, i) => {
        const sourceBadge = item.source === 'studio'
            ? '<span class="nig_gallery_badge" title="Studio">&#127912;</span>'
            : '';
        const galleryItem = $(`
            <div class="nig_gallery_item" data-index="${i}" title="${escapeHtml(item.prompt)}">
                <img src="${toImageDataUrl(item.imageData)}" />
                ${sourceBadge}
                <div class="nig_gallery_item_overlay">
                    <i class="fa-solid fa-eye nig_gallery_view" data-index="${i}" title="View"></i>
                    <i class="fa-solid fa-trash nig_gallery_delete" data-index="${i}" title="Delete"></i>
                </div>
            </div>
        `);

        // Attach click handlers directly to the elements
        galleryItem.find('.nig_gallery_view').on('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            viewGalleryImage(i);
        });

        galleryItem.find('.nig_gallery_delete').on('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            deleteGalleryImage(i);
        });

        container.append(galleryItem);
    });
}

export function clearGallery() {
    if (!confirm('Clear the gallery?')) return;
    addRuntimeLog('info', 'Gallery cleared');
    getSettings().gallery = [];
    saveSettingsDebounced();
    renderGallery();
    toastr.info('Gallery cleared.', 'Pawtrait');
}

function viewGalleryImage(index) {

    const gallery = getSettings().gallery;

    const item = gallery?.[index];

    if (!item) {
        return;
    }

    // Remove any existing popup first
    $('.nig_popup_overlay').remove();

    const popup = $(`
        <div class="nig_popup_overlay">
            <div class="nig_popup">
                <div class="nig_popup_header">
                    <span>${new Date(item.timestamp).toLocaleString()}</span>
                    <i class="fa-solid fa-xmark nig_popup_close"></i>
                </div>
                <img src="${toImageDataUrl(item.imageData)}" />
                <div class="nig_popup_prompt">${escapeHtml(item.prompt)}</div>
            </div>
        </div>
    `);

    $('body').append(popup);

    // Attach close handlers after a small delay to prevent immediate closure
    setTimeout(() => {
        // Close on X button click/tap
        popup.find('.nig_popup_close').on('click', function(e) {
            e.stopPropagation();
            popup.remove();
        });

        // Close on overlay click (but not on popup content)
        popup.on('click', function(e) {
            if ($(e.target).hasClass('nig_popup_overlay')) {
                popup.remove();
            }
        });
    }, 100);
}

function deleteGalleryImage(index) {
    // Show confirmation popup
    const popup = $(`
        <div class="nig_popup_overlay">
            <div class="nig_confirm_popup">
                <div class="nig_confirm_header">
                    <i class="fa-solid fa-trash"></i>
                    <span>Delete Image?</span>
                </div>
                <div class="nig_confirm_body">
                    Are you sure you want to delete this image from the gallery?
                </div>
                <div class="nig_confirm_footer">
                    <div class="menu_button nig_confirm_cancel">Cancel</div>
                    <div class="menu_button nig_confirm_delete">Delete</div>
                </div>
            </div>
        </div>
    `);

    popup.on('click', '.nig_confirm_cancel', function() {
        popup.remove();
    });

    popup.on('click', '.nig_confirm_delete', function() {
        getSettings().gallery.splice(index, 1);
        saveSettingsDebounced();
        renderGallery();
        popup.remove();
        toastr.info('Image deleted.', 'Pawtrait');
    });

    popup.on('click', function(e) {
        if ($(e.target).hasClass('nig_popup_overlay')) {
            popup.remove();
        }
    });

    $('body').append(popup);
}
