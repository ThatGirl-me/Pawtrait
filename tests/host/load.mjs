/**
 * Runs Pawtrait inside a real SillyTavern or SillyBunny server and a real browser.
 *
 *   HOST_DIR=../SillyBunny node --test tests/host/load.mjs
 *
 * HOST_DIR is a checkout with its packages installed. The server uses a new, temporary data folder, so the checkout's
 * own chats and settings are not touched. Image providers are stand-ins, so no key is needed and nothing is billed.
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test, { after, afterEach, before } from 'node:test';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');

const EXTENSION_DIR = fileURLToPath(new URL('../../', import.meta.url));
const HOST_DIR = path.resolve(process.env.HOST_DIR || '.');
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pawtrait-'));
const USER_DIR = path.join(DATA_DIR, 'default-user');
const SETTINGS_FILE = path.join(USER_DIR, 'settings.json');
const GALLERY_DIR = path.join(USER_DIR, 'user/images/pawtrait-gallery');
const SCREENSHOT_DIR = path.join(EXTENSION_DIR, 'test-screenshots');

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const modalities = { input_modalities: ['text', 'image'], output_modalities: ['image'] };
const PROVIDERS = {
    'nano-gpt': {
        host: 'nano-gpt.com',
        model: 'paint',
        list: { data: [{ id: 'paint', architecture: modalities, capabilities: { image_to_image: true }, supported_parameters: { resolutions: ['1024x1024'] } }] },
        reply: { data: [{ b64_json: PNG }] },
    },
    openrouter: {
        host: 'openrouter.ai',
        model: 'google/gemini-image',
        list: { data: [{ id: 'google/gemini-image', architecture: modalities, supported_parameters: { aspect_ratio: { type: 'enum', values: ['1:1'] } } }] },
        reply: { data: [{ b64_json: PNG }] },
    },
    linkapi: {
        host: 'api.linkapi.ai',
        model: 'gemini-3-pro-image',
        list: { data: [{ id: 'gemini-3-pro-image' }] },
        reply: { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG } }] } }] },
    },
    novelai: { host: 'image.novelai.net', reply: { images: [{ image: PNG, index: 0, seed: 1 }] }, list: { data: [] } },
    pollinations: {
        host: 'gen.pollinations.ai',
        model: 'flux',
        list: [{ name: 'flux', output_modalities: ['image'], input_modalities: ['text'] }],
    },
    custom: {
        host: 'my-gateway.example',
        model: 'local-model',
        list: { data: [{ id: 'local-model' }] },
        reply: { data: [{ b64_json: PNG }] },
    },
};

const problems = [];
const hostErrors = [];
let server, serverLog = '', browser, page, baseUrl, imageRequests = [];

const readSettings = () => JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')).extension_settings.pawtrait;

async function until(check, what, timeout = 20000) {
    for (const end = Date.now() + timeout; Date.now() < end;) {
        try {
            const value = await check();
            if (value) return value;
        } catch {
            // Not there yet.
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(`Timed out waiting for ${what}`);
}

function getFreePort() {
    return new Promise(resolve => {
        const probe = net.createServer().listen(0, '127.0.0.1', () => {
            const { port } = probe.address();
            probe.close(() => resolve(port));
        });
    });
}

async function startServer() {
    const installed = path.join(USER_DIR, 'extensions/Pawtrait');
    fs.mkdirSync(installed, { recursive: true });
    for (const name of ['index.js', 'manifest.json', 'settings.html', 'style.css', 'fonts', 'src']) {
        fs.cpSync(path.join(EXTENSION_DIR, name), path.join(installed, name), { recursive: true });
    }

    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, [
        '--no-warnings', 'server.js', '--port', port, '--dataRoot', DATA_DIR, '--browserLaunchEnabled', 'false',
        // The harder case: the app only knows the names of characters until they are opened.
    ], { cwd: HOST_DIR, env: { ...process.env, SILLYTAVERN_PERFORMANCE_LAZYLOADCHARACTERS: 'true' } });
    for (const stream of [server.stdout, server.stderr]) stream.on('data', data => { serverLog += data; });
    server.on('exit', code => { serverLog += `\nServer stopped with code ${code}`; });
    await until(async () => {
        if (server.exitCode !== null) return true;
        return (await fetch(baseUrl)).ok;
    }, 'the server to start', 90000);
    assert.equal(server.exitCode, null, 'The server stopped while starting');

    // Skip the welcome dialog, which blocks saving, and add a gallery saved by a version before 1.7.0.
    const settings = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    settings.firstRun = false;
    settings.extension_settings = {
        ...settings.extension_settings,
        pawtrait: { gallery: [{ imageData: PNG, prompt: 'old image', timestamp: 1, messageId: null, source: 'message' }] },
    };
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings));
}

/** A chat service for connection profiles. The host's server calls it, so it needs a real address. */
const chatRequests = [];
const chatService = http.createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    if (body) chatRequests.push(JSON.parse(body));
    const isBroken = body.includes('broken-model');
    response.writeHead(isBroken ? 400 : 200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(isBroken
        ? { error: { message: 'This model is retired' } }
        : { choices: [{ message: { role: 'assistant', content: 'a cat, painted by the profile' } }] }));
});

/** Answers for the image providers. Everything else outside this computer is blocked. */
let lastImageRequest = '';

async function answerExternalRequest(route) {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === baseUrl || !url.protocol.startsWith('http')) return route.continue();

    const provider = Object.values(PROVIDERS).find(({ host }) => host === url.hostname);
    if (!provider) return url.hostname.endsWith('novelai.net') ? route.fulfill({ json: { data: [] } }) : route.abort();

    const isPollinationsImage = url.pathname.startsWith('/image/') && url.pathname !== '/image/models';
    if (request.method() !== 'POST' && !isPollinationsImage) return route.fulfill({ json: provider.list });

    imageRequests.push(url.hostname);
    lastImageRequest = request.postData() || '';
    return isPollinationsImage
        ? route.fulfill({ contentType: 'image/png', body: Buffer.from(PNG, 'base64') })
        : route.fulfill({ json: provider.reply });
}

async function openPage(viewport) {
    await page?.context().close();
    const context = await browser.newContext({ viewport });
    context.setDefaultTimeout(15000);
    page = await context.newPage();
    page.on('pageerror', error => {
        (/pawtrait/i.test(`${error.message}${error.stack}`) ? problems : hostErrors).push(error.message);
    });
    page.on('console', message => {
        if (message.type() === 'error') hostErrors.push(message.text().slice(0, 300));
    });
    page.on('response', response => {
        if (/\/Pawtrait\//.test(response.url()) && !response.ok() && response.status() !== 304) {
            problems.push(`${response.status()} ${response.url()}`);
        }
    });
    await page.route('**/*', answerExternalRequest);
    await page.goto(baseUrl);
    await page.waitForSelector('.nig_tab', { state: 'attached', timeout: 45000 });
    await page.waitForFunction(() => window.SillyTavern
        && 'pawstudio' in window.SillyTavern.getContext().SlashCommandParser.commands);

    // Listening for APP_READY would miss it while it is being delivered, so read the host's record of past events.
    await page.waitForFunction(() => {
        const { eventSource, eventTypes } = window.SillyTavern.getContext();
        return eventSource.autoFireLastArgs.has(eventTypes.APP_READY);
    });
    // The host draws its welcome page a little later, which would wipe messages added by a test.
    await page.evaluate(async () => {
        const count = () => document.querySelectorAll('#chat > *, #chat .mes').length;
        for (let quiet = 0, last = -1; quiet < 10; quiet++) {
            await new Promise(resolve => setTimeout(resolve, 100));
            if (count() !== last) quiet = 0;
            last = count();
        }
    });
}

async function shutDown() {
    chatService.close();
    await browser?.close();
    if (server && server.exitCode === null) {
        const stopped = new Promise(resolve => server.once('exit', resolve));
        server.kill();
        await stopped;
    }
    fs.rmSync(DATA_DIR, { recursive: true, force: true, maxRetries: 3 });
}

// Do not leave a server behind when the run is cancelled.
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => shutDown().finally(() => process.exit(1)));

before(async () => {
    try {
        await startServer();
        browser = await chromium.launch();
        await openPage({ width: 1280, height: 850 });
    } catch (error) {
        console.error([...problems, ...hostErrors].join('\n'), serverLog.slice(-3000));
        await shutDown();
        throw error;
    }
});

afterEach(async (t) => {
    if (t.passed) return;
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const name = t.name.replace(/[^a-z0-9]+/gi, '-');
    await page?.screenshot({ path: path.join(SCREENSHOT_DIR, `${path.basename(HOST_DIR)}-${name}.png`) }).catch(() => {});
});

after(async () => {
    if (hostErrors.length > 0) console.log(`Errors not from Pawtrait:\n${[...new Set(hostErrors)].join('\n')}`);
    await shutDown();
});

test('the panel opens and every tab shows its content', async () => {
    const tabs = await page.$$eval('.nig_tab', elements => elements.map(element => element.dataset.tab));
    assert.deepEqual(tabs, ['create', 'characters', 'gallery', 'settings']);
    for (const tab of tabs) {
        await page.dispatchEvent(`.nig_tab[data-tab="${tab}"]`, 'click');
        const active = await page.$$eval('.nig_tab_content.active', elements => elements.map(element => element.dataset.tab));
        assert.deepEqual(active, [tab]);
    }
});

test('a gallery from an older version moves into files', async () => {
    const [item] = await until(() => readSettings().gallery[0].url && readSettings().gallery, 'the gallery to be saved');
    assert.equal(item.prompt, 'old image');
    assert.equal(item.imageData, undefined);
    const file = fs.readFileSync(path.join(GALLERY_DIR, path.basename(item.url)));
    assert.equal(file.toString('base64'), PNG);
});

test('Studio makes an image with every provider', async (t) => {
    for (const [id, { host, model }] of Object.entries(PROVIDERS)) {
        await t.test(id, async () => {
            await page.evaluate(({ id, host }) => {
                window.SillyTavern.getContext().extensionSettings.pawtrait.custom_api_endpoint = `https://${host}/v1/images`;
                $('#nig_provider').val(id).trigger('change');
                $('#nig_api_key').val('test-key').trigger('input');
                $('#nig_fetch_models_btn').trigger('click');
            }, { id, host });
            const chosen = await until(() => page.evaluate(() => $('#nig_model').val()), 'the model list');
            if (model) assert.equal(chosen, model);

            imageRequests = [];
            await page.evaluate(() => {
                $('#nig_studio_output_image').attr('src', '');
                $('#nig_studio_prompt').val('a cat').trigger('input');
                $('#nig_studio_generate_btn').trigger('click');
            });
            await until(() => page.evaluate(() => $('#nig_studio_output_image').attr('src')?.startsWith('data:image/png')), 'the image');
            assert.deepEqual(imageRequests, [host]);
        });
    }
});

test('Enhance uses a connection profile', async () => {
    await new Promise(resolve => chatService.listen(0, '127.0.0.1', resolve));
    const enhance = (id) => page.evaluate(async (id) => {
        $('#nig_text_profile').val(id).trigger('change');
        $('#nig_studio_prompt').val('a cat').trigger('input');
        $('#toast-container').empty();
        $('#nig_studio_enhance_btn').trigger('click');
        while ($('#nig_studio_enhance_btn').hasClass('nig_btn_disabled')) await new Promise(resolve => setTimeout(resolve, 50));
        return { prompt: $('#nig_studio_prompt').val(), toast: $('#toast-container').text() };
    }, id);

    const options = await page.evaluate(async (url) => {
        const { extensionSettings, eventSource, eventTypes } = window.SillyTavern.getContext();
        const profile = { mode: 'cc', api: 'custom', 'api-url': url };
        extensionSettings.connectionManager.profiles.push(
            { ...profile, id: 'good', name: 'Writer', model: 'writer-model' },
            { ...profile, id: 'broken', name: 'Old one', model: 'broken-model' },
            { ...profile, id: 'unknown', name: 'Unknown', api: 'no-such-api' },
        );
        await eventSource.emit(eventTypes.CONNECTION_PROFILE_CREATED, extensionSettings.connectionManager.profiles[0]);
        await new Promise(resolve => setTimeout(resolve, 50));
        return $('#nig_text_profile option').get().map(option => option.value);
    }, `http://127.0.0.1:${chatService.address().port}/v1`);
    assert.deepEqual(options, ['', 'good', 'broken']);

    assert.equal((await enhance('good')).prompt, 'a cat, painted by the profile');
    assert.equal(chatRequests.at(-1).model, 'writer-model');
    assert.deepEqual(chatRequests.at(-1).messages.map(message => message.role), ['system', 'user']);

    const failed = await enhance('broken');
    assert.equal(failed.prompt, 'a cat');
    assert.match(failed.toast, /Profile: Old one: .*\S/);
    console.log(`Error shown for a failing profile: ${failed.toast}`);

    // A deleted profile stops with a message. It must not quietly use another service.
    const count = chatRequests.length;
    await page.evaluate(async () => {
        const { extensionSettings, eventSource, eventTypes } = window.SillyTavern.getContext();
        const [profile] = extensionSettings.connectionManager.profiles.splice(1, 1);
        await eventSource.emit(eventTypes.CONNECTION_PROFILE_DELETED, profile);
    });
    assert.match((await enhance('broken')).toast, /not available/);
    assert.equal(chatRequests.length, count);

    await page.evaluate(() => $('#nig_text_profile').val('good').trigger('change'));
});

test('descriptions follow the request, and are not repeated after Enhance', async () => {
    const paint = async (prompt) => {
        lastImageRequest = '';
        await page.evaluate(prompt => {
            if (prompt) $('#nig_studio_prompt').val(prompt).trigger('input');
            $('#nig_studio_generate_btn').trigger('click');
        }, prompt);
        await until(() => lastImageRequest, 'the image request');
        await page.waitForFunction(() => !$('#nig_studio_generate_btn').hasClass('nig_btn_disabled'));
        return lastImageRequest;
    };
    await page.evaluate(() => {
        const settings = window.SillyTavern.getContext().extensionSettings.pawtrait;
        settings.studio_selected_characters = ['Longcat'];
        settings.char_descriptions.Longcat = `{{char}} is a very long cat. ${'It has soft white fur. '.repeat(300)}`;
        $('#nig_text_profile').val('good').trigger('change');
    });

    const plain = await paint('a red bicycle');
    assert.ok(plain.indexOf('a red bicycle') < plain.indexOf('Longcat is a very long cat.'), plain.slice(0, 300));
    assert.ok(plain.length < 4000, `The request has ${plain.length} characters`);

    await page.evaluate(async () => {
        $('#nig_studio_enhance_btn').trigger('click');
        while ($('#nig_studio_enhance_btn').hasClass('nig_btn_disabled')) await new Promise(resolve => setTimeout(resolve, 50));
    });
    assert.match(JSON.stringify(chatRequests.at(-1).messages), /Longcat is a very long cat/);
    const enhanced = await paint();
    assert.match(enhanced, /painted by the profile/);
    assert.doesNotMatch(enhanced, /very long cat/);
    await page.evaluate(() => { window.SillyTavern.getContext().extensionSettings.pawtrait.studio_selected_characters = []; });
});

test('the text model gets whole character descriptions', async () => {
    const card = `Miso is an innkeeper. ${'She has soft ginger fur. '.repeat(360)}Her tail ends in white.`;
    const isShallow = await page.evaluate(async (description) => {
        const context = window.SillyTavern.getContext();
        for (const name of ['Miso', 'Taro']) {
            const response = await fetch('/api/characters/create', {
                method: 'POST',
                headers: context.getRequestHeaders(),
                body: JSON.stringify({ ch_name: name, description: description.replace('Miso', name), first_mes: 'Hello' }),
            });
            if (!response.ok) throw new Error(`Creating ${name} failed: ${await response.text()}`);
        }
        await context.getCharacters();
        const find = name => window.SillyTavern.getContext().characters.find(character => character.name === name);
        return ['Miso', 'Taro'].map(name => find(name).shallow && !find(name).description);
    }, card);
    assert.deepEqual(isShallow, [true, true], 'The app should only know the names yet');
    const lastSystemMessage = () => chatRequests.at(-1).messages[0].content;
    const taro = card.replace('Miso', 'Taro');

    // Enhance, with a copy of the card that an older version saved cut short.
    await page.evaluate(async (cut) => {
        const settings = window.SillyTavern.getContext().extensionSettings.pawtrait;
        settings.char_descriptions.Miso = cut;
        settings.studio_selected_characters = ['Miso'];
        $('#nig_studio_prompt').val('Miso waves').trigger('input');
        $('#nig_studio_enhance_btn').trigger('click');
        while ($('#nig_studio_enhance_btn').hasClass('nig_btn_disabled')) await new Promise(resolve => setTimeout(resolve, 50));
        delete settings.char_descriptions.Miso;
        settings.studio_selected_characters = [];
    }, card.slice(0, 1000).trim());
    assert.ok(lastSystemMessage().includes(card), 'Enhance');

    // Summarize in a group chat, where the app names no current character. Taro speaks, and Miso is an extra face.
    await page.evaluate(async () => {
        const context = window.SillyTavern.getContext();
        context.extensionSettings.pawtrait.active_characters = ['Miso'];
        const members = ['Miso', 'Taro'].map(name => context.characters.find(character => character.name === name).avatar);
        const response = await fetch('/api/groups/create', {
            method: 'POST',
            headers: context.getRequestHeaders(),
            body: JSON.stringify({ name: 'Inn', members, chat_id: 'inn', chats: ['inn'] }),
        });
        const { id } = await response.json();
        await context.getCharacters();
        await (await import('/scripts/group-chats.js')).openGroupById(id);
    });
    await page.waitForFunction(() => window.SillyTavern.getContext().groupId);
    await page.waitForFunction(() => window.SillyTavern.getContext().chat.length >= 1);
    await page.evaluate(async () => {
        const context = window.SillyTavern.getContext();
        context.chat.push({ name: 'Taro', is_user: false, mes: 'Taro pours tea.', send_date: 1, extra: {} });
        context.addOneMessage(context.chat.at(-1));
        await context.eventSource.emit(context.eventTypes.CHARACTER_MESSAGE_RENDERED, context.chat.length - 1);
    });
    await page.locator('.mes').last().locator('.nig_message_edit').dispatchEvent('click');
    await page.locator('.nig_edit_overlay').waitFor();
    const count = chatRequests.length;
    await page.evaluate(() => {
        $('.nig_include_active_char[data-char-name="Miso"]').prop('checked', true);
        $('#nig_summarize_btn').trigger('click');
    });
    await until(() => chatRequests.length > count, 'the Summarize request');
    assert.ok(lastSystemMessage().includes(`[must appear] Miso: ${card}`), 'Summarize, extra face');
    assert.ok(lastSystemMessage().includes(`Taro: ${taro}`), 'Summarize, speaker in a group');
    await page.evaluate(() => {
        $('.nig_edit_cancel').trigger('click');
        window.SillyTavern.getContext().extensionSettings.pawtrait.active_characters = [];
    });
});

test('settings are saved', async () => {
    await until(() => {
        const { provider, model, api_keys: keys, text_profile_id: profile } = readSettings();
        return profile === 'good' && provider === 'custom' && model === 'local-model' && keys.custom === 'test-key';
    }, 'the settings file');
});

/** Shows Pawtrait's own error message in the test report instead of only "timed out". */
async function assertNoErrorPopup() {
    const errors = await page.$$eval('.nig_error_body', elements => elements.map(element => element.textContent.trim()));
    assert.deepEqual(errors, []);
}

for (const [name, viewport] of [['desktop', { width: 1280, height: 850 }], ['phone', { width: 390, height: 844 }]]) {
    test(`the 🐾 button adds an image to a message (${name})`, async () => {
        await openPage(viewport);
        await page.evaluate(() => {
            const context = window.SillyTavern.getContext();
            context.chat.push({ name: 'Bot', is_user: false, mes: 'She waves from the garden.', send_date: 1, extra: {} });
            context.addOneMessage(context.chat.at(-1));
            return context.eventSource.emit(context.eventTypes.CHARACTER_MESSAGE_RENDERED, context.chat.length - 1);
        });
        const button = page.locator('.mes').last().locator('.nig_message_edit');
        await button.waitFor({ state: 'attached' });
        await button.dispatchEvent('click');

        // Playwright can click things a person cannot reach, so check that the button is on screen and not covered.
        const generate = page.locator('.nig_edit_generate');
        await generate.waitFor();
        const isReachable = () => generate.evaluate(element => {
            const { left, top, width, height } = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
        });
        await until(isReachable, 'the Generate button to be on screen and uncovered', 5000);
        await generate.click();
        await page.locator('.nig_edit_overlay, .nig_error_body').first().waitFor({ state: 'detached' }).catch(() => {});
        await assertNoErrorPopup();
        assert.equal(await page.locator('.nig_edit_overlay').count(), 0, 'The popup is still open');
        const url = await page.evaluate(() => window.SillyTavern.getContext().chat.at(-1).extra.media[0].url);
        assert.ok(fs.existsSync(path.join(USER_DIR, decodeURIComponent(url))), `No file for ${url}`);
        await until(() => page.locator('.mes').last().locator('img[src*="nig_"]').count(), 'the image in the message');

        // SillyBunny shows a conflict dialog when a save from a closed page arrives after the next page has loaded.
        const newest = await page.evaluate(() => window.SillyTavern.getContext().extensionSettings.pawtrait.gallery[0].timestamp);
        await until(() => readSettings().gallery[0].timestamp === newest, 'the gallery to be saved');
    });
}

test('the large window works with real clicks, and closes', async () => {
    await openPage({ width: 1440, height: 900 });
    await page.dispatchEvent('#nig_menu_item', 'click');
    const isWide = await page.evaluate(() => (
        document.querySelector('#nig_studio_prompt').getBoundingClientRect().left
        > document.querySelector('#nig_studio_canvas').getBoundingClientRect().right
    ));
    assert.ok(isWide, 'The picture and the controls are not side by side');

    const getStudio = () => page.evaluate(() => {
        const { studio_selected_characters: people, studio_aspect_ratio: ratio, studio_selected_persona: persona } = window.SillyTavern.getContext().extensionSettings.pawtrait;
        return { people, ratio, persona };
    });

    // Faces: add someone, switch them off and on again.
    await page.click('.nig_face_add');
    const name = await page.locator('#nig_studio_char_select option').nth(1).getAttribute('value');
    await page.selectOption('#nig_studio_char_select', name);
    const face = page.locator(`#nig_studio_cast .nig_face[data-name="${name}"]`);
    assert.deepEqual((await getStudio()).people, [name]);
    await face.click();
    assert.deepEqual((await getStudio()).people, []);
    assert.equal(await face.getAttribute('aria-pressed'), 'false');
    await face.click();
    assert.deepEqual((await getStudio()).people, [name]);
    assert.ok(await face.locator('img').evaluate(image => image.decode().then(() => true)), 'The face has no picture');

    // Shapes
    for (const shape of ['Wide', 'Tall', 'Square']) {
        const button = page.locator('#nig_studio_shapes .nig_shape', { hasText: shape });
        await button.click();
        assert.equal(await button.getAttribute('aria-pressed'), 'true');
        assert.equal((await getStudio()).ratio, await button.getAttribute('data-ratio'));
    }

    // Colors
    await page.click('.nig_tab[data-tab="settings"]');
    const look = page.locator('#nig_look');
    if (!await look.isVisible()) await page.locator('details', { has: look }).locator('summary').click();
    const getPaper = () => page.evaluate(() => getComputedStyle(document.querySelector('#nig_panel')).backgroundColor);
    await look.selectOption('day');
    const day = await getPaper();
    await look.selectOption('night');
    assert.notEqual(await getPaper(), day);
    await look.selectOption('auto');

    // A gallery picture opens above the window, and gives its prompt back.
    await page.click('.nig_tab[data-tab="gallery"]');
    const reuse = async index => {
        await page.click('.nig_tab[data-tab="gallery"]');
        await page.locator('.nig_gallery_view').nth(index).click();
        await page.click('.nig_popup_reuse');
        return page.inputValue('#nig_studio_prompt');
    };
    // The newest picture comes from a message. Create adds the style again by itself.
    assert.equal(await reuse(0), 'She waves from the garden.');

    const prompt = `${'A cat on a windowsill, looking at the rain. '.repeat(40)}The end.`;
    await page.fill('#nig_studio_prompt', prompt);
    await page.click('#nig_studio_generate_btn');
    await page.waitForFunction(text => window.SillyTavern.getContext().extensionSettings.pawtrait.gallery[0].prompt === text, prompt);
    await page.waitForFunction(() => !$('#nig_studio_generate_btn').hasClass('nig_btn_disabled'));
    await page.fill('#nig_studio_prompt', '');
    assert.equal(await reuse(0), prompt);
    assert.ok(await page.locator('#nig_studio_generate_btn').isVisible());

    // Escape closes the picture first, then the window. The panel goes back with its text.
    await page.click('#nig_studio_canvas');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.nig_popup_overlay').count(), 0);
    assert.equal(await page.locator('.nig_window').count(), 1);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.nig_window').count(), 0);
    assert.equal(await page.locator('#nig_panel_home #nig_studio_prompt').inputValue(), prompt);
});

test('slash commands return an image', async () => {
    for (const command of ['pawtrait', 'pawstudio']) {
        const result = await page.evaluate(name => (
            window.SillyTavern.getContext().SlashCommandParser.commands[name].callback({}, 'a dog')
        ), command);
        await assertNoErrorPopup();
        assert.match(result, /^data:image\/png/);
        const saved = await page.evaluate(() => window.SillyTavern.getContext().extensionSettings.pawtrait.gallery[0].prompt);
        assert.match(saved, command === 'pawtrait' ? /^Detailed illustration\.[\s\S]*a dog$/ : /^a dog$/);
    }
});

test('settings and gallery survive a reload', async () => {
    await until(() => readSettings().gallery[0].prompt === 'a dog', 'the newest image to be saved');
    const { provider, model, gallery } = readSettings();
    await openPage({ width: 1280, height: 850 });
    const loaded = await until(() => page.evaluate(() => (
        $('#nig_model').val() && {
            provider: $('#nig_provider').val(),
            model: $('#nig_model').val(),
            images: $('#nig_gallery_container img').get().map(image => image.getAttribute('src')),
        }
    )), 'the settings panel to fill');
    assert.deepEqual(loaded, { provider, model, images: gallery.map(item => item.url) });
});

test('Pawtrait caused no errors and all its files loaded', () => {
    assert.deepEqual(problems, []);
});
