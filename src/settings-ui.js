/** Fills the settings panel from saved settings. */

import {
    populateActiveCharacterDropdown,
    populateCharacterDropdown,
    populatePersonaDropdown,
    updateActiveCharactersList,
    updateSavedCharactersList,
    updateSavedPersonasList,
} from './characters.js';
import { renderGallery } from './gallery.js';
import { normalizeImageSizeOptionValue } from './image-options.js';
import { renderRuntimeLogs, scheduleRuntimeLogRender } from './logs.js';
import {
    fetchModelsFromAPI,
    updateModelInfo,
    updateStudioControlVisibility,
    updateStudioFormatBadge,
} from './models-ui.js';
import { getActiveProvider } from './providers/index.js';
import { defaultSettings, ensureSettings, getCurrentApiKey } from './settings.js';
import {
    populateStudioCharacterDropdown,
    populateStudioPersonaDropdown,
    renderStudioArtistsList,
    updateStudioCharactersList,
} from './studio.js';
import { fetchSummarizerModelsFromAPI, updateSummarizerModelListToggleButton } from './summarizer-models.js';

export async function loadSettings() {
    const s = ensureSettings();

    $('#nig_api_endpoint').val(s.api_endpoint);
    $('#nig_api_key').val(getCurrentApiKey());  // Show current provider's key
    $('#nig_aspect_ratio').val(s.aspect_ratio);
    const normalizedImageSize = normalizeImageSizeOptionValue(s.image_size) || defaultSettings.image_size;
    s.image_size = normalizedImageSize;
    $('#nig_image_size').val(normalizedImageSize);
    $('#nig_max_prompt_length').val(s.max_prompt_length);
    $('#nig_use_avatars').prop('checked', s.use_avatars);
    $('#nig_include_persona').prop('checked', s.include_persona !== false);
    $('#nig_include_descriptions').prop('checked', s.include_descriptions);
    $('#nig_use_previous_image').prop('checked', s.use_previous_image);
    $('#nig_message_depth').val(s.message_depth);
    $('#nig_message_depth_value').text(s.message_depth);
    $('#nig_system_instruction').val(s.system_instruction);
    $('#nig_summarizer_model').val(s.summarizer_model);
    $('#nig_summarizer_system_prompt_template').val(
        (typeof s.summarizer_system_prompt_template === 'string' && s.summarizer_system_prompt_template.trim().length > 0)
            ? s.summarizer_system_prompt_template
            : defaultSettings.summarizer_system_prompt_template
    );
    $('#nig_auto_summarize').prop('checked', s.auto_summarize);
    updateSummarizerModelListToggleButton();
    $('#nig_log_autoscroll').prop('checked', s.log_autoscroll !== false);
    $('#nig_log_level_filter').val('all');
    scheduleRuntimeLogRender();

    // Character description settings
    populateCharacterDropdown();
    populateActiveCharacterDropdown();
    populatePersonaDropdown();
    updateSavedCharactersList();
    updateActiveCharactersList();
    updateSavedPersonasList();

    // Provider
    $('#nig_provider').val(s.provider || defaultSettings.provider);

    // Show/hide endpoint URL field (only for custom)
    if (s.provider === 'custom') {
        $('#nig_endpoint_field').show();
    } else {
        $('#nig_endpoint_field').hide();
    }
    $('#nig_novelai_key_hint').toggle(s.provider === 'novelai');

    // Auto-fetch models if API key is set or provider doesn't require one
    const provider = getActiveProvider();
    if (getCurrentApiKey() || provider.listsModelsWithoutKey) {
        // Fetch both image and chat model lists silently (if available)
        await fetchModelsFromAPI(true); // Silent mode - no toasts on load
        await fetchSummarizerModelsFromAPI(true);
        // Model will be restored by updateModelDropdown/updateSummarizerDropdown using saved setting
    } else {
        // No API key - just show placeholder
        $('#nig_model').val(s.model);
    }

    // Studio settings
    $('#nig_studio_prompt').val(s.studio_prompt || '');
    $('#nig_studio_char_count').text((s.studio_prompt || '').length);
    $('#nig_studio_negative_prompt').val(s.studio_negative_prompt || '');
    $('#nig_studio_aspect_ratio').val(s.studio_aspect_ratio || '1:1');
    $('#nig_studio_image_size').val(s.studio_image_size || '1K');
    $('#nig_studio_style_prefix').val(s.studio_style_prefix ?? defaultSettings.studio_style_prefix);
    renderStudioArtistsList();
    $('#nig_studio_max_prompt_length').val(s.studio_max_prompt_length || 1000);
    $('#nig_studio_include_descriptions').prop('checked', s.studio_include_descriptions !== false);
    $('#nig_studio_use_avatars').prop('checked', !!s.studio_use_avatars);
    $('#nig_studio_steps').val(s.studio_steps || 28);
    $('#nig_studio_steps_value').text(s.studio_steps || 28);
    $('#nig_studio_guidance').val(s.studio_guidance || 5);
    $('#nig_studio_guidance_value').text(s.studio_guidance || 5);
    $('#nig_studio_seed').val(s.studio_seed ?? -1);
    $('#nig_studio_sampler').val(s.studio_sampler || 'euler_ancestral');
    if (s.studio_last_seed !== null && s.studio_last_seed !== undefined) {
        $('#nig_studio_last_seed').text(`Last: ${s.studio_last_seed}`).show();
    }
    populateStudioCharacterDropdown();
    updateStudioCharactersList();
    $('#nig_studio_include_persona').prop('checked', s.studio_include_persona !== false);
    populateStudioPersonaDropdown();
    $('#nig_studio_enhance_system_prompt').val(s.studio_enhance_system_prompt || defaultSettings.studio_enhance_system_prompt);
    $('#nig_studio_enhance_system_prompt_nai').val(s.studio_enhance_system_prompt_nai || defaultSettings.studio_enhance_system_prompt_nai);
    $('#nig_studio_enhance_length').val(s.studio_enhance_length || 'detailed');

    updateModelInfo();
    updateStudioFormatBadge();
    renderGallery();
}

export function bindTabEvents() {
    $('.nig_tab').on('click', function() {
        const tab = $(this).data('tab');
        $('.nig_tab').removeClass('active');
        $(this).addClass('active');
        $('.nig_tab_content').removeClass('active');
        $(`.nig_tab_content[data-tab="${tab}"]`).addClass('active');
        if (tab === 'logs') {
            renderRuntimeLogs();
        }
        if (tab === 'studio') {
            populateStudioCharacterDropdown();
            populateStudioPersonaDropdown();
            updateStudioControlVisibility();
            updateStudioCharactersList();
        }
    });
}
