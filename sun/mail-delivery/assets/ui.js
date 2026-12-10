import { roles, seed } from './data.js';

const storageKey = 'sun-mail-delivery-public-demo-v1';
const saved = sessionStorage.getItem(storageKey);
let restored;
try {
    restored = saved ? JSON.parse(saved) : null;
} catch {
    restored = null;
}
export const state = restored || seed();
export const screen = document.body.dataset.screen;
const root = document.body.dataset.previewRoot;

export function pageUrl(suffix) {
    const [pathname] = suffix.split(/[?#]/, 1);
    return root + pathname.replace(/\/$/, '') + '/' + suffix.slice(pathname.length);
}
export const query = new URLSearchParams(location.search);
export const $ = (selector, within = document) => within.querySelector(selector);
export const $$ = (selector, within = document) => Array.from(within.querySelectorAll(selector));
export const content = $('#screen-content');
export const action = key => $('[data-action="' + key + '"]');
export const label = text => document.createTextNode(text);
export const num = number => Number(number).toLocaleString('ja-JP');
export const day = 86400000;
export const now = () => Date.parse('2026-12-08T12:00:00+09:00') + Date.now() - state.started;
export const jst = value => Date.parse(value + '+09:00');
export const clock = value => new Date(value + 9 * 3600000).toISOString().slice(0, 16);
export const formatDate = (value, options) =>
    new Intl.DateTimeFormat('ja-JP', {timeZone: 'Asia/Tokyo', ...options}).format(value);
export const scheduleLabel = value => {
    const [date, time] = value.split('T');
    return formatDate(jst(date + 'T00:00'), { month: 'long', day: 'numeric', weekday: 'short' }) + ' ' + time;
};
export const role = () => state.role || (screen.startsWith('Settings') ? 'admin' : 'editor');
export const canEdit = () => role() !== 'viewer';
export const go = (path = '') => location.assign(pageUrl(path));
export const mailPath = mail => '/mails/new' + (mail.kind === 'text' ? '/text' : '') + '?id=' + encodeURIComponent(mail.id);

let statusTimer;
export function status(message) {
    const indicator = $('.md-status');
    indicator.hidden = false;
    indicator.textContent = message;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { indicator.hidden = true; }, 5200);
}

export function save() {
    try {
        sessionStorage.setItem(storageKey, JSON.stringify(state));
        return true;
    } catch {
        status('ブラウザの空き容量が不足しています。内容を短くするか、見本のデータを最初に戻してください。');
        return false;
    }
}

export function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    node.append(...children);
    return node;
}

export const button = (text, className = 'bq') => el('button', { textContent: text, type: 'button', className });
export const link = (text, path, className = '') => el('a', { textContent: text, href: pageUrl(path), className });

export function disableLink(anchor) {
    const control = el('button', { type: 'button', disabled: true });
    for (const { name, value } of anchor.attributes) {
        if (name !== 'href') control.setAttribute(name, value);
    }
    control.replaceChildren(...anchor.childNodes);
    control.classList.add('md-disabled-link');
    control.setAttribute('aria-describedby', 'preview-permissions');
    anchor.replaceWith(control);
    return control;
}

export const select = (choices, value) => {
    const node = el('select', { className: 'f' });
    options(node, choices, value);
    return node;
};

export function options(node, choices, value) {
    node.replaceChildren(...choices.map(choice =>
        Array.isArray(choice) ? new Option(choice[1], choice[0]) : new Option(choice, choice)));
    node.value = value ?? choices[0]?.[0] ?? '';
    if (node.selectedIndex === -1) node.selectedIndex = 0;
}

export const on = (key, callback, allowed = canEdit) => {
    const target = action(key);
    if (!target) return;
    target.disabled = !allowed();
    const notice = $('#preview-permissions');
    if (target.disabled && notice && !notice.hidden) {
        target.setAttribute('aria-describedby', 'preview-permissions');
    }
    target.addEventListener('click', event => {
        if (allowed()) callback(event.currentTarget);
    });
};

export function pressed(buttons, active) {
    for (const entry of buttons) {
        entry.removeAttribute('style');
        entry.classList.toggle('md-selected', entry === active);
        entry.setAttribute('aria-pressed', String(entry === active));
    }
}

export function toggleAll(table) {
    const all = $('thead input[type=checkbox]', table);
    if (!all) return () => {};
    const mobile = el('input', { type: 'checkbox' });
    const control = el('label', { className: 'md-mobile-select' }, mobile, 'このページの人をすべて選ぶ');
    table.before(control);
    const narrow = matchMedia('(max-width: 820px)');
    const sync = () => {
        all.tabIndex = narrow.matches ? -1 : 0;
        mobile.checked = all.checked;
        mobile.indeterminate = all.indeterminate;
        mobile.disabled = all.disabled;
    };
    narrow.addEventListener('change', sync);
    mobile.onchange = () => {
        all.checked = mobile.checked;
        all.indeterminate = false;
        all.dispatchEvent(new Event('change', { bubbles: true }));
    };
    all?.addEventListener('change', () => {
        for (const row of $$('tbody tr:not([hidden])', table)) {
            const input = $('input[type=checkbox]', row);
            if (input) input.checked = all.checked;
        }
    });
    table.addEventListener('change', event => {
        if (!event.target.matches('input[type=checkbox]')) return;
        const values = $$('tbody tr:not([hidden]) input[type=checkbox]', table);
        const count = values.filter(input => input.checked).length;
        all.checked = values.length > 0 && count === values.length;
        all.indeterminate = count > 0 && !all.checked;
        sync();
    });
    sync();
    return sync;
}

const dialog = $('#preview-dialog');
const form = $('form', dialog);
let submitDialog;
form.addEventListener('submit', event => {
    if (event.submitter?.value === 'cancel') return;
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const error = submitDialog(data);
    if (typeof error === 'string') {
        $('.md-error', dialog).textContent = error;
        $('.md-error', dialog).hidden = false;
    } else {
        dialog.close();
    }
});

export function promptFor(title, fields, submit, { intro = '', confirm = '保存する', children = [] } = {}) {
    $('#preview-dialog-title').textContent = title;
    $('.md-error', dialog).hidden = true;
    const inputs = fields.map(({ name, text, value = '', choices, type = 'text', required = true }) => {
        const control = choices ? select(choices, value) :
            el(type === 'textarea' ? 'textarea' : 'input', { className: 'f', value, maxLength: type === 'textarea' ? 5000 : 180 });
        if (!choices && control instanceof HTMLInputElement) control.type = type;
        control.name = name;
        control.required = required;
        return el('label', {}, text, control);
    });
    $('.md-dialog-fields', dialog).replaceChildren(...(intro ? [el('p', {}, intro)] : []), ...inputs, ...children);
    const confirmButton = $('[value=confirm]', dialog);
    confirmButton.textContent = confirm;
    confirmButton.hidden = !submit;
    submitDialog = submit || (() => {});
    if (!dialog.open) dialog.showModal();
    else inputs[0]?.querySelector('.f').focus();
}

export function download(name, body, type) {
    const url = URL.createObjectURL(new Blob([body], { type }));
    const node = el('a', { href: url, download: name });
    node.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function csv(name, rows) {
    const quote = value => {
        const text = String(value ?? '');
        // Keep spreadsheet programs from interpreting sample field input as a formula.
        return '"' + (/^[\s]*[=+\-@\t\r]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
    };
    download(name, '\uFEFF' + rows.map(row => row.map(quote).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
}

export function previewTools() {
    const control = $('#role-switch');
    if (control) {
        control.value = state.role;
        if (state.role) {
            $('#preview-role').textContent = '役割：' + roles[role()];
            $('#preview-user').textContent = { admin: '田中 直子', editor: '佐藤 美咲', viewer: '高橋 健' }[role()];
        }
        const messages = [];
        if (!canEdit()) messages.push('閲覧のみの役割のため、メールの作成・送信や名簿の変更はできません。');
        if (role() !== 'admin' && (screen === 'Contacts' || screen.startsWith('Settings'))) {
            messages.push('名簿のCSV書き出しと設定の変更は、管理者のみ行えます。');
        }
        const notice = $('#preview-permissions');
        notice.textContent = messages.join(' ');
        notice.hidden = messages.length === 0;
        if (!notice.hidden && screen.startsWith('Settings')) $('header p').hidden = true;
        control.onchange = () => {
            state.role = control.value;
            if (save()) location.reload();
        };
    }
    on('reset', () => promptFor('見本のデータを最初に戻しますか？', [], () => {
        sessionStorage.removeItem(storageKey);
        go();
    }, { intro: 'このタブで変更した名簿・メール・設定を、最初の状態に戻します。', confirm: '最初に戻す' }), () => true);
}

export function badge(key, mapping) {
    const [textContent, tone] = mapping[key];
    return el('span', { textContent, className: 'p ' + tone });
}
