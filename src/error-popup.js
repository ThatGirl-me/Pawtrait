import { addRuntimeLog } from './logs.js';
import { escapeHtml } from './util.js';

export function showErrorPopup(title, message) {
    addRuntimeLog('error', 'Error popup shown', { title, message });
    const popup = $(`
        <div class="nig_error_overlay">
            <div class="nig_error_popup">
                <div class="nig_error_header">
                    <i class="fa-solid fa-triangle-exclamation"></i>
                    <span>${escapeHtml(title)}</span>
                </div>
                <div class="nig_error_body">${escapeHtml(message)}</div>
                <div class="nig_error_footer">
                    <div class="menu_button nig_error_close">Close</div>
                </div>
            </div>
        </div>
    `);
    popup.on('click', '.nig_error_close', () => popup.remove());
    $('body').append(popup);
}
