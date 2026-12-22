/**
 * Pawtrait 🐾
 * Multi-provider image generation with avatar references and character context
 * Author: ThatGirl-me
 *
 * This file starts the extension. The rest lives in src/, with one file per provider in src/providers/.
 */

import {
    ARGUMENT_TYPE,
    event_types,
    eventSource,
    SlashCommand,
    SlashCommandArgument,
    SlashCommandParser,
} from './src/host.js';
import {
    bindCharacterEvents,
    populateActiveCharacterDropdown,
    populateCharacterDropdown,
    updateActiveCharactersList,
    updateSavedCharactersList,
} from './src/characters.js';
import { getTextModelLabel } from './src/chat-request.js';
import { bindConnectionEvents, bindConnectionTest } from './src/connection.js';
import { moveGalleryToFiles } from './src/gallery.js';
import { bindGenerationEvents, bindPromptPreview, slashCommandHandler } from './src/generate.js';
import { addRuntimeLog, bindLogEvents } from './src/logs.js';
import { bindMessageButton, injectAllMessageButtons } from './src/message-popup.js';
import { bindPanelEvents } from './src/panel.js';
import { loadSettings } from './src/settings-ui.js';
import { extensionName, getSettings } from './src/settings.js';
import { updateTextProfileDropdown } from './src/summarizer-models.js';
import { bindStudioEvents, refreshStudioPeople, studioSlashCommandHandler } from './src/studio.js';

jQuery(async () => {
    addRuntimeLog('info', 'Pawtrait extension initializing');

    try {
        // Load settings template relative to this script so it works even if the
        // extension folder name differs in case (Linux is case-sensitive).
        const templateUrl = new URL('settings.html', import.meta.url);
        const response = await fetch(templateUrl);
        if (!response.ok) throw new Error(`Failed to load template`);
        $('#extensions_settings').append(await response.text());
    } catch (error) {
        console.error(`[${extensionName}] Error:`, error);
        addRuntimeLog('error', 'Failed to load settings template', { error });
        toastr.error('Failed to load settings.', 'Pawtrait');
        return;
    }

    await loadSettings();
    addRuntimeLog('info', 'Settings loaded', {
        provider: getSettings().provider,
        model: getSettings().model,
        summarizer: getTextModelLabel(),
    });

    // Delayed refresh of character dropdown to ensure characters are loaded
    setTimeout(populateCharacterDropdown, 1000);
    setTimeout(populateActiveCharacterDropdown, 1100);
    setTimeout(updateActiveCharactersList, 1200);

    bindLogEvents();
    bindConnectionEvents();
    bindConnectionTest();
    bindPanelEvents(); // After the connection events, because it shows their result.
    bindCharacterEvents();
    bindGenerationEvents();
    bindPromptPreview();
    bindStudioEvents();
    bindMessageButton();

    // Events
    eventSource.on(event_types.USER_MESSAGE_RENDERED, () => setTimeout(injectAllMessageButtons, 100));
    eventSource.on(event_types.MORE_MESSAGES_LOADED, injectAllMessageButtons);
    eventSource.on(event_types.CHAT_CHANGED, () => {
        setTimeout(injectAllMessageButtons, 100);
        setTimeout(populateCharacterDropdown, 200);
        setTimeout(populateActiveCharacterDropdown, 250);
        setTimeout(refreshStudioPeople, 300);
        updateActiveCharactersList();
        updateSavedCharactersList();
    });
    eventSource.on(event_types.PERSONA_CHANGED, refreshStudioPeople);
    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, () => setTimeout(injectAllMessageButtons, 100));
    eventSource.on(event_types.CHAT_CREATED, () => setTimeout(injectAllMessageButtons, 100));
    eventSource.on(event_types.CHARACTER_PAGE_LOADED, () => {
        setTimeout(populateCharacterDropdown, 200);
        setTimeout(populateActiveCharacterDropdown, 250);
        updateActiveCharactersList();
    });
    eventSource.on(event_types.APP_READY, () => {
        setTimeout(populateCharacterDropdown, 500);
        setTimeout(populateActiveCharacterDropdown, 600);
        setTimeout(refreshStudioPeople, 700);
        updateActiveCharactersList();
        updateTextProfileDropdown();
    });

    // The profile list changes when a profile is added, edited or deleted.
    for (const type of ['CREATED', 'UPDATED', 'DELETED']) {
        eventSource.on(event_types[`CONNECTION_PROFILE_${type}`], () => setTimeout(updateTextProfileDropdown));
    }

    setTimeout(injectAllMessageButtons, 500);

    // Slash command
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'pawtrait',
        returns: 'Generated image URL',
        callback: slashCommandHandler,
        aliases: ['pawimg'],
        unnamedArgumentList: [
            SlashCommandArgument.fromProps({
                description: 'Prompt',
                typeList: [ARGUMENT_TYPE.STRING],
                isRequired: true,
            }),
        ],
        helpString: 'Generate image. Example: /pawtrait a sunset',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'pawstudio',
        returns: 'Generated image URL',
        callback: studioSlashCommandHandler,
        aliases: ['studio'],
        unnamedArgumentList: [
            SlashCommandArgument.fromProps({
                description: 'Prompt',
                typeList: [ARGUMENT_TYPE.STRING],
                isRequired: true,
            }),
        ],
        helpString: 'Generate image via Studio (standalone, no message context). Example: /pawstudio a sunset over mountains',
    }));

    addRuntimeLog('info', 'Pawtrait extension loaded');
    moveGalleryToFiles();
});
