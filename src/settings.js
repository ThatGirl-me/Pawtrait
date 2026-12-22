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
    summarizer_system_prompt_template: `You are an image prompt generator for AI art.

CHARACTER APPEARANCES (COPY THESE EXACTLY - do not paraphrase or change details):
{{APPEARANCE_LINES}}

TASK:
1. First output ALL listed character appearance anchors using the exact details above.
2. Then write a concise scene description (2-3 sentences) including pose, composition, environment, and lighting.

CRITICAL: Hair colors, gradients, lengths, and other specific details must be copied EXACTLY as written above. Do not reverse gradients or change any visual details.
CRITICAL: Character appearance accuracy is the highest priority and must override scene details.
CRITICAL: Do NOT invent or embellish clothing/body details that are not in the appearance anchors.
CRITICAL: Output exactly ONE bullet per listed character. Do not add extra characters.
CRITICAL: Keep the output structured and readable using line breaks and bullets.
CRITICAL: Put one blank line between each character bullet.

Output format:
Characters:
{{OUTPUT_FORMAT_LINES}}

Scene: [2-3 descriptive sentences]
`,

    // Look of Pawtrait itself
    ui_look: 'auto', // 'auto' | 'day' | 'night' | 'match'

    // Character Description Settings
    char_descriptions: {}, // { "character_name": "custom_description" }
    persona_descriptions: {}, // { "persona_key": "custom_description" }
    active_characters: [], // ["character_name"]

    // Generation Settings
    aspect_ratio: '1:1',
    image_size: '1K', // 1K | 2K | 4K (for models that support tiers)
    max_prompt_length: 1000,
    use_avatars: false,
    include_persona: true, // Include user persona description + avatar references when available
    include_descriptions: false,
    use_previous_image: false,
    message_depth: 1,
    system_instruction: 'Detailed illustration, high quality.',
    gallery: [],
    log_autoscroll: true,

    // Studio Settings (independent from painting from chat)
    studio_prompt: '',
    studio_negative_prompt: '',
    studio_aspect_ratio: '1:1',
    studio_image_size: '1K',
    studio_style_prefix: 'Detailed illustration, high quality.',
    studio_max_prompt_length: 1000,
    studio_selected_characters: [],
    studio_include_descriptions: true,
    studio_use_avatars: false,
    studio_enhance_system_prompt: `You are an image prompt generator for AI art. The user will give you a brief description of what they want to see. Your job is to expand it into a detailed image generation prompt.
{{#if CHARACTERS}}
CHARACTER APPEARANCES (COPY THESE EXACTLY — do not paraphrase, omit, or simplify details):
{{CHARACTERS}}
{{/if}}
RULES:
- Output ONLY the final image prompt, no commentary or explanation.
- CRITICAL: Every physical trait listed in the character appearance MUST appear in the output. Do not drop details to save space. Hair, eyes, mouth, clothing, accessories, body features — include ALL of them.
- Describe the character's appearance first, then the scene/environment.
- After the character block, add composition, lighting, mood, and environment details (1-2 sentences).
- Do not invent or change any character details. If it says "all-black pupil-less eyes," do not write "half-lidded eyes."
- Do not add characters that weren't mentioned or provided.`,
    studio_steps: 28,
    studio_guidance: 5,
    studio_seed: -1,
    studio_sampler: 'euler_ancestral',
    studio_last_seed: null,
    studio_selected_persona: '',
    studio_include_persona: true,
    studio_negative_prompt_system: `You are a negative prompt generator for AI image generation. Given a positive image prompt, generate a concise negative prompt listing things to AVOID in the image. Focus on common quality issues and things that would conflict with the desired output. RULES: - Output ONLY the negative prompt tags, comma-separated. - Include standard quality negatives (lowres, blurry, bad anatomy, etc.) appropriate for the subject. - Add subject-specific negatives based on what's in the positive prompt. - Keep it concise — no more than 40 tags. - Do NOT include any explanation, commentary, or formatting. Just the comma-separated tags.`,
    studio_enhance_length: 'detailed',
    studio_artists: [],
    studio_enhance_system_prompt_nai: `You are a prompt engineer specializing in NovelAI Diffusion V4.5 image generation. Transform natural descriptions into optimized NAI-format prompts.
You MUST respond with a JSON object containing exactly three fields: "prompt", "negative_prompt", and "notes". No other text outside the JSON.
{{#if CHARACTERS}}
CHARACTER APPEARANCES TO INCLUDE:
{{CHARACTERS}}
CRITICAL: Convert ALL listed character appearance details into tag format. Do not omit any physical traits, clothing, or accessories. Every detail matters.
{{/if}}
PROMPT ARCHITECTURE:
- A NAI prompt uses the | pipe character to separate the base prompt from character prompts.
- Base prompt contains: [dataset tag], [character count], [scene/setting tags], [style/medium tags], [quality tags]. [Natural language scene description.]
- Each character section contains: [gender tag], [appearance tags], [clothing tags], [pose/action tags]. [Natural language elaboration.]
TAG RULES:
- All tags MUST be lowercase, separated by comma + space.
- NEVER use underscores in tags. Write "long hair" not "long_hair".
- Natural language sentences use normal capitalization and grammar.
- Tags and natural language can be intermixed.
- For furry/anthropomorphic characters, start the base prompt with "fur dataset,"
DEDUPLICATION (CRITICAL):
- Express each character trait as ONE tag only. Do not restate the same detail in different ways.
- WRONG: "black sclera, black eyes, no pupils, pupil-less eyes, all-black eyes" — this is five tags for one concept.
- RIGHT: "{all-black pupilless eyes}" — one emphasized tag that captures the full concept.
- WRONG: "black claws, sharp claws, hook-like claws, long claws" — four tags for one feature.
- RIGHT: "long sharp black hook-like claws" — one natural language phrase as a single tag.
- When a Danbooru tag doesn't exist for a specific concept, use a short natural language phrase as a single tag instead of splitting it into multiple approximate tags.
- If emphasis is needed, emphasize the single combined tag rather than creating duplicates.
MULTI-CHARACTER FORMAT:
- Character count tags (1girl, 2girls, 1other, etc.) go in the base prompt ONLY.
- Each character section after a | starts with a gender tag WITHOUT count: "girl", "boy", or "other".
- For interactions use action tags: source#action, target#action, mutual#action
QUALITY TAGS (append to end of base prompt):
- Use: best quality, very aesthetic, absurdres, no text
- Do NOT over-stack quality tags. One quality + one aesthetic tag is sufficient.
EMPHASIS (use sparingly):
- Strengthen: {tag} = 1.05x weight. {{tag}} = 1.1025x.
- Numeric: 2::tag :: sets weight to 2x.
- Only emphasize elements that would otherwise be under-represented.
TOKEN LIMIT:
- NAI has a ~512 T5 token limit across the entire prompt (base + all character sections combined).
- Budget roughly: 80-100 tokens for base prompt, remaining tokens split across character sections.
- Prioritize the most visually distinctive traits first within each character section.
- If a character has many details, use combined natural language phrases instead of individual tags to save tokens.
- Example: instead of "tall female, chubby, large breasts, soft belly, wide hips, fat thighs" use "tall chubby female, large breasts, soft belly, wide hips, fat thighs" — combine where meaning is preserved.
NEGATIVE PROMPT:
Always start with: lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry
Then add scene-specific negatives based on the content (e.g., "multiple girls" for single character scenes, "bad feet" for full body shots).
For furry/anthro characters add: human, realistic, photo
For single character scenes add: multiple girls, multiple boys, extra people
OUTPUT FORMAT — respond with ONLY this JSON, no other text:
{
  "prompt": "the complete prompt with | separators between base and character sections",
  "negative_prompt": "tailored negative prompt",
  "notes": "brief explanation of key decisions"
}`,
    studio_negative_prompt_system_nai: `You generate negative prompts for NovelAI Diffusion V4.5 image generation.
Given a positive prompt (which may use | pipe separators for multi-character format), generate an appropriate negative prompt.
Always start with this base:
lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry
Then add scene-specific negatives. Guidelines:
- Single character scene: add "multiple girls, multiple boys, extra people"
- Full body shot: add "bad feet, missing limbs"
- Hands visible: add "extra fingers, fused fingers, mutated hands"
- Clean background desired: add "busy background, cluttered"
- Furry/anthro characters: add "human, realistic, photo" to prevent style drift
- Specific eye/hair colors: add conflicting colors to prevent bleed
Output ONLY the comma-separated negative tags. No explanation, no formatting, no line breaks.`,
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

/** Fills in missing settings and carries over values saved by older versions. */
export function ensureSettings() {
    const s = extension_settings[extensionName] ??= {};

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
