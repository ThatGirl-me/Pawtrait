/** Character and persona descriptions and avatars, and the Characters tab. */

import {
    characters,
    getAvatarPath,
    getBase64Async,
    getContext,
    name1,
    power_user,
    saveSettingsDebounced,
    user_avatar,
} from './host.js';
import { extensionName, getSettings } from './settings.js';
import { escapeHtml, hasOption, pickDescription } from './util.js';

export function getAvailableCharacters() {
    const context = getContext();
    let charList = context.characters;
    if (!charList || charList.length === 0) {
        charList = characters || [];
    }
    return Array.isArray(charList) ? charList : [];
}

export function getCharacterByName(charName) {
    if (!charName) return null;
    const charList = getAvailableCharacters();
    // Several cards can have the same name. The one in the open chat is meant.
    const current = charList[getContext().characterId];
    return (current?.name === charName && current) || charList.find(char => char?.name === charName) || null;
}

/**
 * Loads the cards of these characters. With lazyLoadCharacters switched on, the host only knows the names of
 * characters until they are opened. Call this before reading descriptions for a request.
 */
export async function loadCharacterCards(names) {
    const context = getContext();
    for (const name of new Set(names)) {
        const character = getCharacterByName(name);
        if (!character?.shallow || !context.unshallowCharacter) continue;
        try {
            await context.unshallowCharacter(getAvailableCharacters().indexOf(character));
        } catch (error) {
            console.warn(`[${extensionName}] Could not load the card of ${name}:`, error);
        }
    }
}

function normalizeCharacterNames(names) {
    if (!Array.isArray(names)) return [];

    const unique = [];
    const seen = new Set();
    for (const name of names) {
        const trimmed = String(name || '').trim();
        if (!trimmed) continue;
        if (seen.has(trimmed)) continue;
        seen.add(trimmed);
        unique.push(trimmed);
    }
    return unique;
}

export function getActiveCharacterNames() {
    const settings = getSettings();
    settings.active_characters = normalizeCharacterNames(settings.active_characters);
    return settings.active_characters;
}

export function populateCharacterDropdown() {
    const select = $('#nig_char_select');
    const previousValue = select.val(); // Remember current selection
    select.empty();
    select.append('<option value="">-- Select a character --</option>');

    const context = getContext();
    const charList = getAvailableCharacters();

    if (charList.length > 0) {
        const sorted = [...charList].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        for (const char of sorted) {
            if (char.name) {
                select.append(`<option value="${escapeHtml(char.name)}">${escapeHtml(char.name)}</option>`);
            }
        }
    }

    // Try to restore previous selection, or select current character if in chat
    if (previousValue && hasOption(select, previousValue)) {
        select.val(previousValue);
        loadCharacterDescription(previousValue);
    } else if (context.characterId !== undefined && charList[context.characterId]) {
        const currentChar = charList[context.characterId];
        if (currentChar?.name) {
            select.val(currentChar.name);
            loadCharacterDescription(currentChar.name);
        }
    }
}

export function populateActiveCharacterDropdown() {
    const select = $('#nig_active_char_select');
    if (!select.length) return;

    const previousValue = select.val();
    select.empty();
    select.append('<option value="">-- Select a character --</option>');

    const activeNames = new Set(getActiveCharacterNames());
    const charList = getAvailableCharacters();

    if (charList.length > 0) {
        const sorted = [...charList].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        for (const char of sorted) {
            if (!char?.name) continue;
            if (activeNames.has(char.name)) continue;
            select.append(`<option value="${escapeHtml(char.name)}">${escapeHtml(char.name)}</option>`);
        }
    }

    if (previousValue && hasOption(select, previousValue)) {
        select.val(previousValue);
    }
}

function addActiveCharacter(charName) {
    const name = String(charName || '').trim();
    if (!name) return false;

    const activeChars = getActiveCharacterNames();
    if (activeChars.includes(name)) return false;

    activeChars.push(name);
    getSettings().active_characters = normalizeCharacterNames(activeChars);
    saveSettingsDebounced();
    updateActiveCharactersList();
    populateActiveCharacterDropdown();
    return true;
}

function removeActiveCharacter(charName) {
    const activeChars = getActiveCharacterNames();
    const filtered = activeChars.filter(name => name !== charName);
    getSettings().active_characters = filtered;
    saveSettingsDebounced();
    updateActiveCharactersList();
    populateActiveCharacterDropdown();
}

export function updateActiveCharactersList() {
    const container = $('#nig_active_chars_list');
    if (!container.length) return;

    container.empty();
    const activeChars = getActiveCharacterNames();

    if (activeChars.length === 0) {
        container.html('<small class="nig_hint">Nobody added yet</small>');
        return;
    }

    const sorted = [...activeChars].sort((a, b) => a.localeCompare(b));
    for (const name of sorted) {
        const desc = getEffectiveCharacterDescriptionByName(name);
        const shortDesc = desc ? (desc.length > 70 ? `${desc.substring(0, 70)}...` : desc)
            : getCharacterByName(name)?.shallow ? 'Read from the card when needed' : 'No visual description found';
        const exists = !!getCharacterByName(name);
        const status = exists ? '' : ' <small class="nig_hint">(missing)</small>';

        container.append(`
            <div class="nig_saved_item" data-name="${escapeHtml(name)}">
                <span class="nig_saved_name">${escapeHtml(name)}${status}</span>
                <span class="nig_saved_desc">${escapeHtml(shortDesc)}</span>
                <div class="nig_saved_actions">
                    <button type="button" class="nig_btn nig_icon_btn nig_remove_active_char" data-name="${escapeHtml(name)}" title="Remove" aria-label="Remove"><i class="fa-solid fa-trash"></i></button>
                </div>
            </div>
        `);
    }
}

/** Shows a character's description: the saved one, or else the one from the card. */
async function loadCharacterDescription(charName) {
    const box = $('#nig_char_description');
    $('#nig_char_name_label').text(charName || 'this character');
    box.val(getEffectiveCharacterDescriptionByName(charName));

    if (!getCharacterByName(charName)?.shallow) return;
    await loadCharacterCards([charName]);
    if ($('#nig_char_select').val() === charName && !box.val()) {
        box.val(getEffectiveCharacterDescriptionByName(charName));
    }
}

/**
 * Save character custom description
 */
function saveCharacterDescription() {
    const charName = $('#nig_char_select').val();
    if (!charName) return;

    const settings = getSettings();
    if (!settings.char_descriptions) settings.char_descriptions = {};

    const desc = $('#nig_char_description').val().trim();
    if (desc) {
        settings.char_descriptions[charName] = desc;
        toastr.success(`Saved custom description for ${charName}`, 'Pawtrait');
    } else {
        delete settings.char_descriptions[charName];
    }

    saveSettingsDebounced();
    updateSavedCharactersList();
    updateActiveCharactersList();
}

/**
 * Reset character description to card default
 */
function resetCharacterDescription() {
    const charName = $('#nig_char_select').val();
    if (!charName) return;

    // Remove custom description
    const settings = getSettings();
    if (settings.char_descriptions?.[charName]) {
        delete settings.char_descriptions[charName];
        saveSettingsDebounced();
        updateSavedCharactersList();
        updateActiveCharactersList();
        toastr.info(`Reset ${charName} to card description`, 'Pawtrait');
    }
    loadCharacterDescription(charName);
}

/**
 * Update saved characters list with edit functionality
 */
export function updateSavedCharactersList() {
    const settings = getSettings();
    const container = $('#nig_char_saved_list');
    container.empty();

    const chars = Object.keys(settings.char_descriptions || {});
    if (chars.length === 0) {
        container.html('<small class="nig_hint">No versions of your own yet</small>');
        return;
    }

    container.append('<small class="nig_hint">Your own versions:</small>');
    for (const name of chars.sort()) {
        const desc = settings.char_descriptions[name];
        const shortDesc = desc.length > 50 ? desc.substring(0, 50) + '...' : desc;
        container.append(`
            <div class="nig_saved_item" data-name="${escapeHtml(name)}">
                <span class="nig_saved_name">${escapeHtml(name)}</span>
                <span class="nig_saved_desc">${escapeHtml(shortDesc)}</span>
                <div class="nig_saved_actions">
                    <button type="button" class="nig_btn nig_icon_btn nig_edit_char_desc" data-name="${escapeHtml(name)}" title="Edit" aria-label="Edit"><i class="fa-solid fa-pen"></i></button>
                    <button type="button" class="nig_btn nig_icon_btn nig_delete_char_desc" data-name="${escapeHtml(name)}" title="Delete" aria-label="Delete"><i class="fa-solid fa-trash"></i></button>
                </div>
            </div>
        `);
    }
}

/**
 * Populate the persona dropdown
 */
export function populatePersonaDropdown() {
    const select = $('#nig_persona_select');
    const previousValue = select.val();
    select.empty();
    select.append('<option value="">-- Select a persona --</option>');

    // Get personas from power_user
    const personas = power_user.personas || {};
    const personaKeys = Object.keys(personas);

    if (personaKeys.length > 0) {
        const sorted = personaKeys.sort((a, b) => {
            const nameA = personas[a] || a;
            const nameB = personas[b] || b;
            return nameA.localeCompare(nameB);
        });

        for (const key of sorted) {
            const name = personas[key] || key;
            select.append(`<option value="${escapeHtml(key)}">${escapeHtml(name)}</option>`);
        }
    }

    // Restore previous selection if still available
    if (previousValue && hasOption(select, previousValue)) {
        select.val(previousValue);
    }
}

/**
 * Get persona description by key from power_user
 */
/** A persona's whole description: the saved one, or else the host's own. */
export function getPersonaDescription(personaKey) {
    if (!personaKey) return '';
    return pickDescription(
        getSettings().persona_descriptions?.[personaKey],
        power_user.persona_descriptions?.[personaKey]?.description,
    );
}

function loadPersonaDescription(personaKey) {
    $('#nig_persona_name_label').text(personaKey ? power_user.personas?.[personaKey] || personaKey : 'this persona');
    $('#nig_persona_description').val(getPersonaDescription(personaKey));
}

/**
 * Save persona custom description
 */
function savePersonaDescription() {
    const personaKey = $('#nig_persona_select').val();
    if (!personaKey) return;

    const settings = getSettings();
    if (!settings.persona_descriptions) settings.persona_descriptions = {};

    const desc = $('#nig_persona_description').val().trim();
    const personaName = power_user.personas?.[personaKey] || personaKey;

    if (desc) {
        settings.persona_descriptions[personaKey] = desc;
        toastr.success(`Saved custom description for ${personaName}`, 'Pawtrait');
    } else {
        delete settings.persona_descriptions[personaKey];
    }

    saveSettingsDebounced();
    updateSavedPersonasList();
}

/**
 * Reset persona description to default
 */
function resetPersonaDescription() {
    const personaKey = $('#nig_persona_select').val();
    if (!personaKey) return;

    // Remove custom description
    const settings = getSettings();
    const personaName = power_user.personas?.[personaKey] || personaKey;

    if (settings.persona_descriptions?.[personaKey]) {
        delete settings.persona_descriptions[personaKey];
        saveSettingsDebounced();
        updateSavedPersonasList();
        toastr.info(`Reset ${personaName} to default description`, 'Pawtrait');
    }
    loadPersonaDescription(personaKey);
}

/**
 * Update saved personas list with edit functionality
 */
export function updateSavedPersonasList() {
    const settings = getSettings();
    const container = $('#nig_persona_saved_list');
    container.empty();

    const personaKeys = Object.keys(settings.persona_descriptions || {});
    if (personaKeys.length === 0) {
        container.html('<small class="nig_hint">No versions of your own yet</small>');
        return;
    }

    container.append('<small class="nig_hint">Your own versions:</small>');
    for (const key of personaKeys.sort()) {
        const desc = settings.persona_descriptions[key];
        const name = power_user.personas?.[key] || key;
        const shortDesc = desc.length > 50 ? desc.substring(0, 50) + '...' : desc;
        container.append(`
            <div class="nig_saved_item" data-key="${escapeHtml(key)}">
                <span class="nig_saved_name">${escapeHtml(name)}</span>
                <span class="nig_saved_desc">${escapeHtml(shortDesc)}</span>
                <div class="nig_saved_actions">
                    <button type="button" class="nig_btn nig_icon_btn nig_edit_persona_desc" data-key="${escapeHtml(key)}" title="Edit" aria-label="Edit"><i class="fa-solid fa-pen"></i></button>
                    <button type="button" class="nig_btn nig_icon_btn nig_delete_persona_desc" data-key="${escapeHtml(key)}" title="Delete" aria-label="Delete"><i class="fa-solid fa-trash"></i></button>
                </div>
            </div>
        `);
    }
}

/** A character's whole description: the saved one, or else the one from the card. */
export function getEffectiveCharacterDescriptionByName(charName) {
    if (!charName) return '';
    return pickDescription(getSettings().char_descriptions?.[charName], getCharacterByName(charName)?.description);
}

/** The whole description of the current persona, or nothing if the persona is switched off. */
export function getEffectiveUserDescription() {
    const settings = getSettings();
    if (settings.include_persona === false) return '';

    const saved = settings.persona_descriptions || {};
    // The avatar's file name is the key of a persona. A saved one with the same name also counts.
    const key = saved[user_avatar] ? user_avatar : Object.entries(power_user.personas || {})
        .find(([personaKey, personaName]) => saved[personaKey] && personaName === name1)?.[0];
    return pickDescription(saved[key], key && key !== user_avatar
        ? power_user.persona_descriptions?.[key]?.description
        : power_user.persona_description);
}

export async function getUserAvatar() {
    try {
        let avatarUrl = getAvatarPath(user_avatar);
        if (!avatarUrl) return null;

        const response = await fetch(avatarUrl);
        if (!response.ok) return null;

        const blob = await response.blob();
        const base64 = await getBase64Async(blob);
        const parts = base64.split(',');
        const mimeType = parts[0]?.match(/data:([^;]+)/)?.[1] || 'image/png';

        return { mimeType, data: parts[1] || base64, name: name1 || 'User' };
    } catch (error) {
        console.warn(`[${extensionName}] Error fetching user avatar:`, error);
        return null;
    }
}

export async function getCharacterAvatar() {
    const context = getContext();
    const charList = getAvailableCharacters();
    const character = charList[context.characterId];
    if (!character?.avatar) return null;

    try {
        const avatarUrl = `/characters/${encodeURIComponent(character.avatar)}`;
        const response = await fetch(avatarUrl);
        if (!response.ok) return null;

        const blob = await response.blob();
        const base64 = await getBase64Async(blob);
        const parts = base64.split(',');
        const mimeType = parts[0]?.match(/data:([^;]+)/)?.[1] || 'image/png';

        return { mimeType, data: parts[1] || base64, name: context.name2 || 'Character' };
    } catch (error) {
        console.warn(`[${extensionName}] Error fetching character avatar:`, error);
        return null;
    }
}

export async function getCharacterAvatarByName(charName) {
    const character = getCharacterByName(charName);
    if (!character?.avatar) return null;

    try {
        const avatarUrl = `/characters/${encodeURIComponent(character.avatar)}`;
        const response = await fetch(avatarUrl);
        if (!response.ok) return null;

        const blob = await response.blob();
        const base64 = await getBase64Async(blob);
        const parts = base64.split(',');
        const mimeType = parts[0]?.match(/data:([^;]+)/)?.[1] || 'image/png';

        return { mimeType, data: parts[1] || base64, name: character.name || charName };
    } catch (error) {
        console.warn(`[${extensionName}] Error fetching avatar for ${charName}:`, error);
        return null;
    }
}

export function bindCharacterEvents() {
    // Character Description Settings
    $('#nig_char_select').on('change', function() {
        const charName = $(this).val();
        loadCharacterDescription(charName);
    });

    $('#nig_save_char_desc_btn').on('click', saveCharacterDescription);

    $('#nig_reset_char_desc_btn').on('click', resetCharacterDescription);

    $('#nig_refresh_chars_btn').on('click', function() {
        populateCharacterDropdown();
        populateActiveCharacterDropdown();
        updateActiveCharactersList();
        updateSavedCharactersList();
    });

    $('#nig_add_active_char_btn').on('click', function() {
        const selectedName = $('#nig_active_char_select').val();
        if (!selectedName) {
            toastr.info('Select a character first.', 'Pawtrait');
            return;
        }

        if (addActiveCharacter(selectedName)) {
            toastr.success(`Added ${selectedName} to active characters`, 'Pawtrait');
            $('#nig_active_char_select').val('');
        }
    });

    $(document).on('click', '.nig_remove_active_char', function() {
        const name = $(this).data('name');
        if (!name) return;
        removeActiveCharacter(name);
        toastr.info(`Removed ${name} from active characters`, 'Pawtrait');
    });

    // Edit character description from saved list
    $(document).on('click', '.nig_edit_char_desc', function() {
        const name = $(this).data('name');
        if (name) {
            $('#nig_char_select').val(name);
            loadCharacterDescription(name);
            // Scroll to top of Characters tab
            $('.nig_tab_content[data-tab="characters"]').scrollTop(0);
        }
    });

    // Delete character description
    $(document).on('click', '.nig_delete_char_desc', function() {
        const name = $(this).data('name');
        if (name && confirm(`Delete custom description for "${name}"?`)) {
            delete getSettings().char_descriptions[name];
            saveSettingsDebounced();
            updateSavedCharactersList();
            updateActiveCharactersList();

            // Reload if this was the selected character
            if ($('#nig_char_select').val() === name) {
                loadCharacterDescription(name);
            }

            toastr.info(`Deleted custom description for ${name}`, 'Pawtrait');
        }
    });

    // Persona Description Settings
    $('#nig_persona_select').on('change', function() {
        const personaKey = $(this).val();
        loadPersonaDescription(personaKey);
    });

    $('#nig_save_persona_desc_btn').on('click', savePersonaDescription);

    $('#nig_reset_persona_desc_btn').on('click', resetPersonaDescription);

    $('#nig_refresh_personas_btn').on('click', function() {
        populatePersonaDropdown();
        updateSavedPersonasList();
    });

    // Edit persona description from saved list
    $(document).on('click', '.nig_edit_persona_desc', function() {
        const key = $(this).data('key');
        if (key) {
            $('#nig_persona_select').val(key);
            loadPersonaDescription(key);
            // Scroll to top of Characters tab
            $('.nig_tab_content[data-tab="characters"]').scrollTop(0);
        }
    });

    // Delete persona description
    $(document).on('click', '.nig_delete_persona_desc', function() {
        const key = $(this).data('key');
        const name = power_user.personas?.[key] || key;
        if (key && confirm(`Delete custom description for "${name}"?`)) {
            delete getSettings().persona_descriptions[key];
            saveSettingsDebounced();
            updateSavedPersonasList();

            // Reload if this was the selected persona
            if ($('#nig_persona_select').val() === key) {
                loadPersonaDescription(key);
            }

            toastr.info(`Deleted custom description for ${name}`, 'Pawtrait');
        }
    });
}
