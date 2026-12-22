import assert from 'node:assert/strict';
import test from 'node:test';
import './setup.mjs';

const { askTextModel, getTextModelProblem } = await import('../src/chat-request.js');
const { getSettings } = await import('../src/settings.js');

const request = { system: 'Be brief.', user: 'A cat', maxTokens: 500, temperature: 0.3 };
let sent;

function useHost({ profileId = '', reply = { content: ' done ' }, disabledExtensions = [], profiles = [{ id: 'p', name: 'Writer' }] } = {}) {
    Object.assign(getSettings(), {
        provider: 'openrouter', api_keys: { openrouter: 'key' }, summarizer_model: 'small-model', text_profile_id: profileId,
    });
    sent = [];
    globalThis.hostContext = {
        extensionSettings: { disabledExtensions, connectionManager: { profiles } },
        ConnectionManagerRequestService: {
            isProfileSupported: () => true,
            sendRequest: async (...args) => {
                sent.push(args);
                if (reply instanceof Error) throw reply;
                return reply;
            },
        },
    };
    globalThis.fetch = async (url, options) => {
        sent.push([url, JSON.parse(options.body)]);
        return Response.json({ choices: [{ message: { content: 'from provider' } }] });
    };
}

test('without a profile, text goes to the image provider as before', async () => {
    useHost();
    assert.equal(await askTextModel(request), 'from provider');
    const [url, body] = sent[0];
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.deepEqual(body, {
        model: 'small-model',
        messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'A cat' }],
        max_tokens: 500,
        temperature: 0.3,
    });
});

test('a profile needs no API key from the image provider', async () => {
    useHost({ profileId: 'p' });
    getSettings().api_keys = {};
    assert.equal(await askTextModel(request), 'done');
    assert.deepEqual([sent[0][0], sent[0][2]], ['p', 4096]);
});

test('a missing profile or a disabled Connection Profiles extension is reported, and nothing is sent', async () => {
    for (const options of [{ profiles: [] }, { disabledExtensions: ['connection-manager'] }]) {
        useHost({ profileId: 'p', ...options });
        assert.match(getTextModelProblem(), /not available/);
        await assert.rejects(askTextModel(request), /not available/);
        assert.deepEqual(sent, []);
    }
});

test('the reason for a failure is shown', async () => {
    useHost({ profileId: 'p', reply: new Error('API request failed', { cause: new Error('No credits left') }) });
    await assert.rejects(askTextModel(request), /Writer: No credits left/);
    useHost({ profileId: 'p', reply: { content: '' } });
    await assert.rejects(askTextModel(request), /empty answer/);
});
