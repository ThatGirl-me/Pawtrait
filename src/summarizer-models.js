/** The summarizer model dropdown. */

import { saveSettingsDebounced } from './host.js';
import { getTextProfiles } from './chat-request.js';
import { addRuntimeLog } from './logs.js';
import { getActiveProvider } from './providers/index.js';
import { getModelList } from './providers/request.js';
import { extensionName, getCurrentApiKey, getSettings } from './settings.js';
import { escapeHtml, hasOption } from './util.js';

let cachedChatModels = []; // Cache for chat/summarizer models
const SUMMARIZER_RECOMMENDED_COUNT = 5;
let summarizerModelListMode = 'recommended'; // 'recommended' | 'all'

/** Lists the connection profiles, and hides the model field while one is chosen because it brings its own model. */
export function updateTextProfileDropdown() {
    const profiles = getTextProfiles();
    const { text_profile_id: chosen } = getSettings();
    const options = [
        ['', 'Same as image provider'],
        ...profiles.map(({ id, name, model }) => [id, `Profile: ${name}${model ? ` (${model})` : ''}`]),
    ];
    // Keep a missing profile visible, so text requests do not move to another service unnoticed.
    if (chosen && !profiles.some(({ id }) => id === chosen)) options.push([chosen, 'Profile not available']);

    $('#nig_text_profile')
        .html(options.map(([id, label]) => `<option value="${escapeHtml(id)}">${escapeHtml(label)}</option>`).join(''))
        .val(chosen);
    $('#nig_summarizer_model_field').toggle(!chosen);
}

export function updateSummarizerModelListToggleButton() {
    const btn = $('#nig_toggle_summarizer_models_btn');
    if (!btn.length) return;

    const icon = btn.find('i');
    if (summarizerModelListMode === 'all') {
        icon.removeClass('fa-list').addClass('fa-star');
        btn.attr('title', 'Show Recommended Models');
    } else {
        icon.removeClass('fa-star').addClass('fa-list');
        btn.attr('title', 'Show All Models');
    }
}

function getSummarizerModelId(model) {
    return String(model?.id || model?.name || '').trim();
}

function getSummarizerModelDisplayName(model) {
    const id = getSummarizerModelId(model);
    return String(model?.description || model?.name || model?.id || id).trim() || id;
}

function getSummarizerModelOutputModalities(model) {
    const raw = model?.output_modalities ?? model?.architecture?.output_modalities ?? [];
    return Array.isArray(raw) ? raw : [];
}

function buildSummarizerCandidates(models) {
    const list = Array.isArray(models) ? models : [];

    return list.filter(m => {
        const id = getSummarizerModelId(m).toLowerCase();

        // Prefer models that can output text (Pollinations format).
        const outputModalities = getSummarizerModelOutputModalities(m);
        if (outputModalities.length > 0) {
            if (!outputModalities.includes('text')) return false;
        }

        // Exclude specialized models (Pollinations specific)
        if (m?.is_specialized === true) return false;

        // Exclude non-text models by name
        if (/image|diffusion|dall-e|flux|stable|midjourney|embed|whisper|tts-|video|seedance|veo|wan|nanobanana|seedream|gptimage|klein/.test(id)) {
            return false;
        }

        // Include if it matches known chat model patterns OR has explicit text output
        const isKnownChatModel = /gpt|openai|claude|gemini|deepseek|llama|mistral|qwen|phi|command|grok|nova|kimi|glm|minimax|perplexity|sonar/.test(id);
        const hasTextOutput = outputModalities.includes('text');

        return isKnownChatModel || hasTextOutput;
    });
}

function sortSummarizerCandidates(candidates) {
    const preferenceOrder = [
        'openai-fast',
        'nova-fast',
        'gemini-fast',
        'gpt-4o-mini',
        'gpt-4.1-nano',
        'gpt-4.1-mini',
        'gpt-4o',
        'deepseek-chat',
        'deepseek',
        'gemini-2.5-flash',
        'gemini-2.0-flash',
        'gpt-3.5',
        'gemini-flash',
        'claude-3.5-haiku',
        'claude-3-haiku',
        'claude-haiku',
        'claude',
        'openai',
        'gemini',
        'mistral',
        'grok',
        'llama',
        'qwen',
        'phi',
        'command',
        'kimi',
        'glm',
        'minimax',
        'perplexity',
        'sonar',
        'nova',
    ];

    const scoreFor = (model) => {
        const id = getSummarizerModelId(model).toLowerCase();
        const idx = preferenceOrder.findIndex(p => id.includes(p));
        return idx === -1 ? 999 : idx;
    };

    return [...candidates].sort((a, b) => {
        const scoreA = scoreFor(a);
        const scoreB = scoreFor(b);
        if (scoreA !== scoreB) return scoreA - scoreB;
        return getSummarizerModelId(a).localeCompare(getSummarizerModelId(b));
    });
}

function updateSummarizerDropdown(models, mode = summarizerModelListMode) {
    const select = $('#nig_summarizer_model');
    if (!select.length) return;

    const settings = getSettings();
    const previousValue = select.val();
    const savedValue = settings.summarizer_model;
    const desiredValue = savedValue || previousValue;

    const candidates = sortSummarizerCandidates(buildSummarizerCandidates(models));

    let visible = mode === 'all'
        ? candidates
        : candidates.slice(0, SUMMARIZER_RECOMMENDED_COUNT);

    // Keep the current/saved model visible even if it's not in the top list.
    if (desiredValue && !visible.some(m => getSummarizerModelId(m) === desiredValue)) {
        const found = candidates.find(m => getSummarizerModelId(m) === desiredValue)
            || (Array.isArray(models) ? models.find(m => getSummarizerModelId(m) === desiredValue) : null);
        if (found) {
            visible = [found, ...visible.filter(m => getSummarizerModelId(m) !== desiredValue)];
        }
    }

    select.empty();

    if (visible.length === 0) {
        // Fallback: show first 15 models that output text, then first 15 overall.
        const fallbackModels = (Array.isArray(models) ? models : [])
            .filter(m => getSummarizerModelOutputModalities(m).includes('text') && m?.is_specialized !== true)
            .slice(0, 15);
        const finalFallback = fallbackModels.length > 0 ? fallbackModels : (Array.isArray(models) ? models.slice(0, 15) : []);

        for (const m of finalFallback) {
            const modelId = getSummarizerModelId(m);
            const displayName = getSummarizerModelDisplayName(m);
            if (modelId) select.append(`<option value="${escapeHtml(modelId)}">${escapeHtml(displayName)}</option>`);
        }
    } else {
        for (const m of visible) {
            const modelId = getSummarizerModelId(m);
            const displayName = getSummarizerModelDisplayName(m);
            if (modelId) select.append(`<option value="${escapeHtml(modelId)}">${escapeHtml(displayName)}</option>`);
        }
    }

    if (savedValue && hasOption(select, savedValue)) {
        select.val(savedValue);
    } else if (previousValue && hasOption(select, previousValue)) {
        select.val(previousValue);
        settings.summarizer_model = previousValue;
        saveSettingsDebounced();
    } else if (select.find('option').length > 0) {
        const firstVal = select.find('option').first().val();
        select.val(firstVal);
        settings.summarizer_model = firstVal;
        saveSettingsDebounced();
    }
}

export function findPreferredSummarizerFromCachedModels() {
    const prefs = ['deepseek-chat', 'gpt-4o-mini', 'gpt-4.1-nano', 'gpt-4o', 'gpt-4', 'gpt-3.5', 'claude-3-haiku', 'gemini-2.0-flash'];
    const ids = cachedChatModels.map(m => (m.id || m.name || '').toString().toLowerCase());
    for (const p of prefs) {
        const found = cachedChatModels.find(m => ids.includes((m.id || m.name || '').toString().toLowerCase()) && (m.id || m.name || '').toString().toLowerCase().includes(p));
        if (found) return found.id || found.name;
    }
    // Fallback: return first chat-like model
    const chatLike = cachedChatModels.find(m => /(gpt|claude|gemini|deepseek|chat|sonnet)/i.test(m.id || m.name || ''));
    return chatLike ? (chatLike.id || chatLike.name) : null;
}

export async function fetchSummarizerModelsFromAPI(silent = false) {
    const provider = getActiveProvider();
    const url = provider.chatModelsUrl || provider.modelsTestUrl || getSettings().api_endpoint;
    if (!url) {
        if (!silent) toastr.info('Model listing not available for selected provider.', 'Pawtrait');
        return;
    }

    const icon = $('#nig_fetch_summarizer_models_btn i').removeClass('fa-rotate').addClass('fa-spinner fa-spin');
    try {
        cachedChatModels = await getModelList(url, { label: provider.name, apiKey: getCurrentApiKey() });
        addRuntimeLog('info', 'Summarizer models fetched', { provider: provider.id, count: cachedChatModels.length });
        updateSummarizerDropdown(cachedChatModels, summarizerModelListMode);
        updateSummarizerModelListToggleButton();
        if (!silent) toastr.success(`Found ${cachedChatModels.length} models`, 'Pawtrait');
    } catch (error) {
        console.error(`[${extensionName}] Error fetching summarizer models:`, error);
        addRuntimeLog('error', 'Failed to fetch summarizer models', { provider: provider.id, url, error });
        if (!silent) toastr.error(`Failed to fetch models: ${error.message}`, 'Pawtrait');
    } finally {
        icon.removeClass('fa-spinner fa-spin').addClass('fa-rotate');
    }
}

export async function toggleSummarizerModelList() {
    summarizerModelListMode = summarizerModelListMode === 'all' ? 'recommended' : 'all';
    updateSummarizerModelListToggleButton();

    if (cachedChatModels.length === 0) {
        await fetchSummarizerModelsFromAPI(false);
        return;
    }
    updateSummarizerDropdown(cachedChatModels, summarizerModelListMode);
}
