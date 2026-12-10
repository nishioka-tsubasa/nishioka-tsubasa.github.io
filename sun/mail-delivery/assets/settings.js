import { employees, roles } from './data.js';
import { lockedFooter } from './composer.js';
import {
    $, $$, action, button, el, formatDate, label, now, num, on, promptFor, role, save, state, status,
} from './ui.js';

const isAdmin = () => role() === 'admin';

function senderDomain() {
    const domainSection = $('#sender-domain');
    const from = $('input', domainSection);
    const badge = $('#screen-content > section .p');
    const [senderLine, replyLine] = $$('#screen-content > section:first-of-type p');
    const dns = $$('table tbody tr', domainSection);
    const lastCheck = action('check-dns').previousElementSibling;
    from.value = state.domain;
    from.type = 'email';
    from.disabled = !isAdmin();
    from.maxLength = 180;
    function render() {
        badge.textContent = state.domainChecked ? '自社ドメイン' : '共通アドレス';
        badge.className = 'p ' + (state.domainChecked ? 'pg' : 'py');
        $('strong', senderLine).textContent = state.sender.name;
        $('.m', senderLine).textContent = '＜' + (state.domainChecked ? state.domain : 'sample-kogyo@mail.sun-news.example') + '＞';
        replyLine.textContent = '返信は ' + state.sender.reply + ' に届きます。' +
            (state.domainChecked ? '自社ドメインの見本設定を使用中です。' : '1日1,000通・名簿3,000人まで送れます。');
        const selectedDomain = (from.value.split('@')[1] || 'sample-kogyo.example').trim().toLowerCase();
        const safeDomain = /^[a-z\d.-]+$/.test(selectedDomain) ? selectedDomain : 'sample-kogyo.example';
        const records = [safeDomain, 'sun1._domainkey.' + safeDomain, '_dmarc.' + safeDomain];
        for (const [index, row] of dns.entries()) {
            row.cells[2].textContent = records[index];
            const pill = $('.p', row);
            const [text, color] = state.domainChecked || index === 0 ? ['確認済み', 'pg'] :
                index === 1 ? ['見つかりません', 'pr'] : ['未確認', 'pn'];
            pill.textContent = text;
            pill.className = 'p ' + color;
        }
        if (state.domainCheckedAt) lastCheck.textContent = '前回の確認（見本）：' + formatDate(state.domainCheckedAt, {
            month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
        }) + '。';
    }
    from.oninput = () => {
        state.domain = from.value;
        state.domainChecked = false;
        save();
        render();
    };
    on('check-dns', () => {
        if (!from.value || !from.validity.valid || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from.value)) {
            from.focus();
            return status('ドメインを含む送信元アドレスを入力してください。');
        }
        promptFor('送信元の設定確認（見本）', [], () => {
            state.domainChecked = true;
            state.domainCheckedAt = now();
            if (save()) { render(); status('見本の結果を反映し、自社ドメインの表示に切り替えました。'); }
        }, { intro: 'SPF・DKIM・DMARCがすべて確認済みになった場合を表示します。実際のDNSは照会しません。', confirm: '見本の結果を反映する' });
    }, isAdmin);
    on('copy-dns', async () => {
        const message = ['送信元アドレス（見本）：' + from.value, 'DNSの登録をお願いします。', ...dns.map(row =>
            [row.cells[1], row.cells[2], row.cells[3]].map(cell => cell.textContent).join('　'))].join('\n');
        try {
            await navigator.clipboard.writeText(message);
            status('見本の依頼文をコピーしました。');
        } catch {
            const box = el('textarea', { className: 'f', readOnly: true, value: message });
            promptFor('依頼用の文面', [], null, { children: [box], intro: '下の文面を選んでコピーできます。' });
            box.select();
        }
    }, isAdmin);
    render();

    const members = $('#members');
    const body = $('tbody', members);
    const defaultRows = $$('tr', body);
    const rolesByEmployee = $$('select', body);
    for (const control of rolesByEmployee) {
        const who = $('strong', control.closest('tr')).textContent;
        control.value = state.employeeRoles[who];
        control.disabled = !isAdmin();
        control.onchange = () => {
            state.employeeRoles[who] = control.value;
            if (save()) status(who + 'さんの役割を更新しました（見本）。');
        };
    }
    function memberCounts() {
        for (const row of defaultRows) {
            const name = $('strong', row).textContent;
            row.cells[3].textContent = num(state.contacts.filter(contact => contact.owner === name).length) + '人';
        }
        for (const row of $$('[data-invitation]', body)) row.remove();
        for (const invitation of state.invitations) {
            const row = defaultRows[0].cloneNode(true);
            row.dataset.invitation = '';
            const values = [invitation.name, invitation.email, invitation.role, '0人', '—', '招待中（見本）'];
            Array.from(row.cells).forEach((cell, index) => { cell.textContent = values[index]; });
            body.append(row);
        }
    }
    on('invite-employee', () => promptFor('社員を招待する', [
        { name: 'name', text: '氏名' }, { name: 'email', text: 'メールアドレス', type: 'email' },
        { name: 'role', text: '役割', choices: Object.values(roles), value: roles.editor },
    ], values => {
        if (!values.name.trim()) return '氏名を入力してください。';
        if (state.invitations.some(entry => entry.email.toLowerCase() === values.email.toLowerCase()) ||
            defaultRows.some(row => row.cells[1].textContent.toLowerCase() === values.email.toLowerCase())) {
            return 'このメールアドレスはすでに登録されています。';
        }
        state.invitations.push(values);
        if (save()) { memberCounts(); status('招待中の見本を追加しました。メールは送信されません。'); }
    }, { confirm: '招待を試す' }), isAdmin);
    on('reassign-employee', () => {
        const contacts = state.contacts.filter(contact => contact.owner === '森 一郎');
        if (!contacts.length) return status('付け替える担当はありません。');
        promptFor('担当を付け替える', [
            { name: 'owner', text: '新しい担当者', choices: employees },
        ], ({ owner }) => {
            contacts.forEach(contact => { contact.owner = owner; });
            if (save()) { memberCounts(); status(num(contacts.length) + '人の担当を付け替えました。'); }
        }, { confirm: '担当を付け替える' });
    }, isAdmin);
    memberCounts();
}

function senderInformation() {
    const controls = $$('#screen-content input');
    const keys = ['company', 'zip', 'address', 'phone', 'email', 'purpose', 'name', 'reply', 'color'];
    const lock = $('#screen-content section:last-child > div');
    const confirmation = $('#reply + .p');
    const confirmReply = button('返信先の確認を試す');
    confirmation.parentElement.after(confirmReply);
    controls.forEach((control, index) => {
        control.value = state.sender[keys[index]];
        control.maxLength = 180;
        control.disabled = !isAdmin();
    });
    function render() {
        lockedFooter(lock);
        const swatch = $('[aria-label="色の番号"]').previousElementSibling;
        swatch.style.background = state.sender.color;
        confirmation.textContent = state.replyPending ? '確認待ち' : '確認済み';
        confirmation.className = 'p ' + (state.replyPending ? 'py' : 'pg');
        confirmReply.hidden = !state.replyPending;
        confirmReply.disabled = !isAdmin();
    }
    confirmReply.onclick = () => {
        state.replyPending = false;
        if (save()) { render(); status('返信先の確認（見本）が完了しました。'); }
    };
    on('save-sender', () => {
        const next = Object.fromEntries(keys.map((key, index) => [key, controls[index].value.trim()]));
        if (!next.company || !next.zip || !next.address || !next.name || !next.reply || (!next.phone && !next.email)) {
            return status('会社名・郵便番号・住所・差出人名・返信先と、電話または問い合わせメールを入力してください。');
        }
        if (controls.some(control => !control.validity.valid)) return status('メールアドレスの形式を確認してください。');
        if (!/^#[0-9A-Fa-f]{6}$/.test(next.color)) return status('色の番号は #1B4E7A のように入力してください。');
        if (next.reply !== state.sender.reply) state.replyPending = true;
        state.sender = next;
        if (save()) { render(); status('送信者の情報を保存しました。'); }
    }, isAdmin);
    render();
}

function fieldsAndTags() {
    const table = $('table');
    const sampleField = table.tBodies[0].rows[0].cloneNode(true);
    const fieldIntro = $('h2 + p', table.closest('section'));
    const tagsList = action('rename-tag').closest('ul');
    const sampleTag = tagsList.firstElementChild.cloneNode(true);
    const tagCounts = () => {
        const counts = new Map();
        for (const contact of state.contacts) {
            for (const tag of contact.tags) counts.set(tag, (counts.get(tag) || 0) + 1);
        }
        return counts;
    };
    function move(index, step) {
        const next = index + step;
        [state.fields[index], state.fields[next]] = [state.fields[next], state.fields[index]];
        if (save()) {
            render();
            $('button[data-action="edit-field"]', table.tBodies[0].rows[next]).focus();
        }
    }
    function editField(entry) {
        promptFor(entry ? '項目を編集する' : '項目を足す', [
            { name: 'name', text: '項目の名前', value: entry?.name || '' },
            { name: 'type', text: '種類', choices: ['文字', '選択肢', '日付'], value: entry?.type || '文字' },
            { name: 'options', text: '選択肢（読点区切り）', value: entry?.options.replaceAll('／', '、') || '', required: false },
        ], values => {
            const name = values.name.trim();
            if (!name) return '項目の名前を入力してください。';
            if (state.fields.some(item => item.id !== entry?.id && item.name === name)) return '同じ名前の項目があります。';
            const optionsText = values.options.split('、').map(text => text.trim()).filter(Boolean).join('／');
            if (values.type === '選択肢' && !optionsText) return '選択肢を1つ以上入力してください。';
            const next = { name, type: values.type, options: values.type === '選択肢' ? optionsText : '' };
            if (entry) {
                if (entry.type !== next.type && state.contacts.some(contact => contact.fields[entry.id])) {
                    return 'すでに値が入っている項目の種類は変更できません。';
                }
                Object.assign(entry, next);
            } else {
                if (state.fields.length >= 10) return '足せる項目は10個までです。';
                state.fields.push({ id: 'custom-' + crypto.randomUUID(), ...next });
            }
            if (save()) render();
        });
    }
    function editTag(current) {
        promptFor(current ? 'タグの名前を変える' : 'タグを足す', [
            { name: 'name', text: 'タグの名前', value: current || '' },
        ], ({ name }) => {
            name = name.trim();
            if (!name) return 'タグの名前を入力してください。';
            if (name === current) return;
            if (state.tags.includes(name)) return '同じ名前のタグがあります。';
            if (current) {
                state.tags = state.tags.map(tag => tag === current ? name : tag);
                state.contacts.forEach(contact => { contact.tags = contact.tags.map(tag => tag === current ? name : tag); });
                const audiences = [...state.mails.map(mail => mail.audience), ...state.audiences.map(entry => entry.value)];
                for (const audience of audiences) {
                    audience.conditions.forEach(condition => {
                        if (condition.field === 'tag' && condition.value === current) condition.value = name;
                    });
                }
                if (state.importBatch?.tag === current) state.importBatch.tag = name;
            } else state.tags.push(name);
            if (save()) render();
        });
    }
    function render() {
        table.tBodies[0].replaceChildren(...state.fields.map((field, index) => {
            const row = sampleField.cloneNode(true);
            const [name, type, count, controls] = row.cells;
            $('strong', name).textContent = field.name;
            type.replaceChildren(label(field.type), ...(field.options ? [el('div', { className: 'm', textContent: field.options })] : []));
            count.textContent = num(state.contacts.filter(contact => contact.fields[field.id]).length) + '人';
            const edit = $('button', controls);
            controls.classList.add('md-field-actions');
            edit.disabled = !isAdmin();
            edit.onclick = () => editField(field);
            for (const [step, caption] of [[-1, '上へ'], [1, '下へ']]) {
                const control = button(caption);
                control.classList.add('md-table-extra');
                control.setAttribute('aria-label', field.name + 'を' + caption + '移動');
                control.disabled = !isAdmin() || index + step < 0 || index + step >= state.fields.length;
                control.onclick = () => move(index, step);
                controls.append(control);
            }
            return row;
        }));
        fieldIntro.textContent = '会社名や氏名などの基本の項目に加えて、10個まで足せます（いま' + state.fields.length + '個）。';
        const addField = action('add-field');
        addField.disabled = !isAdmin() || state.fields.length >= 10;
        const counts = tagCounts();
        tagsList.replaceChildren(...state.tags.map(tag => {
            const row = sampleTag.cloneNode(true);
            $('.p', row).textContent = tag;
            $('.m', row).textContent = num(counts.get(tag) || 0) + '人';
            const rename = $('button', row);
            rename.disabled = !isAdmin();
            rename.onclick = () => editTag(tag);
            return row;
        }));
    }
    $$('#screen-content input').forEach((control, index) => {
        control.value = state.fallback[index];
        control.disabled = !isAdmin();
        control.maxLength = 180;
        control.onchange = () => {
            state.fallback[index] = control.value.trim();
            if (save()) status('空欄のときに入れる言葉を保存しました。');
        };
    });
    on('add-field', () => editField(null), isAdmin);
    on('add-tag', () => editTag(''), isAdmin);
    render();
}

export const settingsScreens = {
    Settings: senderDomain, SettingsSender: senderInformation, SettingsFields: fieldsAndTags,
};
