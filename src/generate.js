/** Painting from chat: its settings, quick paint and /pawtrait. */

import { saveSettings, saveSettingsDebounced } from './host.js';
import { getCharacterAvatar, getUserAvatar } from './characters.js';
import { showErrorPopup } from './error-popup.js';
import { addToGallery, clearGallery, getPreviousImage } from './gallery.js';
import { normalizeAspectRatioValue } from './image-options.js';
import { buildImageRequest, requireApiAccess, sendImageRequest } from './image-request.js';
import { addRuntimeLog } from './logs.js';
import {
    getEffectiveAspectRatioForModel,
    getEffectiveModelSizeOption,
    getModelRuntimeProfile,
} from './model-profile.js';
import { updateGenerationControlOptions } from './models-ui.js';
import { buildPromptText, getRecentMessages } from './prompt.js';
import { defaultSettings, extensionName, getSettings } from './settings.js';

async function generateImage() {
    const settings = getSettings();
    const recentMessages = getRecentMessages(settings.message_depth || 1);
    addRuntimeLog('info', 'Quick generate requested', {
        depth: settings.message_depth || 1,
        recentMessageCount: recentMessages.length,
    });

    if (recentMessages.length === 0) {
        toastr.warning('No message found.', 'Pawtrait');
        return;
    }

    const btn = $('#nig_generate_btn');
    btn.addClass('generating').find('i').removeClass('fa-image').addClass('fa-spinner fa-spin');

    const lastMsg = recentMessages[recentMessages.length - 1];
    const sender = `${lastMsg.name}`;
    addRuntimeLog('debug', 'Quick generate using latest message', {
        sender,
        messageLength: String(lastMsg.text || '').length,
        messagePreview: String(lastMsg.text || '').substring(0, 1000),
    });

    try {
        const result = await generateImageFromPrompt(lastMsg.text, sender, null);
        if (result) {
            $('#nig_preview_image').attr('src', `data:${result.mimeType};base64,${result.imageData}`);
            $('#nig_preview_container').show();
            await addToGallery(result.imageData, result.prompt);
        }
    } catch (error) {
        console.error(`[${extensionName}] Error:`, error);
        addRuntimeLog('error', 'Quick generate failed', { error });
        showErrorPopup('Generation Failed', error.message);
    } finally {
        btn.removeClass('generating').find('i').removeClass('fa-spinner fa-spin').addClass('fa-image');
    }
}

export async function slashCommandHandler(args, prompt) {
    const trimmedPrompt = String(prompt).trim();
    if (!trimmedPrompt) {
        toastr.warning('Please provide a prompt.', 'Pawtrait');
        return '';
    }
    addRuntimeLog('info', 'Slash command generate requested', {
        promptLength: trimmedPrompt.length,
        promptPreview: trimmedPrompt.substring(0, 1000),
    });

    try {
        const result = await generateImageFromPrompt(trimmedPrompt, null, null);
        if (result) {
            $('#nig_preview_image').attr('src', `data:${result.mimeType};base64,${result.imageData}`);
            $('#nig_preview_container').show();
            await addToGallery(result.imageData, result.prompt);
            return `data:${result.mimeType};base64,${result.imageData}`;
        }
    } catch (error) {
        addRuntimeLog('error', 'Slash command generate failed', { error });
        showErrorPopup('Generation Failed', error.message);
    }
    return '';
}

export function bindGenerationEvents() {
    // Generation Settings
    $('#nig_aspect_ratio').on('change', function() {
        const settings = getSettings();
        const selected = normalizeAspectRatioValue($(this).val());
        const effective = getEffectiveAspectRatioForModel(selected, settings.model);
        $(this).val(effective);
        settings.aspect_ratio = effective;
        updateGenerationControlOptions(); // Some models offer different sizes per ratio
        saveSettingsDebounced();
    });

    $('#nig_image_size').on('change', function() {
        const settings = getSettings();
        const profile = getModelRuntimeProfile(settings.model);
        const imageSize = getEffectiveModelSizeOption(profile, $(this).val(), settings.aspect_ratio);
        if (!imageSize) return;
        $(this).val(imageSize);
        settings.image_size = imageSize;
        saveSettingsDebounced();
    });

    $('#nig_max_prompt_length').on('change', function() {
        let v = parseInt($(this).val(), 10);
        if (isNaN(v) || v < 100) v = 100;
        if (v > 5000) v = 5000;
        $(this).val(v);
        getSettings().max_prompt_length = v;
        saveSettingsDebounced();
    });

    $('#nig_use_avatars').on('change', function() {
        getSettings().use_avatars = $(this).prop('checked');
        saveSettingsDebounced();
    });

    $('#nig_include_persona').on('change', function() {
        getSettings().include_persona = $(this).prop('checked');
        // Save immediately so a page refresh right after toggling doesn't lose the change.
        saveSettings();
    });

    $('#nig_include_descriptions').on('change', function() {
        getSettings().include_descriptions = $(this).prop('checked');
        saveSettingsDebounced();
    });

    $('#nig_use_previous_image').on('change', function() {
        getSettings().use_previous_image = $(this).prop('checked');
        saveSettingsDebounced();
    });

    // Message depth slider
    $('#nig_message_depth').on('input', function() {
        $('#nig_message_depth_value').text($(this).val());
    });

    $('#nig_message_depth').on('change', function() {
        let v = parseInt($(this).val(), 10);
        if (isNaN(v) || v < 1) v = 1;
        if (v > 10) v = 10;
        $(this).val(v);
        $('#nig_message_depth_value').text(v);
        getSettings().message_depth = v;
        saveSettingsDebounced();
    });

    $('#nig_system_instruction').on('input', function() {
        getSettings().system_instruction = $(this).val();
        saveSettingsDebounced();
    });

    $('#nig_reset_instruction').on('click', function() {
        getSettings().system_instruction = defaultSettings.system_instruction;
        $('#nig_system_instruction').val(defaultSettings.system_instruction);
        saveSettingsDebounced();
        toastr.info('Reset to default.', 'Pawtrait');
    });

    // Buttons
    $('#nig_generate_btn').on('click', generateImage);
    $('#nig_clear_gallery').on('click', clearGallery);
}

export function bindPromptPreview() {
    $('#nig_test_prompt_btn').on('click', async function() {
        const settings = getSettings();
        const recentMessages = getRecentMessages(settings.message_depth || 1);

        if (recentMessages.length === 0) {
            toastr.warning('No message found.', 'Pawtrait');
            return;
        }

        const lastMsg = recentMessages[recentMessages.length - 1];
        const promptText = await buildPromptText(lastMsg.text, lastMsg.name, null);

        $('#nig_prompt_preview').val(promptText);
        $('#nig_prompt_preview_block').show();
        toastr.info(`Prompt: ${promptText.length} chars`, 'Pawtrait');
    });
}

/** Generates with the settings for painting from chat from a finished prompt. */
export async function generateImageWithOptions(prompt, references = []) {
    requireApiAccess();
    const settings = getSettings();
    return sendImageRequest(buildImageRequest({
        prompt,
        references,
        aspectRatio: settings.aspect_ratio,
        imageSize: settings.image_size,
    }));
}

/** Builds the prompt and reference images from the settings for painting from chat, then generates. The result includes the prompt. */
async function generateImageFromPrompt(text, sender = null, messageId = null) {
    requireApiAccess();
    const settings = getSettings();
    const prompt = await buildPromptText(text, sender, messageId);
    const references = [];

    if (settings.use_avatars) {
        const avatars = [
            await getCharacterAvatar(),
            settings.include_persona !== false ? await getUserAvatar() : null,
        ];
        for (const avatar of avatars) {
            if (avatar) references.push(`data:${avatar.mimeType};base64,${avatar.data}`);
        }
    }
    if (settings.use_previous_image) {
        const previous = await getPreviousImage();
        if (previous) references.push(previous);
    }

    return { ...await generateImageWithOptions(prompt, references), prompt };
}
