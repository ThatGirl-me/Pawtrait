/** Turns chat messages into image prompts. */

import { getContext, name1, saveSettingsDebounced } from './host.js';
import { getEffectiveCharacterDescriptionByName, getEffectiveUserDescription, loadCharacterCards } from './characters.js';
import { askTextModel, getTextModelLabel, usesTextProfile } from './chat-request.js';
import { addRuntimeLog } from './logs.js';
import { buildSummarizeRequest, cleanPromptAnswer, hasOwnPromptTemplate } from './prompts.js';
import { defaultSettings, extensionName, getSettings } from './settings.js';
import { fetchSummarizerModelsFromAPI, findPreferredSummarizerFromCachedModels } from './summarizer-models.js';
import { cleanText, escapeRegex } from './util.js';

/**
 * The characters these messages are about. A group chat has no current character, so there it is everyone who
 * speaks, or else the last one who did.
 */
export function getSceneCharacters(messages = []) {
    const { groupId, name2, chat } = getContext();
    if (!groupId) return [name2 || 'Character'];

    const speakers = new Set(messages.filter(message => !message.isUser && message.name).map(message => message.name));
    if (speakers.size > 0) return [...speakers];
    const last = (chat || []).filter(message => !message.is_user && !message.is_system && message.name).at(-1);
    return [last?.name || name2 || 'Character'];
}

export function getRecentMessages(depth, fromMessageId = null) {
    const context = getContext();
    const chat = context.chat;
    if (!chat || chat.length === 0) return [];

    const messages = [];

    // If fromMessageId is specified, start from that message
    // Otherwise start from the last message
    const startIndex = fromMessageId !== null ? fromMessageId : chat.length - 1;

    // Get messages starting from startIndex going backwards
    for (let i = startIndex; i >= 0 && messages.length < depth; i--) {
        const message = chat[i];
        if (message && message.mes && !message.is_system) {
            messages.unshift({
                text: message.mes,
                isUser: message.is_user,
                name: message.name || (message.is_user ? (name1 || 'User') : (context.name2 || 'Character')),
                messageId: i,
            });
        }
    }
    return messages;
}

/**
 * Extract visual/scene description from message text
 * Removes dialogue, keeps actions and descriptions
 */
function extractVisualContent(text) {
    let cleaned = cleanText(text);

    // Remove dialogue in various quote styles
    cleaned = cleaned
        .replace(/"[^"]*"/g, '') // Double quotes
        .replace(/“[^”]*”/g, '') // Smart quotes
        .replace(/「[^」]*」/g, '') // Japanese
        .replace(/『[^』]*』/g, '')
        .replace(/«[^»]*»/g, ''); // Guillemets

    // Remove OOC and meta content
    cleaned = cleaned
        .replace(/\([^)]*OOC[^)]*\)/gi, '')
        .replace(/OOC:.*?(?=\n|$)/gi, '')
        .replace(/\{\{[^}]*\}\}/g, '');

    // Clean up whitespace and punctuation
    cleaned = cleaned
        .replace(/\s+/g, ' ')
        .replace(/\s*[,]\s*[,]+/g, ',')
        .replace(/^\s*[,.:;]\s*/, '')
        .trim();

    return cleaned;
}

/**
 * Build image generation prompt from scene content
 * Extracts visual descriptions and formats for image models
 */
function buildImagePrompt(sceneText, charName, userName) {
    // First extract visual content (removes dialogue)
    let prompt = extractVisualContent(sceneText);

    if (!prompt || prompt.length < 20) {
        // Fallback to cleaned full text if extraction removed too much
        prompt = cleanText(sceneText);
    }

    // Replace placeholders with names
    prompt = prompt
        .replace(/\{\{char\}\}/gi, charName || 'the character')
        .replace(/\{\{user\}\}/gi, userName || 'the person');

    return prompt;
}

/**
 * Create a condensed visual summary for image generation
 * Focuses on the most important visual elements
 */
function createVisualSummary(text, charName, userName, maxLength = 800) {
    let content = buildImagePrompt(text, charName, userName);

    if (content.length <= maxLength) {
        return content;
    }

    // Try to extract key sentences (those with visual keywords)
    const visualKeywords = /\b(look|appear|wear|dress|hair|eye|face|body|stand|sit|lie|walk|run|hold|touch|smile|frown|expression|room|place|light|dark|color|red|blue|green|black|white|tall|short|young|old)\w*/gi;

    const sentences = content.split(/[.!?]+/).filter(s => s.trim().length > 10);
    const visualSentences = sentences.filter(s => visualKeywords.test(s));

    if (visualSentences.length > 0) {
        let summary = visualSentences.join('. ').trim();
        if (summary.length > maxLength) {
            summary = summary.substring(0, maxLength - 3) + '...';
        }
        return summary;
    }

    // Fallback: just truncate
    return content.substring(0, maxLength - 3) + '...';
}

function formatSummaryForReadability(summary, characterNames = []) {
    const text = String(summary || '').trim();
    if (!text) return text;

    // Already formatted
    if (text.includes('\nCharacters:') || /\n-\s+\S+:/m.test(text)) {
        let formatted = text
            .replace(/(\n\s*-\s+[^\n]+)\n(?=\s*-\s+)/g, '$1\n\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();

        const sceneIndex = formatted.indexOf('Scene:');
        const charsIndex = formatted.indexOf('Characters:');
        if (sceneIndex !== -1 && charsIndex !== -1 && sceneIndex < charsIndex) {
            const scenePart = formatted.slice(sceneIndex + 'Scene:'.length, charsIndex).trim();
            const charsPart = formatted.slice(charsIndex + 'Characters:'.length).trim();
            formatted = `Characters:\n${charsPart}${scenePart ? `\n\nScene: ${scenePart}` : ''}`;
        }

        return formatted.trim();
    }

    const names = [];
    const seen = new Set();
    for (const name of characterNames) {
        const trimmed = String(name || '').trim();
        const key = trimmed.toLowerCase();
        if (!trimmed || seen.has(key)) continue;
        seen.add(key);
        names.push(trimmed);
    }

    if (names.length === 0) return text;

    const namePattern = names
        .sort((a, b) => b.length - a.length)
        .map(escapeRegex)
        .join('|');

    const labelRegex = new RegExp(`\\b(?:${namePattern})\\s*:`, 'g');
    const matches = [...text.matchAll(labelRegex)];
    if (matches.length === 0) return text;

    const firstStart = matches[0].index ?? 0;
    let scenePart = text.slice(0, firstStart).trim().replace(/[,\s]+$/, '');
    if (scenePart && !/[.!?]$/.test(scenePart)) {
        scenePart += '.';
    }

    const characterLines = [];
    for (let i = 0; i < matches.length; i++) {
        const start = matches[i].index ?? 0;
        const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
        const chunk = text.slice(start, end).trim().replace(/^[,;\s]+/, '').replace(/[,\s]+$/, '');
        if (chunk) characterLines.push(chunk);
    }

    if (characterLines.length === 0) return text;

    const charactersBlock = `Characters:\n- ${characterLines.join('\n\n- ')}`;
    const sceneHeading = scenePart ? `Scene: ${scenePart}` : '';
    return `${charactersBlock}${sceneHeading ? `\n\n${sceneHeading}` : ''}`.trim();
}

/** Messages as "Name: text", so that a text model knows who "I" and "you" are. */
export function toScene(messages) {
    return messages.map(({ name, text }) => `${name}: ${cleanText(text)}`).join('\n\n');
}

/**
 * Use AI to turn a scene into an image prompt
 * @param {string} text
 * @param {{name: string, description?: string, mustAppear?: boolean}[]} additionalCharacters
 */
export async function summarizeWithAI(text, charName, userName, additionalCharacters = []) {
    const settings = getSettings();

    await loadCharacterCards([charName, ...additionalCharacters.map(({ name }) => name)]);
    const people = [{ name: charName || 'Character', description: getEffectiveCharacterDescriptionByName(charName) }];
    if (settings.include_persona !== false) {
        people.push({ name: userName || 'User', description: getEffectiveUserDescription() });
    }
    for (const { name, mustAppear } of additionalCharacters) {
        const known = people.find(person => person.name.toLowerCase() === name.toLowerCase());
        if (known) known.mustAppear ||= mustAppear;
        else people.push({ name, description: getEffectiveCharacterDescriptionByName(name), mustAppear });
    }
    const names = people.map(person => person.name);
    addRuntimeLog('info', 'Summarizer started', {
        model: getTextModelLabel(),
        people: names,
        inputTextLength: text.length,
    });

    const request = buildSummarizeRequest(text, people, userName);
    // Instructions from before version 2.3.0 ask for a list of characters, which needs tidying.
    const readAnswer = answer => (
        hasOwnPromptTemplate('summarizer_system_prompt_template')
            ? formatSummaryForReadability(answer, names)
            : cleanPromptAnswer(answer)
    );

    try {
        addRuntimeLog('debug', 'Summarizer request body', { model: getTextModelLabel(), ...request });
        const summary = await askTextModel(request);
        const formattedSummary = readAnswer(summary);
        addRuntimeLog('info', 'Summarizer completed', {
            model: getTextModelLabel(),
            summaryLength: formattedSummary.length,
            summaryPreview: formattedSummary.substring(0, 1200),
        });
        return formattedSummary;
    } catch (err) {
        console.error(`[${extensionName}] Summarizer error:`, err);
        addRuntimeLog('error', 'Summarizer failed', {
            model: getTextModelLabel(),
            error: err,
        });
        const msg = (err?.message || '').toString().toLowerCase();

        // Detect model missing or provider route errors and try fallback. A profile's model is the user's own choice.
        if (!usesTextProfile() && (msg.includes('model_not_found') || msg.includes('model not found') || msg.includes('503'))) {
            toastr.warning(`Summarizer model "${settings.summarizer_model}" not available. Trying to find an alternative...`, 'Pawtrait');

            // Refresh chat models silently
            await fetchSummarizerModelsFromAPI(true);

            // Try to find a preferred alternative from cached models
            const candidate = findPreferredSummarizerFromCachedModels();
            if (candidate && candidate !== settings.summarizer_model) {
                const previousModel = settings.summarizer_model;
                getSettings().summarizer_model = candidate;
                saveSettingsDebounced();
                toastr.info(`Switched summarizer to ${candidate}. Retrying...`, 'Pawtrait');
                addRuntimeLog('warn', 'Summarizer model switched for retry', {
                    previousModel,
                    candidate,
                });

                try {
                    addRuntimeLog('debug', 'Summarizer retry request body', { model: candidate, ...request });
                    const retrySummary = await askTextModel(request);
                    toastr.success('Summarizer succeeded with alternative model.', 'Pawtrait');
                    addRuntimeLog('info', 'Summarizer retry succeeded', {
                        model: candidate,
                        summaryLength: retrySummary.length,
                    });
                    return readAnswer(retrySummary);
                } catch (e) {
                    console.error(`[${extensionName}] Retry summarizer error:`, e);
                    addRuntimeLog('error', 'Summarizer retry failed', {
                        model: candidate,
                        error: e,
                    });
                    // fall through to local summary
                }
            }

            // Final fallback: local summarizer
            toastr.warning('Falling back to local summarizer.', 'Pawtrait');
            addRuntimeLog('warn', 'Using local summarizer fallback', {
                reason: msg || 'Unknown',
            });
            return createVisualSummary(text, charName, userName, settings.max_prompt_length || 800);
        }

        // Not a handled error - rethrow
        throw err;
    }
}

export async function buildPromptText(prompt, sender = null, messageId = null) {
    const settings = getSettings();
    const context = getContext();
    let sceneCharacters = getSceneCharacters();
    const userName = name1 || 'User';

    // Get the raw message content
    let rawContent = '';
    let scene = '';
    const depth = settings.message_depth || 1;

    if (messageId !== null || sender !== null) {
        const recentMessages = getRecentMessages(depth, messageId);
        if (recentMessages.length > 0) {
            rawContent = recentMessages.map(msg => msg.text).join('\n\n');
            scene = toScene(recentMessages);
            sceneCharacters = getSceneCharacters(recentMessages);
        }
    } else if (prompt) {
        rawContent = prompt;
        scene = cleanText(prompt);
    }
    const [charName, ...otherNames] = sceneCharacters;
    addRuntimeLog('debug', 'Prompt context collected', {
        sender,
        messageId,
        charName,
        userName,
        depth,
        autoSummarize: settings.auto_summarize,
        includeDescriptions: settings.include_descriptions,
        rawContentLength: rawContent.length,
        rawContent,
    });

    if (settings.auto_summarize && rawContent) {
        try {
            const summary = await summarizeWithAI(scene, charName, userName, otherNames.map(name => ({ name })));

            // Add system instruction prefix if set
            let finalPrompt = '';
            if (settings.system_instruction) {
                finalPrompt = settings.system_instruction + '\n\n';
            }
            finalPrompt += summary;

            addRuntimeLog('info', 'Prompt built (auto-summarized)', {
                model: getTextModelLabel(),
                length: finalPrompt.length,
                prompt: finalPrompt,
            });
            return finalPrompt.trim();
        } catch (error) {
            console.warn(`[${extensionName}] Auto-summarize failed, falling back to manual:`, error.message);
            addRuntimeLog('warn', 'Auto-summarize failed, using manual prompt build', {
                error,
            });
            toastr.warning(`Could not summarize, so the message text is used instead. ${error.message}`, 'Pawtrait');
            // Fall through to manual processing
        }
    }

    // Manual processing (no auto-summarize or it failed)
    const parts = [];

    // Start with system instruction (style prefix)
    if (settings.system_instruction) {
        parts.push(settings.system_instruction);
    }

    // Add character visual descriptions if enabled
    if (settings.include_descriptions) {
        const descParts = [];

        await loadCharacterCards([charName]);
        const charDesc = getEffectiveCharacterDescriptionByName(charName);
        if (charDesc) {
            const shortDesc = cleanText(charDesc).substring(0, 300);
            descParts.push(`${charName}: ${shortDesc}`);
        }

        if (settings.include_persona !== false) {
            const userDesc = getEffectiveUserDescription();
            if (userDesc) {
                const shortPersona = cleanText(userDesc).substring(0, 200);
                descParts.push(`${userName}: ${shortPersona}`);
            }
        }

        if (descParts.length > 0) {
            parts.push(`Characters:\n${descParts.join('\n')}`);
        }
    }

    // Build scene prompt from content
    let scenePrompt = '';
    if (rawContent) {
        scenePrompt = buildImagePrompt(rawContent, charName, userName);
    }

    if (scenePrompt) {
        parts.push(`Scene:\n${scenePrompt}`);
    }

    let fullPrompt = parts.join('\n\n');

    // Truncate if too long
    const maxLength = settings.max_prompt_length || defaultSettings.max_prompt_length;
    if (fullPrompt.length > maxLength) {
        // Try to truncate at a sentence boundary
        let truncated = fullPrompt.substring(0, maxLength - 3);
        const lastPeriod = truncated.lastIndexOf('.');
        const lastSpace = truncated.lastIndexOf(' ');
        if (lastPeriod > maxLength - 100) {
            truncated = truncated.substring(0, lastPeriod + 1);
        } else if (lastSpace > maxLength - 50) {
            truncated = truncated.substring(0, lastSpace);
        }
        fullPrompt = truncated + '...';
    }

    addRuntimeLog('info', 'Prompt built (manual)', {
        length: fullPrompt.length,
        prompt: fullPrompt,
    });
    return fullPrompt.trim();
}
