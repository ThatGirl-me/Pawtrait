/** The Create tab, called Studio in the code and in saved settings. */

import { getAvatarPath, getBase64Async, getContext, power_user, saveSettingsDebounced, user_avatar } from './host.js';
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
import { getEffectiveAspectRatioForModel, getModelRuntimeProfile, getStudioEnhanceFormat } from './model-profile.js';
import { updateStudioControlVisibility } from './models-ui.js';
import { isNovelAIV5 } from './providers/novelai.js';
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

    const format = getStudioEnhanceFormat();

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
        // Build character context
        const characterLines = [];
        if (Array.isArray(settings.studio_selected_characters)) {
            for (const charName of settings.studio_selected_characters) {
                const desc = getEffectiveCharacterDescriptionForStudio(charName);
                if (desc) characterLines.push(`${charName}: ${desc}`);
            }
        }
        // Include persona description in character context
        if (settings.studio_include_persona && settings.studio_selected_persona) {
            const personaDesc = getStudioPersonaDescription(settings.studio_selected_persona);
            if (personaDesc) {
                const personaName = (power_user.personas || {})[settings.studio_selected_persona] || 'User';
                characterLines.push(`${personaName} (Your persona): ${personaDesc}`);
            }
        }

        const enhanceFormat = getStudioEnhanceFormat();

        if (enhanceFormat === 'nai') {
            // NAI Diffusion structured format path
            let systemPrompt = settings.studio_enhance_system_prompt_nai || defaultSettings.studio_enhance_system_prompt_nai;

            if (characterLines.length > 0) {
                systemPrompt = systemPrompt
                    .replace('{{#if CHARACTERS}}', '')
                    .replace('{{/if}}', '')
                    .replace('{{CHARACTERS}}', characterLines.join('\n\n'));
            } else {
                systemPrompt = systemPrompt.replace(/\{\{#if CHARACTERS\}\}[\s\S]*?\{\{\/if\}\}/g, '');
            }

            let userContent = rawPrompt;
            if (settings.studio_enhance_length === 'concise') {
                userContent += '\n\nOutput mode: CONCISE — Focus on the 10-15 most visually distinctive traits per character. Keep the total prompt under ~350 T5 tokens.';
            } else {
                userContent += '\n\nOutput mode: DETAILED — Include every UNIQUE character trait. However, express each trait only ONCE using the most precise tag or short phrase. Do not create redundant tags. Stay within ~480 T5 tokens total.';
            }

            if (isNovelAIV5(settings.model)) {
                userContent += '\n\nTarget model: NovelAI Diffusion V5. The V4.5 format rules apply, with these changes: natural language is understood better, so prefer clear sentences for poses, interactions and layout; the base prompt has room for about 700 tokens; end the base prompt with "very aesthetic, masterpiece, no text".';
            }

            const naiArtistStr = formatStudioArtistTags();
            if (naiArtistStr) {
                userContent += `\n\nArtist/Style: ${naiArtistStr}\nIMPORTANT: Incorporate this artist style into the prompt using the exact formatting provided above. Place artist tags in the base prompt's style/medium section.`;
            }

            addRuntimeLog('info', 'Studio prompt enhancement started', {
                model: getTextModelLabel(),
                inputLength: rawPrompt.length,
                characterCount: characterLines.length,
                enhanceFormat: 'nai',
                enhanceLength: settings.studio_enhance_length || 'detailed',
                artists: naiArtistStr || '(none)',
            });

            const rawResponse = await askTextModel({ system: systemPrompt, user: userContent, maxTokens: 2000, temperature: 0.4 });

            // Try JSON parse
            let parsed = null;
            try {
                const cleaned = rawResponse.replace(/^\s*```(?:json)?\s*\n?|\n?\s*```\s*$/g, '');
                parsed = JSON.parse(cleaned);
            } catch (e) {
                addRuntimeLog('warn', 'NAI enhance JSON parse failed, using raw text', { error: e.message, preview: rawResponse.substring(0, 200) });
                toastr.warning('AI returned non-JSON response. Using raw text as prompt.', 'Pawtrait');
                $('#nig_studio_prompt').val(rawResponse).trigger('input');
                return;
            }

            if (parsed.prompt) {
                $('#nig_studio_prompt').val(parsed.prompt).trigger('input');
            }
            if (parsed.negative_prompt && $('#nig_studio_negative_section').is(':visible')) {
                $('#nig_studio_negative_prompt').val(parsed.negative_prompt).trigger('input');
            }

            addRuntimeLog('info', 'Studio prompt enhanced (NAI format)', {
                outputLength: (parsed.prompt || '').length,
                negativeLength: (parsed.negative_prompt || '').length,
                notes: parsed.notes || '',
                preview: (parsed.prompt || '').substring(0, 200),
            });
            toastr.success('Prompt enhanced! Check runtime logs for notes.', 'Pawtrait');

        } else {
            // Tags / Natural language path
            let systemPrompt = settings.studio_enhance_system_prompt || defaultSettings.studio_enhance_system_prompt;

            if (characterLines.length > 0) {
                systemPrompt = systemPrompt
                    .replace('{{#if CHARACTERS}}', '')
                    .replace('{{/if}}', '')
                    .replace('{{CHARACTERS}}', characterLines.join('\n\n'));
            } else {
                systemPrompt = systemPrompt.replace(/\{\{#if CHARACTERS\}\}[\s\S]*?\{\{\/if\}\}/g, '');
            }

            let userContent = rawPrompt;
            if (settings.studio_enhance_length === 'concise') {
                userContent += '\n\nOutput mode: CONCISE — Keep the output to 2-4 sentences. Summarize character appearance briefly, focusing on the most distinctive traits.';
            } else {
                userContent += '\n\nOutput mode: DETAILED — Include every character trait listed. Do not abbreviate or omit any physical details. Length is not a constraint.';
            }

            if (enhanceFormat === 'tags') {
                userContent += '\n\nOutput format: Use a HYBRID format — start with 1-2 short prose sentences establishing the overall scene and composition, then follow with Danbooru-style tags (comma-separated, lowercase, tag-first structure) for character details, style, and quality tags. Example structure:\n[Short prose scene description]. [Character name], [gender tag], [species/body tags], [hair tags], [eye tags], [clothing tags], [expression tags], [pose tags], [background tags], [style/quality tags]\nDo NOT write long natural language paragraphs. Character traits should be converted to tag format.';
            } else {
                userContent += '\n\nOutput format: Use flowing natural language descriptions. Write in detailed prose paragraphs describing the character and scene. Do NOT use comma-separated tags or Danbooru tag format.';
            }

            const artistStr = formatStudioArtistTags();
            if (artistStr) {
                userContent += `\n\nArtist/Style: ${artistStr}\nIMPORTANT: Incorporate this artist style into the prompt using the exact formatting provided above. Place artist tags in the base prompt's style/medium section.`;
            }

            addRuntimeLog('info', 'Studio prompt enhancement started', {
                model: getTextModelLabel(),
                inputLength: rawPrompt.length,
                characterCount: characterLines.length,
                enhanceFormat: enhanceFormat,
                artists: artistStr || '(none)',
                enhanceLength: settings.studio_enhance_length || 'detailed',
            });

            const enhanced = await askTextModel({ system: systemPrompt, user: userContent, maxTokens: 1500, temperature: 0.4 });

            $('#nig_studio_prompt').val(enhanced).trigger('input');
            addRuntimeLog('info', 'Studio prompt enhanced', {
                outputLength: enhanced.length,
                preview: enhanced.substring(0, 200),
            });
            toastr.success('Prompt enhanced!', 'Pawtrait');
        }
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
        const characterLines = [];
        if (Array.isArray(settings.studio_selected_characters)) {
            for (const charName of settings.studio_selected_characters) {
                const desc = getEffectiveCharacterDescriptionForStudio(charName);
                if (desc) characterLines.push(`${charName}: ${desc}`);
            }
        }

        const enhanceFormat = getStudioEnhanceFormat();
        const systemPrompt = enhanceFormat === 'nai'
            ? (settings.studio_negative_prompt_system_nai || defaultSettings.studio_negative_prompt_system_nai)
            : (settings.studio_negative_prompt_system || defaultSettings.studio_negative_prompt_system);
        const userContent = characterLines.length > 0
            ? `Positive prompt: ${positivePrompt}\n\nCharacters in scene:\n${characterLines.join('\n')}`
            : `Positive prompt: ${positivePrompt}`;

        addRuntimeLog('info', 'Auto negative prompt started', {
            model: getTextModelLabel(),
            promptLength: positivePrompt.length,
        });

        const negative = await askTextModel({ system: systemPrompt, user: userContent, maxTokens: 500, temperature: 0.3 });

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

        if (settings.studio_style_prefix && !hasNaiPipeSyntax) {
            promptParts.push(settings.studio_style_prefix);
        }

        if (hasNaiPipeSyntax) {
            addRuntimeLog('info', 'Skipping style prefix — NAI pipe syntax detected in prompt');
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
                const qualityMatch = baseSection.match(/,\s*(best quality|very aesthetic|absurdres)/i);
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

        // Add character descriptions if enabled (skip for NAI — descriptions go through enhancer instead)
        const genFormat = getStudioEnhanceFormat();
        if (genFormat !== 'nai' && settings.studio_include_descriptions && Array.isArray(settings.studio_selected_characters) && settings.studio_selected_characters.length > 0) {
            const descParts = [];
            for (const charName of settings.studio_selected_characters) {
                const desc = getEffectiveCharacterDescriptionForStudio(charName);
                if (desc) descParts.push(`${charName}: ${desc}`);
            }
            if (descParts.length > 0) {
                promptParts.push(`Characters:\n${descParts.join('\n')}`);
            }
        }

        // Add persona description if enabled (skip for NAI)
        if (genFormat !== 'nai' && settings.studio_include_persona && settings.studio_selected_persona) {
            const personaDesc = getStudioPersonaDescription(settings.studio_selected_persona);
            if (personaDesc) {
                const personaName = (power_user.personas || {})[settings.studio_selected_persona] || 'User';
                promptParts.push(`${personaName} (You): ${personaDesc}`);
            }
        }

        promptParts.push(finalUserPrompt);

        let finalPrompt = promptParts.join('\n\n');
        const maxLen = settings.studio_max_prompt_length || 1000;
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
        await addToGallery(result.imageData, userPrompt, null, 'studio');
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
        getSettings().studio_max_prompt_length = Number($(this).val()) || 1000;
        saveSettingsDebounced();
    });

    $('#nig_studio_enhance_system_prompt').on('input', function() {
        getSettings().studio_enhance_system_prompt = $(this).val();
        saveSettingsDebounced();
    });

    $('#nig_studio_enhance_length').on('change', function() {
        getSettings().studio_enhance_length = $(this).val();
        saveSettingsDebounced();
    });

    $('#nig_studio_reset_enhance_prompt').on('click', function() {
        getSettings().studio_enhance_system_prompt = defaultSettings.studio_enhance_system_prompt;
        $('#nig_studio_enhance_system_prompt').val(defaultSettings.studio_enhance_system_prompt);
        saveSettingsDebounced();
        toastr.info('Enhance prompt reset to default.', 'Pawtrait');
    });

    $('#nig_studio_enhance_system_prompt_nai').on('input', function() {
        getSettings().studio_enhance_system_prompt_nai = $(this).val();
        saveSettingsDebounced();
    });

    $('#nig_studio_reset_nai_enhance_prompt').on('click', function() {
        getSettings().studio_enhance_system_prompt_nai = defaultSettings.studio_enhance_system_prompt_nai;
        $('#nig_studio_enhance_system_prompt_nai').val(defaultSettings.studio_enhance_system_prompt_nai);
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
