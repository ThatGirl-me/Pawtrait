/** The Pawtrait panel itself: tabs, the large window, colors, and the shape buttons. */

import { saveSettingsDebounced } from './host.js';
import { renderRuntimeLogs } from './logs.js';
import { getActiveProvider } from './providers/index.js';
import { getCurrentApiKey, getSettings } from './settings.js';
import { escapeHtml } from './util.js';

// ── Tabs ──

export function openTab(name) {
    $('.nig_tab').each(function() {
        const isActive = $(this).data('tab') === name;
        $(this).toggleClass('active', isActive).attr('aria-selected', String(isActive));
    });
    $('.nig_tab_content').each(function() {
        $(this).toggleClass('active', $(this).data('tab') === name);
    });
    if (name === 'settings') renderRuntimeLogs();
}

// ── Large window ──

export function openWindow() {
    if ($('.nig_window').length) return;
    const overlay = $('<div class="nig_ui nig_window" role="dialog" aria-modal="true" aria-label="Pawtrait"></div>');
    overlay.on('mousedown', event => {
        if (event.target === overlay[0]) closeWindow();
    });
    // The same panel moves into the window, so everything typed stays.
    overlay.append($('#nig_panel'));
    $('body').append(overlay);
    $('#nig_window_btn').html('<i class="fa-solid fa-xmark"></i><span>Close</span>').trigger('focus');
}

function closeWindow() {
    $('#nig_panel_home').append($('#nig_panel'));
    $('.nig_window').remove();
    $('#nig_window_btn').html('<i class="fa-solid fa-expand"></i><span>Open big</span>');
}

/** Shows the Create tab, in the large window if the panel is not visible. */
export function showCreateTab() {
    openTab('create');
    if (!$('#nig_panel').is(':visible')) openWindow();
}

// ── Colors ──

function usesLightText() {
    const probe = $('<span style="color: var(--SmartThemeBodyColor)"></span>').appendTo('body');
    const color = getComputedStyle(probe[0]).color;
    probe.remove();
    const scale = color.startsWith('color(') ? 255 : 1;
    const [red = 255, green = 255, blue = 255] = (color.replace(/^color\(\S+/, '').match(/[\d.]+/g) || []).map(value => value * scale);
    return red * 0.299 + green * 0.587 + blue * 0.114 > 128;
}

export function applyLook() {
    const { ui_look: look } = getSettings();
    const applied = ['day', 'night', 'match'].includes(look) ? look : usesLightText() ? 'night' : 'day';
    if (document.body.dataset.nigLook !== applied) document.body.dataset.nigLook = applied;
}

// ── Current model, and what is still missing ──

export function updatePanelStatus() {
    const { model } = getSettings();
    $('#nig_model_chip').text([getActiveProvider().name, model].filter(Boolean).join(' · '));
    $('#nig_setup_note').toggle(!getCurrentApiKey());
}

// ── Shape buttons ──

const SHAPES = [
    ['Tall', ['2:3', '3:4', '4:5', '9:16']],
    ['Square', ['1:1']],
    ['Wide', ['3:2', '4:3', '5:4', '16:9']],
];

function getShapeIcon(ratio) {
    const [width, height] = ratio.split(':').map(Number);
    const scale = 22 / Math.max(width, height);
    return `<span class="nig_shape_icon" style="width:${Math.round(width * scale)}px;height:${Math.round(height * scale)}px"></span>`;
}

/** Draws the shape buttons from the ratios that the model offers. The dropdown under More holds all of them. */
export function renderShapes() {
    const select = $('#nig_studio_aspect_ratio');
    const offered = select.find('option').get().map(option => option.value);
    const current = select.val();
    const buttons = SHAPES
        .map(([name, ratios]) => [name, ratios.includes(current) ? current : ratios.find(ratio => offered.includes(ratio))])
        .filter(([, ratio]) => ratio)
        .map(([name, ratio]) => `
            <button type="button" class="nig_shape" data-ratio="${escapeHtml(ratio)}" aria-pressed="${ratio === current}">
                ${getShapeIcon(ratio)}<span>${name} <small>${escapeHtml(ratio)}</small></span>
            </button>`);
    const isOther = !SHAPES.some(([, ratios]) => ratios.includes(current));
    const isOpen = $('#nig_studio_shape_more').css('display') !== 'none';
    $('#nig_studio_shapes').html(`${buttons.join('')}
        <button type="button" class="nig_shape" data-more aria-pressed="${isOther}" aria-expanded="${isOpen}">
            <i class="fa-solid fa-sliders"></i><span>More${isOther && current ? ` <small>${escapeHtml(current)}</small>` : ''}</span>
        </button>`);
}

export function bindPanelEvents() {
    $('.nig_tab').on('click', function() {
        openTab($(this).data('tab'));
    });

    $('#nig_window_btn').on('click', () => ($('.nig_window').length ? closeWindow() : openWindow()));
    // Capture, so that SillyTavern does not also react to the key.
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !$('.nig_window').length || $('.nig_edit_overlay, .nig_error_overlay').length) return;
        event.stopPropagation();
        if ($('.nig_popup_overlay').length) $('.nig_popup_overlay').remove();
        else closeWindow();
    }, true);

    $('#nig_setup_btn, #nig_model_chip').on('click', () => {
        openTab('settings');
        $(getCurrentApiKey() ? '#nig_model' : '#nig_api_key').trigger('focus');
    });
    $('#nig_api_key').on('input', updatePanelStatus);
    $('#nig_provider').on('change', updatePanelStatus);

    $('#nig_look').on('change', function() {
        getSettings().ui_look = $(this).val();
        applyLook();
        saveSettingsDebounced();
    });
    // The app's theme colors are style properties of the root element.
    new MutationObserver(applyLook).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });

    $('#nig_studio_shapes').on('click', '.nig_shape', function() {
        const ratio = $(this).attr('data-ratio');
        if (ratio) {
            $('#nig_studio_aspect_ratio').val(ratio).trigger('change');
        } else {
            $('#nig_studio_shape_more').toggle();
            renderShapes();
        }
        // The buttons were redrawn, so keep the keyboard where it was.
        $('#nig_studio_shapes').find(ratio ? `[data-ratio="${ratio}"]` : '[data-more]').trigger('focus');
    });

    $('#extensionsMenu').append(`
        <div id="nig_menu_item" class="list-group-item flex-container flexGap5 interactable" tabindex="0" title="Open Pawtrait in a large window">
            <div class="fa-solid fa-paw extensionsMenuExtensionButton"></div>
            <span>Pawtrait</span>
        </div>`);
    $('#nig_menu_item').on('click', openWindow);
}
