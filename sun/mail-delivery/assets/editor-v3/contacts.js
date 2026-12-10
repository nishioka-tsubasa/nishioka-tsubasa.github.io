import { companyOf, employees, emptyContact, nameOf, origins, statuses } from './data.js';
import {
    $, $$, action, badge, button, canEdit, csv, disableLink, el, go, now, num, on, options, pressed,
    promptFor, query, role, pageUrl, save, select, state, status, toggleAll,
} from './ui.js';

const PAGE_SIZE = 7;
const nPeople = number => num(number) + '人';
const listStatuses = [
    ['all', 'すべて'], ['mine', '自分の担当'], ['active', '配信中'], ['stopped', '停止'], ['bounced', '届かない'],
];
const editorName = () => ({ admin: '田中 直子', editor: '佐藤 美咲', viewer: '高橋 健' })[role()];
const optional = (name, text, value) => ({ name, text, value, required: false });
const listItem = text => el('li', { textContent: text });
const textOrBlank = value => value || '—';
const addressesEqual = (left, right) => left.trim().toLowerCase() === right.trim().toLowerCase();

function appendTags(container, tags) {
    container.replaceChildren(...tags.map(tag => el('span', { className: 'p pn', textContent: tag })));
    if (!tags.length) container.textContent = '—';
}

function contactEditor(contact, afterSave) {
    const editing = !!contact.id;
    const fields = [
        { name: 'email', text: 'メールアドレス（必須）', type: 'email', value: contact.email },
        ...[
            ['company', '会社名'], ['department', '部署'], ['position', '役職'], ['last', '姓'], ['first', '名'],
            ['phone', '電話'], ['zip', '郵便番号'], ['address', '住所'], ['memo', 'メモ'],
        ].map(([key, title]) => optional(key, title, contact[key])),
        { name: 'owner', text: '担当者', choices: [['', '付けない'], ...employees], value: contact.owner, required: false },
        { name: 'origin', text: '入手経路', choices: origins, value: contact.origin },
        optional('originDetail', 'どこで', contact.originDetail),
        { name: 'acquired', text: '入手日', type: 'date', value: contact.acquired, required: false },
        ...state.fields.map(field => ({
            ...optional('custom-' + field.id, field.name, contact.fields[field.id]),
            type: field.type === '日付' ? 'date' : 'text',
            choices: field.type === '選択肢' ? [['', '—'], ...field.options.split('／').filter(Boolean)] : undefined,
        })),
        optional('tags', 'タグ（読点区切り）', contact.tags.join('、')),
    ];
    promptFor(editing ? '名刺の情報を編集する' : '名簿に1人追加する', fields, values => {
        const email = values.email.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'ドメインを含むメールアドレスを入力してください。';
        if (state.contacts.some(entry => entry.id !== contact.id && addressesEqual(entry.email, email))) {
            return 'このメールアドレスはすでに名簿にあります。';
        }
        if (editing && ['stopped', 'complaint'].includes(contact.status) && !addressesEqual(contact.email, email)) {
            return '配信停止・迷惑メール報告の記録を守るため、このアドレスは変更できません。';
        }
        const nextStatus = state.suppressed?.[email] ||
            (contact.status === 'bounced' && !addressesEqual(contact.email, email) ? 'active' : contact.status);
        const tags = [...new Set(values.tags.split('、').map(tag => tag.trim()).filter(Boolean))];
        state.tags = [...new Set([...state.tags, ...tags])];
        const custom = Object.fromEntries(state.fields.map(field => [field.id, values['custom-' + field.id]]));
        const basic = Object.fromEntries(Object.keys(emptyContact()).filter(key => key in values).map(key => [key, values[key].trim()]));
        const item = { ...contact, ...basic, email, tags, fields: custom, status: nextStatus };
        if (editing) Object.assign(contact, item);
        else state.contacts.unshift({ ...item, id: 'added-' + crypto.randomUUID(), registeredAt: now() });
        if (save()) {
            afterSave();
            status(editing ? '名刺の情報を保存しました。' : '名簿に1人追加しました。');
        }
    });
}

function tagSelected(contacts, render) {
    if (!contacts.length) return status('タグを付ける人を選んでください。');
    promptFor(nPeople(contacts.length) + 'にタグを付ける', [
        { name: 'tag', text: 'タグ', choices: state.tags },
    ], ({ tag }) => {
        for (const contact of contacts) contact.tags = [...new Set([...contact.tags, tag])];
        if (save()) {
            render();
            status('選んだ人にタグを付けました。');
        }
    }, { confirm: 'タグを付ける' });
}

export function contactsScreen() {
    const table = $('table');
    const tbody = table.tBodies[0];
    const sampleRow = tbody.rows[0].cloneNode(true);
    const tabs = $$('[data-action^="contact-filter:"]');
    const [tag, owner, origin] = $$('select[aria-label$="で絞る"]');
    const search = $('input[type=search]');
    const sorting = $('#contact-sort');
    const specialStatus = select([['', 'そのほかの状態'], ['pending', '確認待ち'], ['complaint', '迷惑メール報告']]);
    specialStatus.setAttribute('aria-label', 'そのほかの状態で絞る');
    sorting.before(specialStatus);
    options(tag, [['', 'タグ：すべて'], ...state.tags]);
    options(owner, [['', '担当者：すべて'], ...employees, '森 一郎']);
    options(origin, [['', '入手経路：すべて'], ...origins]);
    const caption = $('header p');
    const next = action('contact-page:next');
    const previous = action('contact-page:previous');
    const pageCount = previous.previousElementSibling;
    const statusMatches = (contact, value) => value === 'all' || (value === 'mine'
        ? contact.owner === editorName()
        : contact.status === value);
    let filter = query.get('status') === 'active' ? 'active' : 'all';
    let page = 0;
    const selected = new Set();
    const selection = () => state.contacts.filter(contact => selected.has(contact.id));
    const all = $('thead input', table);
    const syncMobile = toggleAll(table);
    const tagButton = button('選んだ人にタグを付ける');
    tagButton.hidden = true;
    tagButton.disabled = !canEdit();
    tagButton.onclick = () => tagSelected(selection(), render);
    table.parentElement.nextElementSibling.append(tagButton);

    function render() {
        for (const [key, title] of listStatuses) {
            action('contact-filter:' + key).textContent = title + ' ' + num(state.contacts.filter(c => statusMatches(c, key)).length);
        }
        const term = search.value.trim().toLowerCase();
        const results = state.contacts.filter(contact =>
            statusMatches(contact, specialStatus.value || filter)
            && (!tag.value || contact.tags.includes(tag.value))
            && (!owner.value || contact.owner === owner.value)
            && (!origin.value || contact.origin === origin.value)
            && (!term || [nameOf(contact), companyOf(contact), contact.email].some(value => value.toLowerCase().includes(term))));
        if (sorting.value === 'name') results.sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'ja'));
        if (sorting.value === 'company') results.sort((a, b) => a.company.localeCompare(b.company, 'ja'));
        if (sorting.value === 'newest') results.sort((a, b) => (b.registeredAt || 0) - (a.registeredAt || 0) ||
            b.acquired.localeCompare(a.acquired));
        page = Math.max(0, Math.min(page, Math.ceil(results.length / PAGE_SIZE) - 1));
        const start = page * PAGE_SIZE;
        tbody.replaceChildren(...results.slice(start, start + PAGE_SIZE).map(contact => {
            const row = sampleRow.cloneNode(true);
            row.dataset.id = contact.id;
            const [check, who, address, tags, ownerCell, statusCell, reaction] = row.cells;
            const checkBox = $('input', check);
            checkBox.setAttribute('aria-label', nameOf(contact) + 'を選ぶ');
            checkBox.checked = selected.has(contact.id);
            checkBox.disabled = !canEdit();
            const nameLink = $('a', who);
            nameLink.textContent = nameOf(contact);
            nameLink.href = pageUrl('/contacts/detail?id=' + encodeURIComponent(contact.id));
            $('div', who).replaceChildren(
                el('span', { className: 'md-contact-full-company', textContent: companyOf(contact) }),
                el('span', { className: 'md-contact-short-company', textContent: contact.company }),
            );
            address.textContent = contact.email;
            appendTags(tags, contact.tags);
            ownerCell.textContent = textOrBlank(contact.owner);
            statusCell.replaceChildren(badge(contact.status, statuses));
            reaction.textContent = contact.reaction;
            return row;
        }));
        if (!results.length) {
            tbody.append(el('tr', {}, el('td', { colSpan: 7, textContent: '条件に合う人はいません。検索語や絞り込みを変更してください。' })));
        }
        caption.textContent = '社内で共有している名刺の一覧です。全' + nPeople(state.contacts.length) + '。';
        pageCount.textContent = results.length ? (start + 1) + '〜' + Math.min(start + PAGE_SIZE, results.length) + ' ／ ' + nPeople(results.length) : '0人';
        previous.disabled = page === 0;
        next.disabled = start + PAGE_SIZE >= results.length;
        all.disabled = !canEdit() || !results.length;
        syncCheckboxes();
    }

    function syncCheckboxes() {
        const boxes = $$('tbody input', table);
        all.checked = boxes.length > 0 && boxes.every(input => input.checked);
        all.indeterminate = !all.checked && boxes.some(input => input.checked);
        tagButton.hidden = canEdit() && !selected.size;
        syncMobile();
    }
    function filterChanged() {
        page = 0;
        render();
    }
    tabs.forEach(tab => tab.onclick = () => {
        filter = tab.dataset.action.split(':')[1];
        specialStatus.value = '';
        pressed(tabs, tab);
        filterChanged();
    });
    specialStatus.onchange = () => {
        filter = 'all';
        pressed(tabs, specialStatus.value ? null : tabs[0]);
        filterChanged();
    };
    for (const control of [tag, owner, origin, sorting]) control.onchange = filterChanged;
    search.oninput = filterChanged;
    on('apply-contact-filter', filterChanged, () => true);
    on('contact-page:previous', () => { page--; render(); }, () => true);
    on('contact-page:next', () => { page++; render(); }, () => true);
    on('add-contact', () => contactEditor(emptyContact(), filterChanged));
    const importLink = $('header a');
    const exportButton = button('名簿のCSVを書き出す');
    exportButton.disabled = role() !== 'admin';
    if (exportButton.disabled) exportButton.setAttribute('aria-describedby', 'preview-permissions');
    exportButton.onclick = () => {
        if (role() !== 'admin') return;
        csv('見本_名簿.csv', [
            ['氏名', '会社', 'メール', '状態'],
            ...state.contacts.map(contact => [nameOf(contact), contact.company, contact.email, statuses[contact.status][0]]),
        ]);
    };
    importLink.before(exportButton);
    if (!canEdit()) disableLink(importLink);
    table.addEventListener('change', event => {
        if (!event.target.matches('input[type=checkbox]')) return;
        $$('tbody tr[data-id]', table).forEach(row => {
            if ($('input', row).checked) selected.add(row.dataset.id);
            else selected.delete(row.dataset.id);
        });
        syncCheckboxes();
    });
    pressed(tabs, action('contact-filter:' + filter));
    render();
}

export function detailScreen() {
    const id = query.get('id') || 'yamada';
    const contact = state.contacts.find(item => item.id === id);
    const history = $('ol');
    const detailSections = $$('section', history.closest('section').parentElement);
    const [businessCard, acquisition, delivery] = detailSections;
    const [email, phone, address, product, tags, owner, memo] = $$('dd', businessCard);
    const statusLabel = $('header .p');
    const stop = button('配信を停止する');
    const deleteButton = action('delete-contact');
    deleteButton.before(stop);
    if (!contact) {
        $('h1').textContent = '名簿にこの人はいません';
        $('header p').hidden = true;
        statusLabel.hidden = true;
        action('edit-contact').hidden = true;
        history.closest('section').parentElement.hidden = true;
        return;
    }

    function render() {
        $('h1').textContent = nameOf(contact);
        $('header p').textContent = companyOf(contact);
        const nextBadge = badge(contact.status, statuses);
        statusLabel.className = nextBadge.className;
        statusLabel.textContent = nextBadge.textContent;
        email.textContent = contact.email;
        phone.textContent = textOrBlank(contact.phone);
        address.textContent = textOrBlank([contact.zip && ('〒' + contact.zip), contact.address].filter(Boolean).join(' '));
        product.textContent = textOrBlank(contact.fields.product);
        $('dt:nth-of-type(4)', businessCard).textContent = state.fields.find(field => field.id === 'product')?.name || '関心のある製品';
        appendTags(tags, contact.tags);
        owner.textContent = textOrBlank(contact.owner);
        memo.textContent = textOrBlank(contact.memo);
        const [origin, date, registered] = $$('dd', acquisition);
        origin.textContent = contact.origin + (contact.originDetail ? '（' + contact.originDetail + '）' : '');
        date.textContent = contact.acquired ? contact.acquired.replace(/(\d+)-0?(\d+)-0?(\d+)/, '$1年$2月$3日') : '—';
        if (id !== 'yamada') registered.textContent = contact.imported ? '見本のCSVから取り込み' : '見本データ';
        $('p', delivery).textContent = {
            active: 'この方には、メールが送られます。',
            pending: '登録を確認するまで、この方にはメールが送られません。',
            stopped: 'この方には、メールが送られません。再開できるのはご本人だけです。',
            bounced: 'この方には、メールが送られません。正しいアドレスに直すと配信を再開できます。',
            complaint: '迷惑メール報告があったため、この方にはメールが送られません。',
        }[contact.status];
        stop.hidden = contact.status !== 'active';
        stop.disabled = !canEdit();
        $('[data-extra-fields]', businessCard)?.remove();
        const more = state.fields.filter(field => field.id !== 'product' && contact.fields[field.id]);
        if (more.length) {
            const fields = el('dl', {}, ...more.flatMap(field => [
                el('dt', { className: 'm', textContent: field.name }), el('dd', { textContent: contact.fields[field.id] }),
            ]));
            fields.dataset.extraFields = '';
            businessCard.append(fields);
        }
        if (id !== 'yamada') {
            const historySection = history.closest('section');
            $('h2 + div', historySection).hidden = true;
            history.replaceChildren(listItem(contact.reaction));
        } else {
            const meeting = state.mails.find(mail => mail.id === 'year-end');
            history.firstElementChild.hidden = contact.status !== 'active' || meeting.status !== 'scheduled';
        }
    }
    stop.onclick = () => promptFor('この方への配信を停止しますか？', [], () => {
        contact.status = 'stopped';
        contact.reaction = '配信停止';
        if (save()) { render(); status('配信を停止しました。予約の送り先からも外れます。'); }
    }, { intro: '停止後、社内から配信中に戻すことはできません。', confirm: '配信を停止する' });
    on('edit-contact', () => contactEditor(contact, render));
    on('delete-contact', () => promptFor('名簿から削除しますか？', [], () => {
        if (['stopped', 'complaint'].includes(contact.status)) {
            state.suppressed ||= {};
            state.suppressed[contact.email] = contact.status;
        }
        state.contacts = state.contacts.filter(item => item.id !== id);
        if (save()) go('/contacts');
    }, { intro: nameOf(contact) + 'さんをこの見本の名簿から削除します。', confirm: '削除する' }));
    render();
}

export function reportScreen() {
    const id = query.get('id') || 'autumn-thanks';
    const mail = state.mails.find(item => item.id === id && item.result);
    if (!mail) {
        $('h1').textContent = '表示できる配信結果がありません';
        $$('#screen-content > :is(section, div, p)').forEach(node => { node.hidden = true; });
        return;
    }
    $('h1').textContent = mail.subject;
    $('header .p').replaceWith(badge(mail.status, { sent: ['送信済み', 'pg'], cancelled: ['中止', 'pr'] }));
    if (id !== 'autumn-thanks') {
        $('header .n').textContent = mail.sentAt.replace('T', ' ') + ' 送信・作成：' + mail.owner;
    }
    const total = mail.result;
    const delivered = total.sent - total.bounced;
    const rate = count => delivered ? (count * 100 / delivered).toFixed(1) + '%' : '—';
    const figures = [num(total.sent), num(delivered), mail.kind === 'text' ? '—' : rate(total.opened),
        rate(total.clicked), num(total.pdf), num(total.stopped)];
    $$('#screen-content > section:first-of-type div.n').forEach((node, index) => { node.textContent = figures[index]; });
    const footnotes = $$('#screen-content > section:first-of-type > div > span:last-child');
    footnotes[1].textContent = '戻ってきた ' + num(total.bounced);
    footnotes[2].textContent = mail.kind === 'text' ? '文字だけのメール' : nPeople(total.opened) + '（目安）';
    footnotes[3].textContent = nPeople(total.clicked);
    const table = $('table');
    const rows = $$('tbody tr', table);
    const tabs = $$('[data-action^="report-filter:"]');
    tabs[0].textContent = 'PDFを開いた ' + num(total.pdf);
    tabs[1].textContent = 'リンクを押した ' + num(total.clicked);
    const breakdown = $('h2', $('#screen-content > div'));
    if (id !== 'autumn-thanks') {
        breakdown.closest('section').querySelector('ul').replaceChildren(
            listItem('リンクを押した人：' + nPeople(total.clicked)), listItem('PDFを開いた人：' + nPeople(total.pdf)),
        );
        const failure = $('h2', breakdown.closest('section').nextElementSibling);
        failure.nextElementSibling.replaceChildren(listItem('届かなかった人：' + nPeople(total.bounced)), listItem('配信停止：' + nPeople(total.stopped)));
    }
    function render(kind) {
        for (const row of rows) {
            const contact = state.contacts.find(item => item.id === row.dataset.id);
            const linkClick = row.cells[3].querySelectorAll('.p').length > 1;
            const shown = !!contact && (id === 'autumn-thanks' || total.pdf > 0 || linkClick) &&
                (kind === 'mine' ? contact.owner === editorName() : kind === 'link' ? linkClick : total.pdf > 0);
            row.hidden = !shown;
            if (!shown) $('input', row).checked = false;
        }
        $('thead input', table).checked = false;
        $('thead input', table).indeterminate = false;
        syncMobile();
        $('#no-reactions')?.remove();
        if (!rows.some(row => !row.hidden)) {
            table.tBodies[0].append(el('tr', { id: 'no-reactions' }, el('td', { colSpan: 6, textContent: '表示できる反応はありません。' })));
        }
    }
    tabs.forEach(tab => tab.onclick = () => { pressed(tabs, tab); render(tab.dataset.action.split(':')[1]); });
    pressed(tabs, tabs[0]);
    const syncMobile = toggleAll(table);
    render('pdf');
    on('tag-report-contacts', () => {
        const checked = rows.filter(row => !row.hidden && $('input', row).checked).map(row => row.dataset.id);
        tagSelected(state.contacts.filter(contact => checked.includes(contact.id)), () => {});
    });
    on('resend-mail', () => promptFor('再送用の下書きを作りますか？', [], () => {
        go('/mails/new' + (mail.kind === 'text' ? '/text' : '') + '?duplicate=' + encodeURIComponent(mail.id) + '&resend=1');
    }, { intro: '配信結果をもとに下書きを作成します。見本の送り先で確認できます。', confirm: '下書きを作る' }));
}
