import { addRuntimeLog } from './logs.js';
import { escapeHtml } from './util.js';

export function showErrorPopup(title, message) {
    addRuntimeLog('error', 'Error popup shown', { title, message });
    const popup = $(`
        <div class="nig_ui nig_error_overlay">
            <div class="nig_sheet nig_small_sheet" role="alertdialog" aria-modal="true" aria-label="${escapeHtml(title)}">
                <div class="nig_sheet_head"><span><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(title)}</span></div>
                <div class="nig_sheet_body nig_error_body">${escapeHtml(message)}</div>
                <div class="nig_sheet_foot"><button type="button" class="nig_btn nig_error_close">Close</button></div>
            </div>
        </div>
    `);
    popup.on('click', '.nig_error_close', () => popup.remove());
    $('body').append(popup);
}
