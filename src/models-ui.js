/** The model dropdown and the controls that depend on the chosen model. */

import { saveSettingsDebounced } from './host.js';
import { ASPECT_RATIO_LABELS } from './image-options.js';
import { addRuntimeLog } from './logs.js';
import {
    findCachedModelById,
    getEffectiveAspectRatioForModel,
    getEffectiveModelSizeOption,
    getModelAspectRatioOptions,
    getModelImageSizeOptions,
    getModelRuntimeProfile,
    getStudioEnhanceFormat,
    setCachedModels,
    supportsImageInput,
} from './model-profile.js';
import { getActiveProvider } from './providers/index.js';
import { getModelList } from './providers/request.js';
import { defaultSettings, extensionName, getCurrentApiKey, getSettings } from './settings.js';
import { escapeHtml, hasOption } from './util.js';

export function updateStudioFormatBadge() {
    const format = getStudioEnhanceFormat();
    const badge = $('#nig_studio_format_badge');
    if (format === 'nai') {
        badge.text('NAI Format')
            .attr('title', 'NAI Diffusion structured format')
            .removeClass('nig_format_natural nig_format_tags')
            .addClass('nig_format_nai');
    } else if (format === 'tags') {
        badge.text('Tags + Prose')
            .attr('title', 'Model expects tag-based prompts')
            .removeClass('nig_format_natural nig_format_nai')
            .addClass('nig_format_tags');
    } else {
        badge.text('Natural Language')
            .attr('title', 'Model expects natural language prompts')
            .removeClass('nig_format_tags nig_format_nai')
            .addClass('nig_format_natural');
    }
    $('#nig_studio_nai_enhance_field').toggle(format === 'nai');
    $('#nig_studio_general_enhance_field').toggle(format !== 'nai');
}

function fillRatioSelect(select, profile, selected) {
    const ratios = getModelAspectRatioOptions(profile);
    if (!ratios.includes(selected)) ratios.push(selected); // Saved for a model whose list is still loading
    select.html(ratios
        .map(ratio => `<option value="${escapeHtml(ratio)}">${escapeHtml(ASPECT_RATIO_LABELS[ratio] || ratio)}</option>`)
        .join(''));
    select.val(selected);
}

export function updateGenerationControlOptions(modelId = null) {
    const settings = getSettings();
    const hasExplicitModel = modelId !== null && modelId !== undefined;
    const selectedModel = hasExplicitModel ? String(modelId || '') : settings.model;
    const profile = getModelRuntimeProfile(selectedModel);

    const ratioSelect = $('#nig_aspect_ratio');
    if (ratioSelect.length) {
        const effectiveRatio = getEffectiveAspectRatioForModel(settings.aspect_ratio, selectedModel);
        fillRatioSelect(ratioSelect, profile, effectiveRatio);

        if (settings.aspect_ratio !== effectiveRatio) {
            settings.aspect_ratio = effectiveRatio;
            saveSettingsDebounced();
        }
    }

    const sizeField = $('#nig_image_size_field');
    const sizeSelect = $('#nig_image_size');
    if (!sizeField.length || !sizeSelect.length) {
        return;
    }

    const ratioForSize = settings.aspect_ratio || defaultSettings.aspect_ratio;
    const availableSizes = getModelImageSizeOptions(profile, ratioForSize);
    if (availableSizes.length === 0) {
        sizeField.hide();
        return;
    }

    sizeField.show();
    const sizeHtml = availableSizes
        .map(size => `<option value="${escapeHtml(size)}">${escapeHtml(size)}</option>`)
        .join('');
    sizeSelect.html(sizeHtml);

    const effectiveSize = getEffectiveModelSizeOption(profile, settings.image_size, ratioForSize);
    sizeSelect.val(effectiveSize);

    if (settings.image_size !== effectiveSize) {
        settings.image_size = effectiveSize;
        saveSettingsDebounced();
    }
}

export function updateStudioControlVisibility(modelId = null) {
    const settings = getSettings();
    const selectedModel = modelId ? String(modelId) : settings.model;
    const profile = getModelRuntimeProfile(selectedModel);

    // Update aspect ratio dropdown
    const ratioSelect = $('#nig_studio_aspect_ratio');
    if (ratioSelect.length) {
        const effectiveRatio = getEffectiveAspectRatioForModel(settings.studio_aspect_ratio, selectedModel);
        fillRatioSelect(ratioSelect, profile, effectiveRatio);
        if (settings.studio_aspect_ratio !== effectiveRatio) {
            settings.studio_aspect_ratio = effectiveRatio;
            saveSettingsDebounced();
        }
    }

    // Update image size dropdown
    const sizeField = $('#nig_studio_image_size_field');
    const sizeSelect = $('#nig_studio_image_size');
    if (sizeField.length && sizeSelect.length) {
        const ratioForSize = settings.studio_aspect_ratio || defaultSettings.studio_aspect_ratio;
        const availableSizes = getModelImageSizeOptions(profile, ratioForSize);
        if (availableSizes.length === 0) {
            sizeField.hide();
        } else {
            sizeField.show();
            const sizeHtml = availableSizes.map(size => `<option value="${escapeHtml(size)}">${escapeHtml(size)}</option>`).join('');
            sizeSelect.html(sizeHtml);
            const effectiveSize = getEffectiveModelSizeOption(profile, settings.studio_image_size, ratioForSize);
            sizeSelect.val(effectiveSize);
            if (settings.studio_image_size !== effectiveSize) {
                settings.studio_image_size = effectiveSize;
                saveSettingsDebounced();
            }
        }
    }

    // Show/hide negative prompt section
    const negSection = $('#nig_studio_negative_section');
    if (negSection.length) {
        negSection.toggle(!!profile.supportsNegativePrompt);
    }

    // Show/hide advanced settings section
    const advSection = $('#nig_studio_advanced_section');
    if (advSection.length) {
        advSection.toggle(!!profile.supportsAdvancedParams);
    }

    // Show/hide description prepend checkboxes for NAI models
    const isNai = getStudioEnhanceFormat() === 'nai';
    $('#nig_studio_include_descriptions_label').toggle(!isNai);
    $('#nig_studio_include_persona_label').toggle(!isNai);
    $('#nig_studio_nai_char_note').toggle(isNai);
}

export function updateModelInfo() {
    const model = getSettings().model;
    const infoEl = $('#nig_model_info');
    const isNovelAI = getSettings().provider === 'novelai';

    // Check cached models first for accurate capability info
    const modelData = findCachedModelById(model);
    const profile = getModelRuntimeProfile(modelData || model);

    if (isNovelAI) {
        infoEl.html('Reference images are not supported yet.<br><small>More than 28 steps costs Anlas</small>').css('color', '#f0ad4e');
    } else if (profile.supportsImageInput) {
        const extras = [];
        if (profile.catalog?.minReferences > 0) extras.push('needs at least one');
        if (Number.isFinite(profile.maxReferenceImages) && profile.maxReferenceImages > 0) {
            extras.push(`max ${profile.maxReferenceImages} references`);
        }
        if (getModelImageSizeOptions(profile).length > 0) {
            extras.push('supports model-specific size/resolution options');
        }
        const extraText = extras.length > 0 ? `<br><small>${extras.join(' • ')}</small>` : '';
        infoEl.html(`✅ This model supports reference images${extraText}`).css('color', '#5cb85c');
    } else {
        infoEl.html('⚠️ This model does NOT support reference images').css('color', '#f0ad4e');
    }

    updateGenerationControlOptions(model);
}

function updateModelDropdown(models) {
    const select = $('#nig_model');
    const currentValue = select.val();

    // Group models by whether they support image-to-image (reference images)
    const withImageInput = [];
    const withoutImageInput = [];

    for (const model of models) {
        const id = model.id || model.name || '';
        const name = model.name || id;

        // Get pricing - different providers have different formats
        let priceStr = '';
        let priceNum = Infinity; // For sorting

        // NanoGPT format: pricing.per_image with resolution-based pricing
        if (model.pricing?.per_image) {
            const prices = model.pricing.per_image;
            if (typeof prices === 'object') {
                const price = prices['1024x1024'] || prices['1024x768'] || Object.values(prices)[0];
                if (price) {
                    priceStr = `$${Number(price).toFixed(4)}`;
                    priceNum = Number(price);
                }
            } else if (typeof prices === 'number' || typeof prices === 'string') {
                const price = Number(prices);
                if (price > 0) {
                    priceStr = `$${price.toFixed(4)}`;
                    priceNum = price;
                }
            }
        }
        // Pollinations format: pricing.completionImageTokens (in pollen currency)
        else if (model.pricing?.completionImageTokens) {
            const price = Number(model.pricing.completionImageTokens);
            if (price > 0) {
                // Show as pollen cost - multiply by 1000 for readability
                priceStr = `${(price * 1000).toFixed(2)} pollen`;
                priceNum = price;
            }
        }
        // OpenRouter/OpenAI format: pricing.prompt and pricing.completion (per token as strings)
        else if (model.pricing) {
            const completionPrice = parseFloat(model.pricing.completion);
            if (!isNaN(completionPrice) && completionPrice > 0) {
                // Show per-1k tokens for comparison
                const estimatedPrice = completionPrice * 1000;
                priceStr = `$${estimatedPrice.toFixed(4)}/1k`;
                priceNum = estimatedPrice;
            }
        }

        // Add paid indicator for Pollinations paid models
        let displayName = name;
        if (model._isPaidModel) {
            displayName = `💎 ${name}`;  // Diamond for premium/paid models (Pollinations style)
        }
        if (priceStr) {
            displayName = `${displayName} (${priceStr})`;
        }

        // Check capabilities/heuristics for image input support
        const supportsImg2Img = supportsImageInput(model);

        const entry = { id, displayName, name, price: priceNum, isPaid: model._isPaidModel };

        if (supportsImg2Img) {
            withImageInput.push(entry);
        } else {
            withoutImageInput.push(entry);
        }
    }

    // Sort by price (cheapest first), then by name
    const sortByPrice = (a, b) => {
        if (a.price !== b.price) return a.price - b.price;
        return a.name.localeCompare(b.name);
    };

    // Static lists are already ordered newest first.
    if (!getActiveProvider().staticModels) {
        withImageInput.sort(sortByPrice);
        withoutImageInput.sort(sortByPrice);
    }

    select.empty();

    if (withImageInput.length > 0) {
        const group1 = $('<optgroup label="⭐ Supports Reference Images (by price)"></optgroup>');
        for (const m of withImageInput) {
            group1.append(`<option value="${escapeHtml(m.id)}">${escapeHtml(m.displayName)}</option>`);
        }
        select.append(group1);
    }

    if (withoutImageInput.length > 0) {
        const group2 = $('<optgroup label="📦 Text-to-Image Only (by price)"></optgroup>');
        for (const m of withoutImageInput) {
            group2.append(`<option value="${escapeHtml(m.id)}">${escapeHtml(m.displayName)}</option>`);
        }
        select.append(group2);
    }

    // Restore previous selection if still available, or use saved setting
    const savedModel = getSettings().model;
    if (savedModel && hasOption(select, savedModel)) {
        select.val(savedModel);
    } else if (currentValue && hasOption(select, currentValue)) {
        select.val(currentValue);
    } else if (select.find('option').length > 0) {
        // Select first available option and save it
        const firstVal = select.find('option').first().val();
        select.val(firstVal);
        getSettings().model = firstVal;
        saveSettingsDebounced();
    }

    updateStudioControlVisibility(select.val());
    updateModelInfo(); // Also updates the Generation tab's controls
}

export async function fetchModelsFromAPI(silent = false) {
    const settings = getSettings();
    const provider = getActiveProvider();

    if (provider.staticModels) {
        setCachedModels(provider.staticModels);
        if (!findCachedModelById(settings.model)) settings.model = provider.defaultModel;
        updateModelDropdown(provider.staticModels);
        if (!silent) toastr.success(`Loaded ${provider.staticModels.length} ${provider.name} models`, 'Pawtrait');
        return;
    }

    const url = provider.modelsUrl || settings.api_endpoint;
    if (!url) {
        if (!silent) toastr.info('Model listing not available for selected provider. Please set the model manually.', 'Pawtrait');
        return;
    }

    const icon = $('#nig_fetch_models_btn i').removeClass('fa-rotate').addClass('fa-spinner fa-spin');
    try {
        const list = await getModelList(url, { label: provider.name, apiKey: getCurrentApiKey() });
        const models = provider.parseModels ? provider.parseModels(list) : list;
        addRuntimeLog('info', 'Image models fetched', { provider: provider.id, count: models.length });

        if (models.length > 0) {
            setCachedModels(models);
            updateModelDropdown(models);
            if (!silent) toastr.success(`Found ${models.length} image models`, 'Pawtrait');
        } else if (!silent) {
            toastr.info('No image models found in API response.', 'Pawtrait');
        }
    } catch (error) {
        console.error(`[${extensionName}] Error fetching models:`, error);
        addRuntimeLog('error', 'Failed to fetch image models', { provider: provider.id, url, error });
        if (!silent) toastr.error(`Failed to fetch models: ${error.message}`, 'Pawtrait');
    } finally {
        icon.removeClass('fa-spinner fa-spin').addClass('fa-rotate');
    }
}
