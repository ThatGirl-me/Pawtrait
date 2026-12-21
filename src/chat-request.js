import { getActiveProvider } from './providers/index.js';
import { postJson } from './providers/request.js';
import { getCurrentApiKey, getSettings } from './settings.js';

/** Sends a text request (Summarize, Enhance, auto negative) to the active provider. */
export function sendChatRequest(body) {
    const provider = getActiveProvider();
    const url = provider.chatUrl || getSettings().api_endpoint;
    if (!url) throw new Error('No chat endpoint configured for selected provider.');
    return postJson(url, body, { label: `${provider.name} chat`, apiKey: getCurrentApiKey() });
}
