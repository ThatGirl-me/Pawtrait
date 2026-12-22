/** Default settings, saved settings and API keys. */

import { extension_settings } from './host.js';

export const extensionName = 'pawtrait';

export const defaultSettings = {
    // API Settings
    provider: 'nano-gpt', // 'nano-gpt' | 'openrouter' | 'linkapi' | 'novelai' | 'pollinations' | 'custom'
    api_endpoint: 'https://nano-gpt.com/api/v1/images',
    custom_api_endpoint: '',
    api_key: '',  // Legacy - kept for backwards compatibility
    model: 'hidream',

    // Per-provider API keys
    api_keys: {
        'nano-gpt': '',
        'openrouter': '',
        'linkapi': '',
        'novelai': '',
        'pollinations': '',  // Required for Pollinations
        'custom': '',
    },

    // Summarizer Settings
    auto_summarize: false,
    summarizer_model: 'deepseek-chat-cheaper',
    text_profile_id: '', // Connection profile for text requests. Empty: use the image provider.
    prompt_format: 'auto', // 'auto' | 'natural' | 'tags': what prompts for the image model look like

    // The user's own instructions for the text model. Empty: use the ones in src/prompts.js.
    summarizer_system_prompt_template: '',
    studio_enhance_system_prompt: '',
    studio_enhance_system_prompt_nai: '',
    prompt_defaults_version: 2, // See updateOldPromptDefaults

    // Look of Pawtrait itself
    ui_look: 'auto', // 'auto' | 'day' | 'night' | 'match'

    // Character Description Settings
    char_descriptions: {}, // { "character_name": "custom_description" }
    persona_descriptions: {}, // { "persona_key": "custom_description" }
    active_characters: [], // ["character_name"]

    // Generation Settings
    aspect_ratio: '1:1',
    image_size: '1K', // 1K | 2K | 4K (for models that support tiers)
    max_prompt_length: 3000,
    use_avatars: false,
    include_persona: true, // Include user persona description + avatar references when available
    include_descriptions: false,
    use_previous_image: false,
    message_depth: 1,
    system_instruction: 'Detailed illustration.',
    gallery: [],
    log_autoscroll: true,

    // Studio Settings (independent from painting from chat)
    studio_prompt: '',
    studio_negative_prompt: '',
    studio_aspect_ratio: '1:1',
    studio_image_size: '1K',
    studio_style_prefix: 'Detailed illustration.',
    studio_max_prompt_length: 3000,
    studio_selected_characters: [],
    studio_include_descriptions: true,
    studio_use_avatars: false,
    studio_steps: 28,
    studio_guidance: 5,
    studio_seed: -1,
    studio_sampler: 'euler_ancestral',
    studio_last_seed: null,
    studio_selected_persona: '',
    studio_include_persona: true,
    studio_enhance_length: 'detailed',
    studio_artists: [],
    studio_enhanced: null, // { text, people }: the last answer of Enhance and whom it describes
};

/**
 * Get the API key for the currently selected provider
 */
export function getCurrentApiKey() {
    const settings = extension_settings[extensionName];
    const provider = settings.provider || 'nano-gpt';

    // Use the provider-specific key if it exists (even if it's intentionally blank)
    if (settings.api_keys && settings.api_keys[provider] !== undefined) {
        return settings.api_keys[provider] || '';
    }

    // Legacy fallback for older installs that don't have provider keys yet
    return settings.api_key || '';
}

/**
 * Set the API key for the currently selected provider
 */
export function setCurrentApiKey(key) {
    const settings = extension_settings[extensionName];
    const provider = settings.provider || 'nano-gpt';

    if (!settings.api_keys) {
        settings.api_keys = { ...defaultSettings.api_keys };
    }
    settings.api_keys[provider] = key;

    // Also update legacy field for backwards compatibility
    settings.api_key = key;
}

export function getSettings() {
    return extension_settings[extensionName];
}

/** Unknown provider ids are treated as a custom endpoint. */
export function getProviderId() {
    const id = getSettings()?.provider || defaultSettings.provider;
    return id in defaultSettings.api_keys ? id : 'custom';
}

// Checksums of the instructions that versions before 2.3.0 copied into the settings.
const OLD_BUILT_IN_PROMPTS = {
    summarizer_system_prompt_template: [2174142270],
    studio_enhance_system_prompt: [3335989000, 3052649086],
    studio_enhance_system_prompt_nai: [2323926510, 1275790329],
};

function getChecksum(text) {
    let sum = 0;
    for (const character of text.replaceAll('\r\n', '\n').trim()) sum = (Math.imul(sum, 31) + character.codePointAt(0)) | 0;
    return sum >>> 0;
}

/** Replaces old built-in values once. Anything the user changed stays. */
function updateOldPromptDefaults(s) {
    if (s.prompt_defaults_version >= 2) return;
    for (const [key, checksums] of Object.entries(OLD_BUILT_IN_PROMPTS)) {
        if (typeof s[key] === 'string' && checksums.includes(getChecksum(s[key]))) s[key] = '';
    }
    for (const key of ['system_instruction', 'studio_style_prefix']) {
        if (s[key] === 'Detailed illustration, high quality.') s[key] = defaultSettings[key];
    }
    for (const key of ['max_prompt_length', 'studio_max_prompt_length']) {
        if (s[key] === 1000) s[key] = defaultSettings[key];
    }
    s.prompt_defaults_version = 2;
}

/** Fills in missing settings and carries over values saved by older versions. */
export function ensureSettings() {
    const s = extension_settings[extensionName] ??= {};
    updateOldPromptDefaults(s);

    for (const [key, value] of Object.entries(defaultSettings)) {
        if (s[key] === undefined) s[key] = structuredClone(value);
    }

    s.api_keys = { ...defaultSettings.api_keys, ...s.api_keys };

    // Versions before per-provider keys had a single api_key.
    const hasAnyProviderKey = Object.values(s.api_keys).some(value => String(value || '').trim());
    if (s.api_key && !hasAnyProviderKey) {
        s.api_keys[s.provider] = s.api_key;
    }

    if (!s.custom_api_endpoint && s.provider === 'custom' && s.api_endpoint) {
        s.custom_api_endpoint = s.api_endpoint;
    }

    return s;
}
