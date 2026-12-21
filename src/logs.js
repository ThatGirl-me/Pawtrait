/** The Logs tab. */

import { saveSettingsDebounced } from './host.js';
import { getSettings } from './settings.js';
import { escapeHtml } from './util.js';

const MAX_RUNTIME_LOG_ENTRIES = 300;
const MAX_LOG_STRING_LENGTH = 12000;
const LOG_LEVELS = new Set(['debug', 'info', 'warn', 'error']);
let runtimeLogs = [];
let runtimeLogSequence = 0;
let runtimeLogRenderScheduled = false;
const runtimeExpandedLogIds = new Set();

function summarizeDataUrl(value) {
    const text = String(value || '').trim();
    const match = text.match(/^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/i);
    if (!match) return sanitizeLogString(text);

    const mimeType = match[1] || 'application/octet-stream';
    const payloadLength = (match[2] || '').length;
    return `data:${mimeType};base64,[${payloadLength} chars]`;
}

function sanitizeLogString(value) {
    let text = String(value ?? '');
    if (!text) return text;

    // Redact common auth/key patterns.
    text = text.replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/ig, 'Bearer [REDACTED]');
    text = text.replace(/\b(sk-or-v1-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{12,}|sk_[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{12,})\b/g, '[REDACTED_KEY]');
    text = text.replace(/([?&](?:api[_-]?key|token|key)=)([^&]+)/ig, '$1[REDACTED]');
    text = text.replace(/data:image\/[^;,]+(?:;[^,]*)?;base64,[A-Za-z0-9+/=\s]+/ig, match => summarizeDataUrl(match));

    if (text.length > MAX_LOG_STRING_LENGTH) {
        const overBy = text.length - MAX_LOG_STRING_LENGTH;
        text = `${text.substring(0, MAX_LOG_STRING_LENGTH)}\n...[truncated ${overBy} chars]`;
    }

    return text;
}

function sanitizeLogValue(value, depth = 0, seen = new WeakSet()) {
    if (depth > 6) return '[MaxDepth]';
    if (value == null) return value;
    if (value instanceof Error) {
        return {
            name: value.name,
            message: sanitizeLogString(value.message || ''),
            stack: sanitizeLogString(value.stack || ''),
        };
    }

    const valueType = typeof value;
    if (valueType === 'string') return sanitizeLogString(value);
    if (valueType === 'number' || valueType === 'boolean') return value;
    if (valueType === 'function') return `[Function ${value.name || 'anonymous'}]`;
    if (valueType !== 'object') return sanitizeLogString(value);

    if (seen.has(value)) return '[Circular]';
    seen.add(value);

    if (Array.isArray(value)) {
        const maxItems = 40;
        const out = value.slice(0, maxItems).map(item => sanitizeLogValue(item, depth + 1, seen));
        if (value.length > maxItems) {
            out.push(`...[+${value.length - maxItems} more items]`);
        }
        return out;
    }

    const out = {};
    const keys = Object.keys(value);
    const maxKeys = 80;
    for (const key of keys.slice(0, maxKeys)) {
        const lowerKey = key.toLowerCase();
        const current = value[key];

        if (/(authorization|api[_-]?key|token|secret|password)/.test(lowerKey)) {
            out[key] = '[REDACTED]';
            continue;
        }

        if (/(imagedataurl|imagedataurls|inline.?data|image.?data|b64|base64)/.test(lowerKey)) {
            if (typeof current === 'string') {
                out[key] = summarizeDataUrl(current);
            } else if (Array.isArray(current)) {
                out[key] = current.map(item => typeof item === 'string' ? summarizeDataUrl(item) : sanitizeLogValue(item, depth + 1, seen));
            } else {
                out[key] = sanitizeLogValue(current, depth + 1, seen);
            }
            continue;
        }

        out[key] = sanitizeLogValue(current, depth + 1, seen);
    }

    if (keys.length > maxKeys) {
        out.__truncated__ = `+${keys.length - maxKeys} more keys`;
    }

    return out;
}

export function addRuntimeLog(level, event, details = null) {
    const normalizedLevel = LOG_LEVELS.has(String(level || '').toLowerCase())
        ? String(level).toLowerCase()
        : 'info';

    const entry = {
        id: ++runtimeLogSequence,
        timestamp: new Date().toISOString(),
        level: normalizedLevel,
        event: String(event || 'Event'),
        details: sanitizeLogValue(details),
    };

    runtimeLogs.push(entry);
    if (runtimeLogs.length > MAX_RUNTIME_LOG_ENTRIES) {
        runtimeLogs.shift();
    }

    scheduleRuntimeLogRender();
    return entry;
}

function formatRuntimeLogDetails(details) {
    if (details == null) return '';
    if (typeof details === 'string') return details;
    try {
        return JSON.stringify(details, null, 2);
    } catch {
        return String(details);
    }
}

export function renderRuntimeLogs(options = {}) {
    const list = $('#nig_logs_list');
    const empty = $('#nig_logs_empty');
    if (!list.length || !empty.length) return;

    const levelFilter = String($('#nig_log_level_filter').val() || 'all').toLowerCase();
    const logs = levelFilter === 'all'
        ? runtimeLogs
        : runtimeLogs.filter(entry => entry.level === levelFilter);

    if (logs.length === 0) {
        list.hide().empty();
        empty.show();
        return;
    }

    // Drop expand state for logs that are no longer in memory.
    const existingIds = new Set(runtimeLogs.map(entry => entry.id));
    for (const id of [...runtimeExpandedLogIds]) {
        if (!existingIds.has(id)) runtimeExpandedLogIds.delete(id);
    }

    const html = logs.map(entry => {
        const detailsText = formatRuntimeLogDetails(entry.details);
        const hasDetails = String(detailsText || '').trim().length > 0;
        const isExpanded = hasDetails && runtimeExpandedLogIds.has(entry.id);
        const detailsBlock = hasDetails && isExpanded
            ? `<pre class="nig_log_details">${escapeHtml(detailsText)}</pre>`
            : '';
        const toggleLabel = isExpanded ? 'Collapse' : 'Expand';
        const toggleButton = hasDetails
            ? `<button type="button" class="nig_log_toggle" data-log-id="${entry.id}">${toggleLabel}</button>`
            : '';

        return `
            <div class="nig_log_item">
                <div class="nig_log_head">
                    <span class="nig_log_time">${escapeHtml(entry.timestamp)}</span>
                    <span class="nig_log_level ${escapeHtml(entry.level)}">${escapeHtml(entry.level)}</span>
                    <span class="nig_log_event">${escapeHtml(entry.event)}</span>
                    ${toggleButton}
                </div>
                ${detailsBlock}
            </div>
        `;
    }).join('');

    list.html(html).show();
    empty.hide();

    const shouldAutoScroll = options?.suppressAutoscroll
        ? false
        : $('#nig_log_autoscroll').is(':checked');
    if (shouldAutoScroll) {
        list.scrollTop(list[0].scrollHeight);
    }
}

export function scheduleRuntimeLogRender() {
    if (runtimeLogRenderScheduled) return;
    runtimeLogRenderScheduled = true;
    setTimeout(() => {
        runtimeLogRenderScheduled = false;
        renderRuntimeLogs();
    }, 0);
}

function clearRuntimeLogs() {
    runtimeLogs = [];
    runtimeExpandedLogIds.clear();
    scheduleRuntimeLogRender();
}

function getRuntimeLogsText() {
    return runtimeLogs.map(entry => {
        const detailsText = formatRuntimeLogDetails(entry.details);
        return `[${entry.timestamp}] [${entry.level.toUpperCase()}] ${entry.event}${detailsText ? `\n${detailsText}` : ''}`;
    }).join('\n\n');
}

async function copyRuntimeLogsToClipboard() {
    const text = getRuntimeLogsText();
    if (!text.trim()) throw new Error('No logs to copy');

    if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
    }

    const textarea = $('<textarea>')
        .val(text)
        .css({ position: 'fixed', left: '-9999px', top: '-9999px' })
        .appendTo('body');
    textarea[0].focus();
    textarea[0].select();
    const copied = document.execCommand('copy');
    textarea.remove();

    if (!copied) throw new Error('Clipboard copy failed');
}

export function bindLogEvents() {
    $('#nig_log_level_filter').on('change', function() {
        renderRuntimeLogs({ suppressAutoscroll: true });
    });

    $('#nig_logs_list').on('wheel', function(e) {
        const evt = e.originalEvent;
        if (!evt) return;

        const deltaY = Number(evt.deltaY) || 0;
        if (deltaY === 0) return;

        const el = this;
        const before = el.scrollTop;
        el.scrollTop += deltaY;
        const changed = el.scrollTop !== before;

        if (changed) {
            e.preventDefault();
            e.stopPropagation();
        }
    });

    $('#nig_logs_list').on('click', '.nig_log_toggle', function() {
        const id = Number($(this).attr('data-log-id'));
        if (!Number.isFinite(id)) return;

        if (runtimeExpandedLogIds.has(id)) {
            runtimeExpandedLogIds.delete(id);
        } else {
            runtimeExpandedLogIds.add(id);
        }

        renderRuntimeLogs();
    });

    $('#nig_log_autoscroll').on('change', function() {
        getSettings().log_autoscroll = $(this).prop('checked');
        saveSettingsDebounced();
        renderRuntimeLogs();
    });

    $('#nig_clear_logs').on('click', function() {
        clearRuntimeLogs();
        toastr.info('Logs cleared.', 'Pawtrait');
    });

    $('#nig_copy_logs').on('click', async function() {
        try {
            await copyRuntimeLogsToClipboard();
            toastr.success('Logs copied to clipboard.', 'Pawtrait');
            addRuntimeLog('info', 'Runtime logs copied to clipboard');
        } catch (error) {
            toastr.error(`Failed to copy logs: ${error.message}`, 'Pawtrait');
            addRuntimeLog('error', 'Failed to copy runtime logs', { error });
        }
    });
}
