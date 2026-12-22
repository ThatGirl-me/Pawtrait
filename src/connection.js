/** Provider, model and text AI in the Settings tab. */

import { saveSettings, saveSettingsDebounced } from './host.js';
import { getTextModelLabel } from './chat-request.js';
import { addRuntimeLog } from './logs.js';
import {
    fetchModelsFromAPI,
    updateGenerationControlOptions,
    updateModelInfo,
    updateStudioControlVisibility,
    updateStudioFormatBadge,
} from './models-ui.js';
import { setCachedModels } from './model-profile.js';
import { getActiveProvider } from './providers/index.js';
import { builtInPrompts, savePromptTemplate } from './prompts.js';
import { getCurrentApiKey, getSettings, setCurrentApiKey } from './settings.js';
import { fetchSummarizerModelsFromAPI, toggleSummarizerModelList, updateTextProfileDropdown } from './summarizer-models.js';

export function bindConnectionEvents() {
    // API Settings
    $('#nig_api_endpoint').on('input', function() {
        const endpoint = String($(this).val()).trim();
        getSettings().api_endpoint = endpoint;

        // Keep custom endpoint persisted when switching providers
        if (getSettings().provider === 'custom') {
            getSettings().custom_api_endpoint = endpoint;
        }

        saveSettingsDebounced();
    });

    $('#nig_api_key').on('input', function() {
        const key = String($(this).val()).trim();
        setCurrentApiKey(key);
        saveSettingsDebounced();
    });

    // Provider selection
    $('#nig_provider').on('change', async function() {
        const previousProvider = getSettings().provider;

        // Save custom endpoint before switching away from custom provider
        if (previousProvider === 'custom') {
            getSettings().custom_api_endpoint = getSettings().api_endpoint || '';
        }

        const v = $(this).val();
        getSettings().provider = v;
        addRuntimeLog('info', 'Provider changed', {
            previousProvider,
            provider: v,
        });

        // Show/hide endpoint URL field (only for custom)
        if (v === 'custom') {
            $('#nig_endpoint_field').show();
        } else {
            $('#nig_endpoint_field').hide();
        }
        $('#nig_novelai_key_hint').toggle(v === 'novelai');

        // Set the correct API endpoint for the selected provider
        getSettings().api_endpoint = v === 'custom'
            ? getSettings().custom_api_endpoint || ''
            : getActiveProvider().defaultApiEndpoint;

        // Keep endpoint field synchronized with active provider endpoint
        $('#nig_api_endpoint').val(getSettings().api_endpoint || '');

        // Update API key field to show the key for the new provider
        $('#nig_api_key').val(getCurrentApiKey());

        // Clear model dropdown and fetch models for new provider
        getSettings().model = '';
        setCachedModels([]); // Providers share model ids but not limits
        $('#nig_model').empty().append('<option value="">-- Click Fetch Models --</option>');
        updateGenerationControlOptions('');
        updateModelInfo();
        updateStudioFormatBadge();

        // Fetch models if API key exists or provider doesn't require one
        if (getCurrentApiKey() || getActiveProvider().listsModelsWithoutKey) {
            const silentFetch = !getCurrentApiKey();
            await fetchModelsFromAPI(silentFetch);
            await fetchSummarizerModelsFromAPI(true);
        }

        saveSettingsDebounced();
    });

    // Toggle API key visibility
    $('#nig_toggle_key').on('click', function() {
        const input = $('#nig_api_key');
        const icon = $(this).find('i');
        if (input.attr('type') === 'password') {
            input.attr('type', 'text');
            icon.removeClass('fa-eye').addClass('fa-eye-slash');
        } else {
            input.attr('type', 'password');
            icon.removeClass('fa-eye-slash').addClass('fa-eye');
        }
    });

    $('#nig_model').on('change', function() {
        const selectedModel = $(this).val();
        getSettings().model = selectedModel;
        addRuntimeLog('info', 'Generation model changed', {
            provider: getSettings().provider,
            model: selectedModel,
        });
        updateGenerationControlOptions(selectedModel);
        updateStudioControlVisibility(selectedModel);
        updateModelInfo();
        updateStudioFormatBadge();
        saveSettingsDebounced();
    });

    $('#nig_text_profile').on('change', function() {
        getSettings().text_profile_id = $(this).val();
        updateTextProfileDropdown();
        addRuntimeLog('info', 'Text AI changed', { model: getTextModelLabel() });
        saveSettingsDebounced();
    });

    $('#nig_summarizer_model').on('change', function() {
        getSettings().summarizer_model = $(this).val();
        addRuntimeLog('info', 'Summarizer model changed', {
            model: getSettings().summarizer_model,
        });
        saveSettingsDebounced();
    });

    $('#nig_auto_summarize').on('change', function() {
        getSettings().auto_summarize = $(this).prop('checked');
        addRuntimeLog('info', 'Auto-summarize toggled', {
            enabled: getSettings().auto_summarize,
        });
        saveSettingsDebounced();
    });

    $('#nig_summarizer_system_prompt_template').on('input', function() {
        savePromptTemplate('summarizer_system_prompt_template', $(this).val());
        saveSettingsDebounced();
    });

    // Persist long-form edits promptly when focus is lost.
    $('#nig_summarizer_system_prompt_template').on('change', function() {
        savePromptTemplate('summarizer_system_prompt_template', $(this).val());
        saveSettings();
    });

    $('#nig_reset_summarizer_system_prompt_template').on('click', function() {
        getSettings().summarizer_system_prompt_template = '';
        $('#nig_summarizer_system_prompt_template').val(builtInPrompts.summarizer_system_prompt_template);
        saveSettings();
        toastr.info('Summarizer prompt reset.', 'Pawtrait');
    });

    $('#nig_prompt_format').on('change', function() {
        getSettings().prompt_format = $(this).val();
        updateStudioFormatBadge();
        saveSettingsDebounced();
    });

    $('#nig_fetch_models_btn').on('click', () => fetchModelsFromAPI(false));
    $('#nig_fetch_summarizer_models_btn').on('click', function() { fetchSummarizerModelsFromAPI(false); });
    $('#nig_toggle_summarizer_models_btn').on('click', toggleSummarizerModelList);
}

export function bindConnectionTest() {
    $('#nig_test_connection_btn').on('click', async function() {
        const settings = getSettings();
        const statusEl = $('#nig_connection_status');
        const btn = $(this);

        if (!getCurrentApiKey()) {
            statusEl.removeClass('connected').addClass('error');
            statusEl.find('.nig_status_text').text('No API key');
            return;
        }

        btn.find('i').removeClass('fa-plug-circle-check').addClass('fa-spinner fa-spin');
        statusEl.removeClass('connected error');
        statusEl.find('.nig_status_text').text('Testing...');

        try {
            // Simple test - try provider-specific models endpoint or the configured API endpoint
            const testUrl = getActiveProvider().modelsTestUrl || settings.api_endpoint;

            if (!testUrl) {
                statusEl.addClass('error');
                statusEl.find('.nig_status_text').text('No test endpoint');
                toastr.error('No test endpoint available for selected provider.', 'Pawtrait');
                return;
            }

            const response = await fetch(testUrl, {
                method: 'GET',
                headers: { 'Authorization': `Bearer ${getCurrentApiKey()}` },
            });

            if (response.ok) {
                statusEl.addClass('connected');
                statusEl.find('.nig_status_text').text('Connected');
                toastr.success('Connection successful!', 'Pawtrait');
            } else {
                throw new Error(`HTTP ${response.status}`);
            }
        } catch (error) {
            statusEl.addClass('error');
            statusEl.find('.nig_status_text').text('Connection failed');
            toastr.error(`Connection failed: ${error.message}`, 'Pawtrait');
        } finally {
            btn.find('i').removeClass('fa-spinner fa-spin').addClass('fa-plug-circle-check');
        }
    });
}
