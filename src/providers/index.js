/**
 * Every provider is an object with:
 *   id, name               shown to the user and saved in settings
 *   modelsUrl              image model list; or staticModels + defaultModel
 *   modelsTestUrl          used by Test Connection and as the chat model list (chatModelsUrl overrides the latter)
 *   chatUrl                used by Summarize and Enhance
 *   parseModels(models)    optional: keep image models only, set _supportsImageInput or _catalog (see catalog.js)
 *   generate(request, { settings, apiKey, profile })  resolves to { imageData, mimeType, seed? } or throws
 * To add one: create its file, list it here, and add its id to api_keys in settings.js and to settings.html.
 */

import { custom } from './custom.js';
import { linkapi } from './linkapi.js';
import { nanogpt } from './nanogpt.js';
import { novelai } from './novelai.js';
import { openrouter } from './openrouter.js';
import { pollinations } from './pollinations.js';
import { getProviderId } from '../settings.js';

const PROVIDERS = Object.fromEntries(
    [nanogpt, openrouter, linkapi, novelai, pollinations, custom].map(provider => [provider.id, provider]),
);

export function getActiveProvider() {
    return PROVIDERS[getProviderId()];
}
