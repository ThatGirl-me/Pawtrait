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
    loadCharacterCards,
} from './characters.js';
import { showErrorPopup } from './error-popup.js';
import { getFaceHtml } from './faces.js';
import { addToGallery, getGalleryImageSrc, getPreviousImage } from './gallery.js';
import { generateImageWithOptions } from './generate.js';
import { addRuntimeLog } from './logs.js';
import { getModelRuntimeProfile } from './model-profile.js';
import { getSceneCharacters, summarizeWithAI, toScene } from './prompt.js';
import { describePerson, fitDescriptions } from './prompts.js';
import { defaultSettings, extensionName, getSettings } from './settings.js';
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
    addRuntimeLog('info', 'Opened message popup', {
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

    // Active characters can be used as extra references here
    const activeCharNames = getActiveCharacterNames().filter(name => name && name !== charName);
    await loadCharacterCards(activeCharNames);
    const activeCharacterRefs = (await Promise.all(activeCharNames.map(async (name) => {
        const avatar = await getCharacterAvatarByName(name);
        const description = getEffectiveCharacterDescriptionByName(name);
        return { name, avatar, description };
    }))).filter(item => item.avatar || item.description);

    // One round picture per person, with a hidden checkbox that holds the choice.
    const getOption = (attributes, name, src) => `
        <label class="nig_face">
            <input type="checkbox" ${attributes} />
            ${getFaceHtml(name, src)}
        </label>`;
    const getAvatarSrc = avatar => (avatar ? `data:${avatar.mimeType};base64,${avatar.data}` : '');
    const previousItem = settings.gallery?.[0];
    const options = [
        charAvatar && getOption(`id="nig_include_char" ${settings.provider === 'novelai' ? '' : 'checked'}`, charName, getAvatarSrc(charAvatar)),
        userAvatar && getOption('id="nig_include_user"', userName, getAvatarSrc(userAvatar)),
        ...activeCharacterRefs.map(ref => (
            getOption(`class="nig_include_active_char" data-char-name="${escapeHtml(ref.name)}"`, ref.name, getAvatarSrc(ref.avatar))
        )),
        previousItem && getOption('id="nig_include_prev"', 'Last picture', getGalleryImageSrc(previousItem)),
    ].filter(Boolean);
    const { supportsImageInput } = getModelRuntimeProfile(settings.model);
    const hints = [
        options.length === 0 && 'No pictures available.',
        activeCharacterRefs.length > 0 && 'Extra faces also add their descriptions to the prompt.',
        options.length > 0 && settings.model && !supportsImageInput && `${settings.model} does not accept reference pictures.`,
    ].filter(Boolean);

    const popup = $(`
        <div class="nig_ui nig_edit_overlay">
            <div class="nig_sheet nig_edit_popup" role="dialog" aria-modal="true" aria-label="Paint this message">
                <div class="nig_sheet_head">
                    <span><i class="fa-solid fa-paw"></i> Paint this message</span>
                    <button type="button" class="nig_btn nig_icon_btn nig_edit_close" title="Close" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="nig_sheet_body">
                    <div class="nig_card nig_prompt_card">
                        <label class="nig_title" for="nig_edit_prompt">What should I paint?</label>
                        <textarea id="nig_edit_prompt" class="nig_input" rows="8">${escapeHtml(initialPrompt)}</textarea>
                        <div class="nig_row">
                            <small class="nig_hint"><span id="nig_edit_char_count">${initialPrompt.length}</span> characters</small>
                            <span class="nig_spacer"></span>
                            <button type="button" id="nig_reset_prompt_btn" class="nig_btn nig_icon_btn" title="Back to the message text" aria-label="Back to the message text"><i class="fa-solid fa-rotate-left"></i></button>
                            <button type="button" id="nig_summarize_btn" class="nig_btn nig_soft" title="Let AI turn the message into an image prompt"><i class="fa-solid fa-wand-magic-sparkles"></i><span>Summarize</span></button>
                        </div>
                    </div>
                    <div>
                        <h4 class="nig_title">Show the model these pictures</h4>
                        <div class="nig_faces">${options.join('')}</div>
                        ${hints.map(hint => `<small class="nig_hint">${escapeHtml(hint)}</small>`).join('')}
                    </div>
                </div>
                <div class="nig_sheet_foot">
                    <small class="nig_hint">${escapeHtml(settings.model)}</small>
                    <span class="nig_spacer"></span>
                    <button type="button" class="nig_btn nig_edit_cancel">Cancel</button>
                    <button type="button" class="nig_btn nig_paint nig_edit_generate"><i class="fa-solid fa-paintbrush"></i><span>Paint it</span></button>
                </div>
            </div>
        </div>
    `);

    // Store original message for reset
    const originalMessage = message.mes;
    // Extra characters that Summarize already described in the prompt
    let describedNames = [];

    // Update char count on input
    popup.find('#nig_edit_prompt').on('input', function() {
        popup.find('#nig_edit_char_count').text($(this).val().length);
    });

    // Reset prompt button
    popup.find('#nig_reset_prompt_btn').on('click', function(e) {
        e.stopPropagation();
        const resetPrompt = settings.system_instruction ? settings.system_instruction + '\n\n' : '';
        describedNames = [];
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

        btn.find('i').removeClass('fa-wand-magic-sparkles').addClass('fa-spinner fa-spin');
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
                    mustAppear: true,
                });
            });
            addRuntimeLog('debug', 'Edit popup summarize requested', {
                messageId,
                additionalCharacters: selectedAdditionalCharacters.map(item => item.name),
            });

            const [sceneCharacter] = getSceneCharacters([{ name: message.name, isUser: message.is_user }]);
            const summary = await summarizeWithAI(toScene([{ name: message.name || sceneCharacter, text: originalMessage }]), sceneCharacter, userName, selectedAdditionalCharacters);
            let newPrompt = settings.system_instruction ? settings.system_instruction + '\n\n' : '';
            newPrompt += summary;
            describedNames = selectedAdditionalCharacters.map(item => item.name);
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
            btn.find('i').removeClass('fa-spinner fa-spin').addClass('fa-wand-magic-sparkles');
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

        btn.find('i').removeClass('fa-paintbrush').addClass('fa-spinner fa-spin');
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
                    if (activeRef.description && !describedNames.includes(activeName)) {
                        activeDescriptionParts.push(describePerson(activeName, activeRef.description, userName));
                    }
                }

                if (activeDescriptionParts.length > 0) {
                    // Image models get what fits. The text model has read the whole descriptions.
                    const room = (settings.max_prompt_length || defaultSettings.max_prompt_length) - promptText.length;
                    const { descriptions, isCut } = fitDescriptions(activeDescriptionParts, Math.max(room, 500 * activeDescriptionParts.length));
                    finalPrompt = `${promptText}\n\nReference characters:\n${descriptions.join('\n\n')}`;
                    if (isCut) toastr.info('Character descriptions were shortened to fit. Summarize picks out what matters.', 'Pawtrait');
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
                    title: finalPrompt,
                    source: MEDIA_SOURCE.GENERATED,
                    skipPrompt: true,
                });
                message.extra.media_index = message.extra.media.length - 1;
                message.extra.inline_image = true;

                appendMediaToMessage(message, messageElement, SCROLL_BEHAVIOR.KEEP);
                await saveChatConditional();
                await addToGallery(result.imageData, finalPrompt, { messageId });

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
            btn.find('i').removeClass('fa-spinner fa-spin').addClass('fa-paintbrush');
            btn.css('pointer-events', '');
            btn.removeClass('disabled');
        }
    });

    // Remove any existing edit popup first
    $('.nig_edit_overlay').remove();

    $('body').append(popup);

    popup.on('click', function(e) {
        if ($(e.target).hasClass('nig_edit_overlay')) {
            popup.remove();
        }
    });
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
