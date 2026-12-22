/** The Create tab, called Studio in the code and in saved settings. */

import { getAvatarPath, getBase64Async, getContext, name1, power_user, saveSettingsDebounced, user_avatar } from './host.js';
import {
    getAvailableCharacters,
    getCharacterAvatarByName,
    getCharacterByName,
    getCharacterCardDescription,
} from './characters.js';
import { askTextModel, getTextModelLabel, getTextModelProblem } from './chat-request.js';
import { showErrorPopup } from './error-popup.js';
import { getFaceHtml, getFaceUrl } from './faces.js';
import { addToGallery, getGalleryImageSrc, viewGalleryImage } from './gallery.js';
import { normalizeAspectRatioValue } from './image-options.js';
import { buildImageRequest, sendImageRequest } from './image-request.js';
import { addRuntimeLog } from './logs.js';
import { getEffectiveAspectRatioForModel, getModelRuntimeProfile, getPromptFormat } from './model-profile.js';
import { updateStudioControlVisibility } from './models-ui.js';
import {
    buildEnhanceRequest,
    buildNegativeRequest,
    builtInPrompts,
    cleanPromptAnswer,
    describePerson,
    fitDescriptions,
    readEnhanceAnswer,
    savePromptTemplate,
} from './prompts.js';
import { defaultSettings, extensionName, getCurrentApiKey, getSettings } from './settings.js';
import { cleanText, escapeHtml, hasOption } from './util.js';

// ── Studio Character Management ──
function populateStudioCharacterDropdown() {
    const select = $('#nig_studio_char_select');
    if (!select.length) return;

    const previousValue = select.val();
    select.empty();
    select.append('<option value="">Who else is in the picture?</option>');

    const settings = getSettings();
    const selectedNames = new Set(Array.isArray(settings.studio_selected_characters) ? settings.studio_selected_characters : []);
    const charList = getAvailableCharacters();

    if (charList.length > 0) {
        const sorted = [...charList].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        for (const char of sorted) {
            if (!char?.name) continue;
            if (selectedNames.has(char.name)) continue;
            select.append(`<option value="${escapeHtml(char.name)}">${escapeHtml(char.name)}</option>`);
        }
    }

    if (previousValue && hasOption(select, previousValue)) {
        select.val(previousValue);
    }
}

function addStudioCharacter(charName) {
    const name = String(charName || '').trim();
    if (!name) return false;

    const settings = getSettings();
    if (!Array.isArray(settings.studio_selected_characters)) settings.studio_selected_characters = [];
    if (settings.studio_selected_characters.includes(name)) return false;

    settings.studio_selected_characters.push(name);
    saveSettingsDebounced();
    updateStudioCharactersList();
    populateStudioCharacterDropdown();
    return true;
}

function removeStudioCharacter(charName) {
    const settings = getSettings();
    if (!Array.isArray(settings.studio_selected_characters)) return;
    settings.studio_selected_characters = settings.studio_selected_characters.filter(n => n !== charName);
    saveSettingsDebounced();
    updateStudioCharactersList();
    populateStudioCharacterDropdown();
}

// People stay in the row after being switched off, so they can be switched on again.
const shownNames = new Set();

/** Draws the row of faces: chosen characters, the character of this chat, and a persona. */
export function updateStudioCharactersList() {
    const container = $('#nig_studio_cast');
    if (!container.length) return;

    const settings = getSettings();
    const chosen = Array.isArray(settings.studio_selected_characters) ? settings.studio_selected_characters : [];
    const { characterId } = getContext();
    const names = new Set([...chosen, ...shownNames]);
    const current = getAvailableCharacters()[characterId]?.name;
    if (current) names.add(current);
    chosen.forEach(name => shownNames.add(name));

    const faces = [...names].map(name => {
        const character = getCharacterByName(name);
        const description = getEffectiveCharacterDescriptionForStudio(name);
        const title = !character ? 'This character no longer exists' : description.substring(0, 200) || 'No visual description yet. Add one in the Characters tab.';
        return `
            <button type="button" class="nig_face" data-name="${escapeHtml(name)}" aria-pressed="${chosen.includes(name)}" title="${escapeHtml(title)}">
                ${getFaceHtml(name, getFaceUrl('avatar', character?.avatar))}
            </button>`;
    });

    const personas = power_user.personas || {};
    const shownPersona = settings.studio_selected_persona || (personas[user_avatar] ? user_avatar : '');
    if (shownPersona) {
        const name = personas[shownPersona] || 'You';
        faces.push(`
            <button type="button" class="nig_face" data-persona="${escapeHtml(shownPersona)}" aria-pressed="${settings.studio_selected_persona === shownPersona}" title="Your persona">
                ${getFaceHtml(name, getFaceUrl('persona', shownPersona))}
            </button>`);
    }

    container.html(`${faces.join('')}
        <button type="button" class="nig_face nig_face_add" title="Add a character">
            <span class="nig_face_picture"><i class="fa-solid fa-plus"></i></span><span class="nig_face_name">Add</span>
        </button>`);
}

/** Refreshes everything that lists characters or personas in the Create tab. */
export function refreshStudioPeople() {
    populateStudioCharacterDropdown();
    populateStudioPersonaDropdown();
    updateStudioCharactersList();
}

let shownPicture = null;

/** Puts a gallery item on the easel. */
function showPicture(item, src) {
    shownPicture = item;
    $('#nig_studio_output_image').attr('src', src);
    $('#nig_studio_caption').text(item.prompt);
}

export function showNewestStudioPicture() {
    const item = (getSettings().gallery || []).find(({ source }) => source === 'studio');
    if (item) showPicture(item, getGalleryImageSrc(item));
}

export function renderStudioArtistsList() {
    const container = $('#nig_studio_artists_list');
    if (!container.length) return;

    container.empty();
    const settings = getSettings();
    const artists = Array.isArray(settings.studio_artists) ? settings.studio_artists : [];

    // Update label with count
    const label = $('#nig_studio_artist_label');
    label.text(artists.length > 0 ? `Artist / Style Tags (${artists.length})` : 'Artist / Style Tags');

    if (artists.length === 0) {
        container.html('');
        return;
    }

    for (const artist of artists) {
        container.append(`<button type="button" class="nig_chip nig_remove_artist" data-artist="${escapeHtml(artist)}" title="Remove">${escapeHtml(artist)} <i class="fa-solid fa-xmark"></i></button>`);
    }
}

function formatStudioArtistTags() {
    const settings = getSettings();
    const artists = Array.isArray(settings.studio_artists) ? settings.studio_artists : [];
    if (artists.length === 0) return '';

    const format = getPromptFormat();

    if (format === 'nai') {
        return artists.map(a => `artist:${a.toLowerCase()}`).join(', ');
    } else if (format === 'tags') {
        return artists.map(a => a.toLowerCase()).join(', ');
    } else {
        if (artists.length === 1) return `in the style of ${artists[0]}`;
        const last = artists[artists.length - 1];
        const rest = artists.slice(0, -1).join(', ');
        return `in the style of ${rest} and ${last}`;
    }
}

function populateStudioPersonaDropdown() {
    const select = $('#nig_studio_persona_select');
    select.empty();
    select.append('<option value="">-- None --</option>');
    const personas = power_user.personas || {};
    const sorted = Object.keys(personas).sort((a, b) =>
        (personas[a] || a).localeCompare(personas[b] || b));
    for (const key of sorted) {
        select.append(`<option value="${escapeHtml(key)}">${escapeHtml(personas[key] || key)}</option>`);
    }
    const saved = getSettings().studio_selected_persona;
    if (saved && hasOption(select, saved)) {
        select.val(saved);
    }
}

function getEffectiveCharacterDescriptionForStudio(charName) {
    const settings = getSettings();
    if (!charName) return '';

    if (settings.char_descriptions && settings.char_descriptions[charName]) {
        return cleanText(settings.char_descriptions[charName]).substring(0, 100000);
    }

    const cardDesc = getCharacterCardDescription(charName);
    return cardDesc ? cleanText(cardDesc).substring(0, 100000) : '';
}

function getStudioPersonaDescription(personaKey) {
    if (!personaKey) return '';
    const settings = getSettings();
    if (settings.persona_descriptions?.[personaKey]) {
        return cleanText(settings.persona_descriptions[personaKey]).substring(0, 100000);
    }
    const puDesc = power_user.persona_descriptions?.[personaKey];
    if (puDesc?.description) {
        return cleanText(puDesc.description).substring(0, 100000);
    }
    return '';
}

async function getStudioPersonaAvatar(personaKey) {
    if (!personaKey) return null;
    try {
        const avatarUrl = getAvatarPath(personaKey);
        if (!avatarUrl) return null;
        const response = await fetch(avatarUrl);
        if (!response.ok) return null;
        const blob = await response.blob();
        const base64 = await getBase64Async(blob);
        const parts = base64.split(',');
        const mimeType = parts[0]?.match(/data:([^;]+)/)?.[1] || 'image/png';
        const personaName = (power_user.personas || {})[personaKey] || 'User';
        return { mimeType, data: parts[1] || base64, name: personaName };
    } catch (error) {
        console.warn(`[${extensionName}] Error fetching persona avatar:`, error);
        return null;
    }
}

/** Everyone switched on in the row of faces, with the text that describes them. */
function getStudioPeople() {
    const settings = getSettings();
    const userName = (power_user.personas || {})[settings.studio_selected_persona] || name1 || 'User';
    const people = (settings.studio_selected_characters || []).map(name => (
        { name, description: getEffectiveCharacterDescriptionForStudio(name) }
    ));
    if (settings.studio_include_persona && settings.studio_selected_persona) {
        people.push({ name: userName, description: getStudioPersonaDescription(settings.studio_selected_persona), isPersona: true });
    }
    return people.filter(({ description }) => description)
        .map(person => ({ ...person, text: describePerson(person.name, person.description, userName) }));
}

/** Whether the prompt is what Enhance wrote, perhaps with small edits. Then it describes the people already. */
function isStillEnhanced(prompt) {
    const text = getSettings().studio_enhanced?.text;
    return !!text && (prompt.includes(text.slice(0, 40)) || prompt.includes(text.slice(-40)));
}

async function enhanceStudioPrompt() {
    const settings = getSettings();
    const rawPrompt = $('#nig_studio_prompt').val().trim();
    if (!rawPrompt) {
        toastr.warning('Please enter a description to enhance.', 'Pawtrait');
        return;
    }

    const problem = getTextModelProblem();
    if (problem) {
        toastr.error(problem, 'Pawtrait');
        return;
    }

    const btn = $('#nig_studio_enhance_btn');
    btn.addClass('nig_btn_disabled').find('i').removeClass('fa-wand-magic-sparkles').addClass('fa-spinner fa-spin');

    try {
        const people = getStudioPeople();
        const request = buildEnhanceRequest(rawPrompt, {
            people: people.map(({ text }) => text),
            style: settings.studio_style_prefix,
            artists: formatStudioArtistTags(),
        });
        addRuntimeLog('info', 'Studio prompt enhancement started', {
            model: getTextModelLabel(),
            format: getPromptFormat(),
            length: settings.studio_enhance_length,
            people: people.map(({ name }) => name),
            ...request,
        });

        const { prompt, negative } = readEnhanceAnswer(await askTextModel(request));
        $('#nig_studio_prompt').val(prompt).trigger('input');
        settings.studio_enhanced = { text: prompt, people: people.map(({ name }) => name) };
        saveSettingsDebounced();
        if (negative && $('#nig_studio_negative_section').css('display') !== 'none') {
            $('#nig_studio_negative_prompt').val(negative).trigger('input');
        }
        addRuntimeLog('info', 'Studio prompt enhanced', { prompt, negative });
        toastr.success('Prompt enhanced!', 'Pawtrait');
    } catch (error) {
        console.error(`[${extensionName}] Enhance error:`, error);
        addRuntimeLog('error', 'Studio prompt enhancement failed', { error });
        toastr.error(`Enhancement failed: ${error.message}`, 'Pawtrait');
    } finally {
        btn.removeClass('nig_btn_disabled').find('i').removeClass('fa-spinner fa-spin').addClass('fa-wand-magic-sparkles');
    }
}

async function autoGenerateNegativePrompt() {
    const settings = getSettings();
    const positivePrompt = $('#nig_studio_prompt').val().trim();
    if (!positivePrompt) {
        toastr.warning('Please enter a positive prompt first.', 'Pawtrait');
        return;
    }
    const problem = getTextModelProblem();
    if (problem) {
        toastr.error(problem, 'Pawtrait');
        return;
    }

    const btn = $('#nig_studio_auto_negative_btn');
    btn.addClass('nig_btn_disabled').find('i').removeClass('fa-wand-magic-sparkles').addClass('fa-spinner fa-spin');

    try {
        addRuntimeLog('info', 'Auto negative prompt started', {
            model: getTextModelLabel(),
            promptLength: positivePrompt.length,
        });

        const negative = cleanPromptAnswer(await askTextModel(buildNegativeRequest(positivePrompt)));

        $('#nig_studio_negative_prompt').val(negative).trigger('input');
        addRuntimeLog('info', 'Auto negative prompt generated', {
            outputLength: negative.length,
            preview: negative.substring(0, 200),
        });
        toastr.success('Negative prompt generated!', 'Pawtrait');
    } catch (error) {
        console.error(`[${extensionName}] Auto negative error:`, error);
        addRuntimeLog('error', 'Auto negative prompt failed', { error });
        toastr.error(`Failed: ${error.message}`, 'Pawtrait');
    } finally {
        btn.removeClass('nig_btn_disabled').find('i').removeClass('fa-spinner fa-spin').addClass('fa-wand-magic-sparkles');
    }
}

async function generateStudioImage() {
    const settings = getSettings();

    if (!getCurrentApiKey()) {
        toastr.error('API Key is not set. Please configure it in the Settings tab.', 'Pawtrait');
        return null;
    }
    if (!settings.api_endpoint) {
        toastr.error('API Endpoint is not set.', 'Pawtrait');
        return null;
    }

    const userPrompt = $('#nig_studio_prompt').val().trim();
    if (!userPrompt) {
        toastr.warning('Please enter a prompt.', 'Pawtrait');
        return null;
    }

    const btn = $('#nig_studio_generate_btn');
    btn.addClass('nig_btn_disabled').find('i').removeClass('fa-paintbrush').addClass('fa-spinner fa-spin');
    $('#nig_studio_canvas').addClass('nig_busy');

    try {
        // Assemble prompt
        const promptParts = [];
        const hasNaiPipeSyntax = userPrompt.includes('|');
        const format = getPromptFormat();
        const isEnhanced = isStillEnhanced(userPrompt);

        // With NovelAI, Enhance has already worked the style into the prompt.
        const hasStyle = hasNaiPipeSyntax || (format === 'nai' && isEnhanced);
        if (settings.studio_style_prefix && !hasStyle) {
            promptParts.push(settings.studio_style_prefix);
        }

        // Add artist tags to generation prompt
        const genArtistStr = formatStudioArtistTags();
        let finalUserPrompt = userPrompt;
        if (genArtistStr) {
            if (hasNaiPipeSyntax) {
                // Inject artist tags into the base prompt section (before first |)
                const pipeIdx = finalUserPrompt.indexOf('|');
                let baseSection = finalUserPrompt.substring(0, pipeIdx);
                const rest = finalUserPrompt.substring(pipeIdx);
                // Insert before quality tags if found, otherwise append to base
                const qualityMatch = baseSection.match(/,\s*(location|no text|masterpiece|best quality|amazing quality|very aesthetic|absurdres|\{best quality)/i);
                if (qualityMatch) {
                    const insertPos = baseSection.indexOf(qualityMatch[0]);
                    baseSection = baseSection.substring(0, insertPos) + ', ' + genArtistStr + qualityMatch[0] + baseSection.substring(insertPos + qualityMatch[0].length);
                } else {
                    baseSection = baseSection.trimEnd() + ', ' + genArtistStr;
                }
                finalUserPrompt = baseSection + rest;
                addRuntimeLog('info', 'Injected artist tags into NAI base prompt', { artists: genArtistStr });
            } else {
                // Non-NAI: prepend alongside style prefix
                promptParts.push(genArtistStr);
                addRuntimeLog('info', 'Added artist tags to prompt', { artists: genArtistStr });
            }
        }

        promptParts.push(finalUserPrompt);
        let finalPrompt = promptParts.join('\n\n');
        const maxLen = settings.studio_max_prompt_length || defaultSettings.studio_max_prompt_length;

        // Descriptions come last and only get the room that is left, so they never push out the request itself.
        // NovelAI needs them as tags, which only Enhance can do.
        if (format !== 'nai') {
            const alreadyDescribed = isEnhanced ? settings.studio_enhanced.people : [];
            const missing = getStudioPeople()
                .filter(({ isPersona }) => isPersona || settings.studio_include_descriptions)
                .filter(({ name }) => !alreadyDescribed.includes(name));
            const heading = '\n\nCharacters:\n';
            const { descriptions, isCut } = fitDescriptions(missing.map(({ text }) => text), maxLen - finalPrompt.length - heading.length);
            if (descriptions.length > 0) finalPrompt += heading + descriptions.join('\n');
            if (isCut) toastr.info('Character descriptions were shortened to fit. Enhance picks out what matters.', 'Pawtrait');
        }

        if (finalPrompt.length > maxLen) {
            finalPrompt = finalPrompt.substring(0, maxLen - 3) + '...';
            toastr.warning(`Prompt was cut to ${maxLen} characters. Raise Longest prompt to send all of it.`, 'Pawtrait');
        }

        // Reference images (character avatars + persona avatar)
        const references = [];
        if (settings.studio_use_avatars && Array.isArray(settings.studio_selected_characters)) {
            for (const charName of settings.studio_selected_characters) {
                const avatar = await getCharacterAvatarByName(charName);
                if (avatar) {
                    references.push(`data:${avatar.mimeType};base64,${avatar.data}`);
                }
            }
        }
        if (settings.studio_use_avatars && settings.studio_selected_persona) {
            const personaAvatar = await getStudioPersonaAvatar(settings.studio_selected_persona);
            if (personaAvatar) {
                references.push(`data:${personaAvatar.mimeType};base64,${personaAvatar.data}`);
            }
        }

        const requestBody = buildImageRequest({
            prompt: finalPrompt,
            references,
            aspectRatio: settings.studio_aspect_ratio,
            imageSize: settings.studio_image_size,
        });
        const modelProfile = getModelRuntimeProfile(settings.model);

        // Negative prompt
        const negativePrompt = $('#nig_studio_negative_prompt').val()?.trim();
        if (negativePrompt && modelProfile.supportsNegativePrompt) {
            requestBody.negative_prompt = negativePrompt;
        } else if (settings.provider === 'novelai') {
            // An empty field here is a choice, so do not fall back to the default negative prompt.
            requestBody.negative_prompt = '';
        }

        // Advanced params
        if (modelProfile.supportsAdvancedParams) {
            requestBody.steps = settings.studio_steps;
            requestBody.guidance_scale = settings.studio_guidance;
            if (settings.studio_seed >= 0) {
                requestBody.seed = settings.studio_seed;
            }
            requestBody.sampler = settings.studio_sampler;
        }

        const result = await sendImageRequest(requestBody);

        const dataUrl = `data:${result.mimeType};base64,${result.imageData}`;
        await addToGallery(result.imageData, userPrompt, {
            source: 'studio',
            describes: isEnhanced ? settings.studio_enhanced.people : null,
        });
        showPicture(getSettings().gallery[0], dataUrl);

        if (result.seed !== undefined) {
            settings.studio_last_seed = result.seed;
            $('#nig_studio_last_seed').text(`Last: ${result.seed}`).show();
            saveSettingsDebounced();
        }

        toastr.success('Image generated!', 'Pawtrait');
        return result;
    } catch (error) {
        console.error(`[${extensionName}] Studio error:`, error);
        addRuntimeLog('error', 'Studio generation failed', { error });
        showErrorPopup('Studio Generation Failed', error.message);
        return null;
    } finally {
        btn.removeClass('nig_btn_disabled').find('i').removeClass('fa-spinner fa-spin').addClass('fa-paintbrush');
        $('#nig_studio_canvas').removeClass('nig_busy');
    }
}

export async function studioSlashCommandHandler(args, prompt) {
    const trimmedPrompt = String(prompt).trim();
    if (!trimmedPrompt) {
        toastr.warning('Please provide a prompt.', 'Pawtrait');
        return '';
    }

    addRuntimeLog('info', 'Studio slash command requested', {
        promptLength: trimmedPrompt.length,
    });

    // Set the prompt in the Studio UI
    $('#nig_studio_prompt').val(trimmedPrompt).trigger('input');

    try {
        const result = await generateStudioImage();
        if (result) {
            return `data:${result.mimeType};base64,${result.imageData}`;
        }
    } catch (error) {
        addRuntimeLog('error', 'Studio slash command failed', { error });
        showErrorPopup('Studio Generation Failed', error.message);
    }
    return '';
}

export function bindStudioEvents() {
    $('#nig_studio_generate_btn').on('click', generateStudioImage);
    $('#nig_studio_enhance_btn').on('click', enhanceStudioPrompt);

    $('#nig_studio_cast').on('click', '.nig_face', function() {
        const name = $(this).attr('data-name');
        const persona = $(this).attr('data-persona');
        const isOn = $(this).attr('aria-pressed') === 'true';
        const position = $(this).index();
        if (name) {
            (isOn ? removeStudioCharacter : addStudioCharacter)(name);
        } else if (persona) {
            $('#nig_studio_persona_select').val(isOn ? '' : persona).trigger('change');
        } else {
            $('#nig_studio_char_picker').toggle();
        }
        // The faces were redrawn, so keep the keyboard where it was.
        $('#nig_studio_cast .nig_face').eq(position).trigger('focus');
    });

    $('#nig_studio_char_select').on('change', function() {
        if (addStudioCharacter($(this).val())) $('#nig_studio_char_picker').hide();
    });

    $('#nig_studio_canvas').on('click', () => {
        if (shownPicture) viewGalleryImage(shownPicture, $('#nig_studio_output_image').attr('src'));
    });

    $('#nig_studio_clear_prompt_btn').on('click', function() {
        $('#nig_studio_prompt').val('').trigger('input');
    });

    $('#nig_studio_prompt').on('input', function() {
        $('#nig_studio_char_count').text($(this).val().length);
        getSettings().studio_prompt = $(this).val();
        saveSettingsDebounced();
    });

    $('#nig_studio_include_descriptions').on('change', function() {
        getSettings().studio_include_descriptions = $(this).prop('checked');
        saveSettingsDebounced();
    });

    $('#nig_studio_use_avatars').on('change', function() {
        getSettings().studio_use_avatars = $(this).prop('checked');
        saveSettingsDebounced();
    });

    $('#nig_studio_persona_select').on('change', function() {
        getSettings().studio_selected_persona = $(this).val();
        updateStudioCharactersList();
        saveSettingsDebounced();
    });

    $('#nig_studio_include_persona').on('change', function() {
        getSettings().studio_include_persona = $(this).prop('checked');
        saveSettingsDebounced();
    });

    $('#nig_studio_refresh_persona_btn').on('click', function() {
        refreshStudioPeople();
        toastr.info('Personas refreshed.', 'Pawtrait');
    });

    $('#nig_studio_add_artist_btn').on('click', function() {
        const input = $('#nig_studio_artist_input');
        const name = input.val().trim();
        if (!name) return;
        const settings = getSettings();
        if (!Array.isArray(settings.studio_artists)) settings.studio_artists = [];
        if (settings.studio_artists.some(a => a.toLowerCase() === name.toLowerCase())) {
            toastr.warning('Artist already added.', 'Pawtrait');
            return;
        }
        settings.studio_artists.push(name);
        saveSettingsDebounced();
        input.val('');
        renderStudioArtistsList();
    });

    $('#nig_studio_artist_input').on('keydown', function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            $('#nig_studio_add_artist_btn').trigger('click');
        }
    });

    $(document).on('click', '.nig_remove_artist', function() {
        const artistName = $(this).data('artist');
        const settings = getSettings();
        if (Array.isArray(settings.studio_artists)) {
            settings.studio_artists = settings.studio_artists.filter(a => a !== artistName);
            saveSettingsDebounced();
            renderStudioArtistsList();
        }
    });

    $('#nig_studio_negative_prompt').on('input', function() {
        getSettings().studio_negative_prompt = $(this).val();
        saveSettingsDebounced();
    });

    $('#nig_studio_auto_negative_btn').on('click', autoGenerateNegativePrompt);

    $('#nig_studio_aspect_ratio').on('change', function() {
        const settings = getSettings();
        const selected = normalizeAspectRatioValue($(this).val());
        const effective = getEffectiveAspectRatioForModel(selected, settings.model);
        $(this).val(effective);
        settings.studio_aspect_ratio = effective;
        updateStudioControlVisibility(); // Some models offer different sizes per ratio
        saveSettingsDebounced();
    });

    $('#nig_studio_image_size').on('change', function() {
        getSettings().studio_image_size = $(this).val();
        saveSettingsDebounced();
    });

    $('#nig_studio_style_prefix').on('input', function() {
        getSettings().studio_style_prefix = $(this).val();
        saveSettingsDebounced();
    });

    $('#nig_studio_reset_style').on('click', function() {
        getSettings().studio_style_prefix = defaultSettings.studio_style_prefix;
        $('#nig_studio_style_prefix').val(defaultSettings.studio_style_prefix);
        saveSettingsDebounced();
        toastr.info('Style prefix reset.', 'Pawtrait');
    });

    $('#nig_studio_max_prompt_length').on('change', function() {
        getSettings().studio_max_prompt_length = Number($(this).val()) || defaultSettings.studio_max_prompt_length;
        saveSettingsDebounced();
    });

    $('#nig_studio_enhance_system_prompt').on('input', function() {
        savePromptTemplate('studio_enhance_system_prompt', $(this).val());
        saveSettingsDebounced();
    });

    $('#nig_studio_enhance_length').on('change', function() {
        getSettings().studio_enhance_length = $(this).val();
        saveSettingsDebounced();
    });

    $('#nig_studio_reset_enhance_prompt').on('click', function() {
        getSettings().studio_enhance_system_prompt = '';
        $('#nig_studio_enhance_system_prompt').val(builtInPrompts.studio_enhance_system_prompt);
        saveSettingsDebounced();
        toastr.info('Enhance prompt reset to default.', 'Pawtrait');
    });

    $('#nig_studio_enhance_system_prompt_nai').on('input', function() {
        savePromptTemplate('studio_enhance_system_prompt_nai', $(this).val());
        saveSettingsDebounced();
    });

    $('#nig_studio_reset_nai_enhance_prompt').on('click', function() {
        getSettings().studio_enhance_system_prompt_nai = '';
        $('#nig_studio_enhance_system_prompt_nai').val(builtInPrompts.studio_enhance_system_prompt_nai);
        saveSettingsDebounced();
        toastr.info('NAI enhance prompt reset to default.', 'Pawtrait');
    });

    // Advanced settings
    $('#nig_studio_steps').on('input', function() {
        const val = Number($(this).val());
        $('#nig_studio_steps_value').text(val);
        getSettings().studio_steps = val;
        saveSettingsDebounced();
    });

    $('#nig_studio_guidance').on('input', function() {
        const val = Number($(this).val());
        $('#nig_studio_guidance_value').text(val);
        getSettings().studio_guidance = val;
        saveSettingsDebounced();
    });

    $('#nig_studio_seed').on('change', function() {
        getSettings().studio_seed = Number($(this).val());
        saveSettingsDebounced();
    });

    $('#nig_studio_random_seed_btn').on('click', function() {
        $('#nig_studio_seed').val(-1).trigger('change');
    });

    $('#nig_studio_last_seed').on('click', function() {
        const seed = getSettings().studio_last_seed;
        if (seed !== null && seed !== undefined) {
            $('#nig_studio_seed').val(seed).trigger('change');
            toastr.info(`Seed set to ${seed}`, 'Pawtrait');
        }
    });

    $('#nig_studio_sampler').on('change', function() {
        getSettings().studio_sampler = $(this).val();
        saveSettingsDebounced();
    });
}
