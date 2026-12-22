/**
 * Text requests: Summarize, Enhance and auto negative.
 * They go to the image provider, or to a connection profile of SillyTavern / SillyBunny if one is chosen.
 */

import { getContext } from './host.js';
import { getActiveProvider } from './providers/index.js';
import { postJson } from './providers/request.js';
import { getCurrentApiKey, getSettings } from './settings.js';

// Thinking models spend part of the limit before they answer, so a profile gets at least this much.
const PROFILE_MIN_TOKENS = 4096;

/** Profiles that can answer text requests. Empty if the Connection Profiles extension is off. */
export function getTextProfiles() {
    const { ConnectionManagerRequestService: service, extensionSettings } = getContext();
    if (!service || extensionSettings.disabledExtensions?.includes('connection-manager')) return [];
    return (extensionSettings.connectionManager?.profiles || []).filter(profile => {
        try {
            return service.isProfileSupported(profile);
        } catch {
            return false; // SillyBunny throws for a profile whose API it does not know.
        }
    });
}

function getChosenProfile() {
    return getTextProfiles().find(profile => profile.id === getSettings().text_profile_id);
}

export function usesTextProfile() {
    return Boolean(getSettings().text_profile_id);
}

/** The model or profile that answers, for the Logs tab. */
export function getTextModelLabel() {
    if (!usesTextProfile()) return getSettings().summarizer_model;
    return `Profile: ${getChosenProfile()?.name || 'missing'}`;
}

/** Why text requests cannot work with the current settings, or null if they can. */
export function getTextModelProblem() {
    if (usesTextProfile()) {
        return getChosenProfile() ? null : 'The chosen connection profile is not available. Pick another one in the Connection tab.';
    }
    if (!getCurrentApiKey()) return 'Add an API key, or choose a connection profile for text in the Connection tab.';
    if (!getSettings().summarizer_model) return 'No summarizer model configured. Set one in the Connection tab.';
    return null;
}

async function askProfile(messages, maxTokens) {
    const { ConnectionManagerRequestService: service } = getContext();
    try {
        // The temperature is left to the profile's preset, because some models reject one.
        const reply = await service.sendRequest(getChosenProfile().id, messages, Math.max(maxTokens, PROFILE_MIN_TOKENS));
        return reply?.content;
    } catch (error) {
        // The host only says "API request failed" and keeps the reason in the cause.
        throw new Error(`${getTextModelLabel()}: ${error.cause?.message || error.message}`, { cause: error });
    }
}

async function askProvider(messages, maxTokens, temperature) {
    const provider = getActiveProvider();
    const url = provider.chatUrl || getSettings().api_endpoint;
    if (!url) throw new Error('No chat endpoint configured for selected provider.');
    const body = { model: getSettings().summarizer_model, messages, max_tokens: maxTokens, temperature };
    const reply = await postJson(url, body, { label: `${provider.name} chat`, apiKey: getCurrentApiKey() });
    return reply.choices?.[0]?.message?.content;
}

/** Sends a system and a user message, and returns the answer as text. */
export async function askTextModel({ system, user, maxTokens, temperature }) {
    const problem = getTextModelProblem();
    if (problem) throw new Error(problem);

    const messages = [{ role: 'system', content: system }, { role: 'user', content: user }];
    const answer = usesTextProfile()
        ? await askProfile(messages, maxTokens)
        : await askProvider(messages, maxTokens, temperature);
    const text = typeof answer === 'string' ? answer.trim() : '';
    if (!text) throw new Error(`${getTextModelLabel()} returned an empty answer.`);
    return text;
}
