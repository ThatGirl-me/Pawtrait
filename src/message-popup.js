/** The paw button on messages and its popup. */

import {
    appendMediaToMessage,
    getContext,
    MEDIA_DISPLAY,
    MEDIA_SOURCE,
    MEDIA_TYPE,
    name1,
    saveBase64AsFile,
    saveChatConditional,
    SCROLL_BEHAVIOR,
} from './host.js';
import {
    getActiveCharacterNames,
    getCharacterAvatar,
    getCharacterAvatarByName,
    getEffectiveCharacterDescriptionByName,
    getUserAvatar,
} from './characters.js';
import { showErrorPopup } from './error-popup.js';
import { addToGallery, getGalleryImageSrc, getPreviousImage } from './gallery.js';
import { generateImageWithOptions } from './generate.js';
import { addRuntimeLog } from './logs.js';
import { summarizeWithAI } from './prompt.js';
import { extensionName, getSettings } from './settings.js';
import { cleanText, detectImageType, escapeHtml } from './util.js';

function injectMessageButton(messageId) {
    const el = $(`.mes[mesid="${messageId}"]`);
    if (el.length === 0) return;

    const buttons = el.find('.extraMesButtons');
    if (buttons.length === 0 || buttons.find('.nig_message_edit').length > 0) return;

    // Edit & generate button (paw icon)
    const editBtn = $(`<div title="Pawtrait 🐾" class="mes_button nig_message_edit fa-solid fa-paw"></div>`);

    const after = buttons.find('.cig_message_gen, .sd_message_gen').first();
    if (after.length) {
        after.after(editBtn);
    } else {
        buttons.prepend(editBtn);
    }
}

export function injectAllMessageButtons() {
    $('.mes').each(function() {
        const id = $(this).attr('mesid');
        if (id !== undefined) injectMessageButton(Number(id));
    });
}

async function showEditGeneratePopup(messageId) {
    const context = getContext();
    const settings = getSettings();

    const message = context.chat[messageId];

    if (!message?.mes) {
        toastr.warning('No message content found.', 'Pawtrait');
        return;
    }
    addRuntimeLog('info', 'Opened Edit & Generate popup', {
        messageId,
        messageLength: String(message.mes || '').length,
        messagePreview: String(message.mes || '').substring(0, 1000),
        model: settings.model,
        provider: settings.provider,
    });
    const charName = context.name2 || 'Character';
    const userName = name1 || 'User';

    // Get the full cleaned message (no truncation)
    const fullCleanedMessage = cleanText(message.mes);

    // Build the initial prompt with full message
    let initialPrompt = '';
    if (settings.system_instruction) {
        initialPrompt = settings.system_instruction + '\n\n';
    }
    initialPrompt += fullCleanedMessage;

    // Get avatars
    const charAvatar = await getCharacterAvatar();
    const userAvatar = settings.include_persona !== false ? await getUserAvatar() : null;

    // Active characters can be used as extra references in Edit & Generate
    const activeCharNames = getActiveCharacterNames().filter(name => name && name !== charName);
    const activeCharacterRefs = (await Promise.all(activeCharNames.map(async (name) => {
        const avatar = await getCharacterAvatarByName(name);
        const description = getEffectiveCharacterDescriptionByName(name);
        return { name, avatar, description };
    }))).filter(item => item.avatar || item.description);

    const hasAnyReferenceOption = !!charAvatar || !!userAvatar || activeCharacterRefs.length > 0 || settings.gallery?.length > 0;
    const activeReferenceOptionsHtml = activeCharacterRefs.map(ref => `
        <label class="nig_avatar_option nig_active_avatar_option">
            <input type="checkbox" class="nig_include_active_char" data-char-name="${escapeHtml(ref.name)}" />
            ${ref.avatar ? `<img src="data:${ref.avatar.mimeType};base64,${ref.avatar.data}" />` : '<div class="nig_avatar_placeholder"><i class="fa-solid fa-user"></i></div>'}
            <span>${escapeHtml(ref.name)}</span>
        </label>
    `).join('');

    const popup = $(`
        <div class="nig_edit_overlay">
            <div class="nig_edit_popup">
                <div class="nig_edit_header">
                    <span><i class="fa-solid fa-wand-magic-sparkles"></i> Edit & Generate</span>
                    <i class="fa-solid fa-xmark nig_edit_close"></i>
                </div>
                <div class="nig_edit_body">
                    <div class="nig_edit_section">
                        <label>Prompt</label>
                        <textarea id="nig_edit_prompt" class="text_pole" rows="8">${escapeHtml(initialPrompt)}</textarea>
                        <div class="nig_edit_prompt_actions">
                            <small class="nig_hint">Characters: <span id="nig_edit_char_count">${initialPrompt.length}</span></small>
                            <div class="nig_edit_buttons">
                                <div id="nig_summarize_btn" class="menu_button menu_button_icon nig_small_btn" title="Use AI to create image prompt">
                                    <i class="fa-solid fa-robot"></i> Summarize
                                </div>
                                <div id="nig_reset_prompt_btn" class="menu_button menu_button_icon nig_small_btn" title="Reset to original">
                                    <i class="fa-solid fa-rotate-left"></i>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="nig_edit_section">
                        <label>Include Reference Images</label>
                        <div class="nig_avatar_options">
                            ${charAvatar ? `
                            <label class="nig_avatar_option">
                                <input type="checkbox" id="nig_include_char" ${settings.provider === 'novelai' ? '' : 'checked'} />
                                <img src="data:${charAvatar.mimeType};base64,${charAvatar.data}" />
                                <span>${escapeHtml(charName)}</span>
                            </label>
                            ` : ''}
                            ${userAvatar ? `
                            <label class="nig_avatar_option">
                                <input type="checkbox" id="nig_include_user" />
                                <img src="data:${userAvatar.mimeType};base64,${userAvatar.data}" />
                                <span>${escapeHtml(userName)}</span>
                            </label>
                            ` : ''}
                            ${activeReferenceOptionsHtml}
                            ${settings.gallery?.length > 0 ? `
                            <label class="nig_avatar_option">
                                <input type="checkbox" id="nig_include_prev" />
                                <img src="${escapeHtml(getGalleryImageSrc(settings.gallery[0]))}" />
                                <span>Previous</span>
                                </label>
                            ` : ''}
                        </div>
                        ${activeCharacterRefs.length > 0 ? '<small class="nig_hint">Selected active characters also add their visual descriptions to the prompt.</small>' : ''}
                        ${!hasAnyReferenceOption ? '<small class="nig_hint">No avatars available</small>' : ''}
                        <small class="nig_hint nig_warning">⚠️ Reference images only work with compatible models (flux-kontext, gpt-4o-image, etc.)</small>
                    </div>

                    <div class="nig_edit_section">
                        <label>Model: <strong>${escapeHtml(settings.model)}</strong></label>
                    </div>
                </div>
                <div class="nig_edit_footer">
                    <div class="menu_button nig_edit_cancel">Cancel</div>
                    <div class="menu_button menu_button_icon nig_edit_generate">
                        <i class="fa-solid fa-image"></i>
                        <span>Generate</span>
                    </div>
                </div>
            </div>
        </div>
    `);

    // Store original message for reset
    const originalMessage = message.mes;

    // Update char count on input
    popup.find('#nig_edit_prompt').on('input', function() {
        popup.find('#nig_edit_char_count').text($(this).val().length);
    });

    // Reset prompt button
    popup.find('#nig_reset_prompt_btn').on('click', function(e) {
        e.stopPropagation();
        const resetPrompt = settings.system_instruction ? settings.system_instruction + '\n\n' : '';
        popup.find('#nig_edit_prompt').val(resetPrompt + cleanText(originalMessage));
        popup.find('#nig_edit_char_count').text(popup.find('#nig_edit_prompt').val().length);
    });

    // Summarize with AI button
    popup.find('#nig_summarize_btn').on('click', async function(e) {
        e.stopPropagation();

        const btn = $(this);
        // Prevent double-firing
        if (btn.hasClass('disabled')) return;
        btn.addClass('disabled');

        btn.find('i').removeClass('fa-robot').addClass('fa-spinner fa-spin');
        btn.css('pointer-events', 'none');

        try {
            const selectedAdditionalCharacters = [];
            popup.find('.nig_include_active_char:checked').each(function() {
                const activeName = String($(this).attr('data-char-name') || '').trim();
                if (!activeName) return;

                const activeRef = activeCharacterRefs.find(ref => ref.name === activeName);
                if (!activeRef) return;

                selectedAdditionalCharacters.push({
                    name: activeName,
                    description: activeRef.description || '',
                });
            });
            addRuntimeLog('debug', 'Edit popup summarize requested', {
                messageId,
                additionalCharacters: selectedAdditionalCharacters.map(item => item.name),
            });

            const summary = await summarizeWithAI(originalMessage, charName, userName, selectedAdditionalCharacters);
            let newPrompt = settings.system_instruction ? settings.system_instruction + '\n\n' : '';
            newPrompt += summary;
            popup.find('#nig_edit_prompt').val(newPrompt);
            popup.find('#nig_edit_char_count').text(newPrompt.length);
            toastr.success('Prompt summarized!', 'Pawtrait');
        } catch (error) {
            console.error(`[${extensionName}] Summarize error:`, error);
            addRuntimeLog('error', 'Edit popup summarize failed', {
                messageId,
                error,
            });
            toastr.error(`Summarize failed: ${error.message}`, 'Pawtrait');
        } finally {
            btn.find('i').removeClass('fa-spinner fa-spin').addClass('fa-robot');
            btn.css('pointer-events', '');
            btn.removeClass('disabled');
        }
    });

    // Close handlers
    popup.on('click', '.nig_edit_close, .nig_edit_cancel', function(e) {
        e.stopPropagation();
        popup.remove();
    });

    // Generate handler
    popup.on('click', '.nig_edit_generate', async function(e) {
        e.stopPropagation();

        // Prevent double-firing
        const btn = $(this);
        if (btn.hasClass('disabled')) return;
        btn.addClass('disabled');

        const promptText = popup.find('#nig_edit_prompt').val().trim();

        if (!promptText) {
            toastr.warning('Please enter a prompt.', 'Pawtrait');
            btn.removeClass('disabled');
            return;
        }

        btn.find('i').removeClass('fa-image').addClass('fa-spinner fa-spin');
        btn.css('pointer-events', 'none');

        try {
            // Build custom image data URLs based on selections
            let finalPrompt = promptText;
            const imageDataUrls = [];

            if (popup.find('#nig_include_char').prop('checked') && charAvatar) {
                imageDataUrls.push(`data:${charAvatar.mimeType};base64,${charAvatar.data}`);
            }
            if (popup.find('#nig_include_user').prop('checked') && userAvatar) {
                imageDataUrls.push(`data:${userAvatar.mimeType};base64,${userAvatar.data}`);
            }
            if (popup.find('#nig_include_prev').prop('checked')) {
                const previous = await getPreviousImage();
                if (previous) imageDataUrls.push(previous);
            }

            // Add active character references and descriptions
            const selectedActiveNames = [];
            popup.find('.nig_include_active_char:checked').each(function() {
                const activeName = String($(this).attr('data-char-name') || '').trim();
                if (activeName) selectedActiveNames.push(activeName);
            });

            if (selectedActiveNames.length > 0) {
                const activeDescriptionParts = [];

                for (const activeName of selectedActiveNames) {
                    const activeRef = activeCharacterRefs.find(ref => ref.name === activeName);
                    if (!activeRef) continue;

                    if (activeRef.avatar) {
                        imageDataUrls.push(`data:${activeRef.avatar.mimeType};base64,${activeRef.avatar.data}`);
                    }
                    if (activeRef.description) {
                        activeDescriptionParts.push(`${activeName}: ${activeRef.description}`);
                    }
                }

                if (activeDescriptionParts.length > 0) {
                    finalPrompt = `${promptText}\n\nReference characters:\n${activeDescriptionParts.join('\n\n')}`;
                }
            }
            addRuntimeLog('debug', 'Edit popup generate payload assembled', {
                messageId,
                selectedActiveNames,
                referenceImageCount: imageDataUrls.length,
                finalPromptLength: finalPrompt.length,
                finalPrompt,
            });

            // Generate with custom prompt and selected images
            const result = await generateImageWithOptions(finalPrompt, imageDataUrls);

            if (result) {
                // Save to message
                const messageElement = $(`.mes[mesid="${messageId}"]`);
                const filePath = await saveBase64AsFile(result.imageData, extensionName, `nig_${Date.now()}`, detectImageType(result.imageData).extension);

                if (!message.extra) message.extra = {};
                if (!Array.isArray(message.extra.media)) message.extra.media = [];
                if (!message.extra.media_display) message.extra.media_display = MEDIA_DISPLAY.GALLERY;

                message.extra.media.push({
                    url: filePath,
                    type: MEDIA_TYPE.IMAGE,
                    title: finalPrompt.substring(0, 100),
                    source: MEDIA_SOURCE.GENERATED,
                    skipPrompt: true,
                });
                message.extra.media_index = message.extra.media.length - 1;
                message.extra.inline_image = true;

                appendMediaToMessage(message, messageElement, SCROLL_BEHAVIOR.KEEP);
                await saveChatConditional();
                await addToGallery(result.imageData, finalPrompt, messageId);

                popup.remove();
                toastr.success('Image generated!', 'Pawtrait');
            }
        } catch (error) {
            console.error(`[${extensionName}] Error:`, error);
            addRuntimeLog('error', 'Edit popup generate failed', {
                messageId,
                error,
            });
            showErrorPopup('Generation Failed', error.message);
        } finally {
            btn.find('i').removeClass('fa-spinner fa-spin').addClass('fa-image');
            btn.css('pointer-events', '');
            btn.removeClass('disabled');
        }
    });

    // Remove any existing edit popup first
    $('.nig_edit_overlay').remove();

    $('body').append(popup);

    // Attach overlay close handler after a small delay to prevent immediate closure
    setTimeout(() => {
        popup.on('click', function(e) {
            if ($(e.target).hasClass('nig_edit_overlay')) {
                popup.remove();
            }
        });
    }, 100);
}

export function bindMessageButton() {
    $(document).on('click', '.nig_message_edit', async function(e) {
        e.preventDefault();
        e.stopPropagation();
        const messageElement = $(this).closest('.mes');
        const messageId = Number(messageElement.attr('mesid'));
        await showEditGeneratePopup(messageId);
    });
}
