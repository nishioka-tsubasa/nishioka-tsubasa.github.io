import { audienceFor, employees, nameOf, origins } from './data.js';
import { articleDraft, editable, getMail, testMail } from './composer.js';
import {
    $, $$, action, badge, button, canEdit, clock, day, disableLink, el, formatDate, go, jst, label,
    link, mailPath, now, num, on, options, pressed, promptFor, pageUrl, save, scheduleLabel, state, status,
} from './ui.js';

const people = count => num(count) + '人';
const mailStatuses = {
    draft: ['下書き', 'pn'], scheduled: ['予約済み', 'py'], sent: ['送信済み', 'pg'], cancelled: ['中止', 'pr'],
};
const validAudience = mail => audienceFor(state.contacts, mail.audience);
const confirmPath = mail => '/mails/confirm?id=' + encodeURIComponent(mail.id);
const reportPath = mail => '/mails/report?id=' + encodeURIComponent(mail.id);

export function cancelReservation(mail, update) {
    if (!editable(mail) || mail.status !== 'scheduled') return;
    promptFor('予約を取り消しますか？', [], () => {
        if (!editable(mail)) return '送信の5分前を過ぎたため、取り消せません。';
        mail.status = 'draft';
        mail.scheduled = '';
        if (save()) {
            update();
            status('予約を取り消しました。メールは下書きに戻りました。');
        }
    }, { intro: '「' + mail.subject + '」の予約を取り消し、下書きに戻します。', confirm: '予約を取り消す' });
}

export function mainScreen() {
    const counts = $$('.g2 .n');
    const seats = state.contacts.filter(contact => contact.status === 'active').length;
    counts[0].firstChild.textContent = num(state.contacts.length);
    counts[1].firstChild.textContent = num(seats);
    const activeNote = counts[1].nextElementSibling;
    counts[1].closest('a').href = pageUrl('/contacts?status=active');
    const count = key => state.contacts.filter(item => item.status === key).length;
    const extra = state.contacts.length - seats - count('bounced') - count('stopped');
    activeNote.textContent = '停止 ' + people(count('stopped')) + '・届かない ' + people(count('bounced')) +
        (extra > 0 ? 'などを除く' : 'を除く');
    if (state.importBatch) counts[0].nextElementSibling.textContent = 'この見本で新たに ' +
        people(state.importBatch.undone ? 0 : state.importBatch.additions.length);
    // Dashboard controls use the same reservation records as the list and confirmation screen.
    const original = action('cancel-reservation').closest('section').children[1];
    const panel = original.parentElement;
    const empty = el('p', { className: 'm', textContent: '予約中のメールはありません。' });
    const note = panel.lastElementChild;
    function render() {
        const upcoming = state.mails.filter(mail => mail.status === 'scheduled')
            .sort((first, second) => first.scheduled.localeCompare(second.scheduled));
        const rows = upcoming.map(mail => {
            const card = original.cloneNode(true);
            const [when, subject, summary, commands] = card.children;
            $('.n', when).textContent = scheduleLabel(mail.scheduled) + ' に送信';
            subject.textContent = mail.subject;
            summary.textContent = '送り先：' + people(validAudience(mail).recipients.length) +
                '・PDF ' + mail.pdfs.length + '件・作成：' + mail.owner;
            $('a', commands).href = pageUrl(confirmPath(mail));
            const cancel = $('button', commands);
            cancel.disabled = !editable(mail);
            cancel.onclick = () => cancelReservation(mail, render);
            return card;
        });
        panel.replaceChildren(panel.firstElementChild, ...(rows.length ? rows : [empty]), note);
    }
    on('start-from-article', articleDraft);
    if (!canEdit()) $$('a', panel.previousElementSibling).forEach(disableLink);
    if (state.domainChecked) {
        const banner = $('#screen-content > div.c');
        $('strong', banner).textContent = '自社ドメインから送る設定になっています（見本）。';
        $('p span', banner).textContent = ' 送信元：' + state.domain;
    }
    render();
    const recent = $('table tbody');
    const rowTemplate = recent.rows[0];
    const sent = state.mails.filter(mail => mail.status === 'sent' && mail.result)
        .sort((first, second) => second.sentAt.localeCompare(first.sentAt)).slice(0, 3);
    const latest = sent[0];
    if (latest) {
        const delivered = latest.result.sent - latest.result.bounced;
        counts[2].firstChild.textContent = delivered ? (100 * latest.result.clicked / delivered).toFixed(1) : '—';
        counts[2].nextElementSibling.textContent = people(latest.result.clicked) + ' ／ 届いた ' + people(delivered);
        counts[3].firstChild.textContent = num(latest.result.pdf);
        if (latest.id !== 'autumn-thanks') counts[3].nextElementSibling.textContent = '最近送ったメールの結果';
        for (const node of counts.slice(2, 4)) node.closest('a').href = pageUrl(reportPath(latest));
    }
    recent.replaceChildren(...sent.map(mail => {
        const row = rowTemplate.cloneNode(true);
        const [subject, sentOn, deliveredCell, opened, clicked, pdf, stopped, controls] = row.cells;
        const delivered = mail.result.sent - mail.result.bounced;
        const rate = value => delivered ? (100 * value / delivered).toFixed(1) + '%' : '—';
        $('strong', subject).textContent = mail.subject;
        sentOn.textContent = formatDate(jst(mail.sentAt), { month: 'long', day: 'numeric' });
        deliveredCell.textContent = num(delivered);
        opened.textContent = mail.kind === 'text' ? '—' : rate(mail.result.opened);
        clicked.textContent = rate(mail.result.clicked);
        pdf.textContent = mail.kind === 'text' ? '—' : num(mail.result.pdf);
        stopped.textContent = num(mail.result.stopped);
        $('a', controls).href = pageUrl(reportPath(mail));
        return row;
    }));
}

export function mailsScreen() {
    const table = $('table');
    const originalRows = new Map($$('tbody tr', table).map(row => [row.dataset.id, row.cloneNode(true)]));
    const tabs = $$('[data-action^="mail-filter:"]');
    const page = table.parentElement.nextElementSibling;
    const total = $('.n', page);
    const showAll = button('すべての行を表示');
    page.append(showAll);
    let expanded = false;
    let active = 'all';
    function render() {
        const list = state.mails.filter(mail => active === 'all' || (active === 'sent' && mail.status === 'cancelled') || mail.status === active);
        const visible = expanded || active !== 'all' ? list : list.slice(0, 7);
        const rows = visible.map(mail => {
            const row = (originalRows.get(mail.id) || originalRows.values().next().value).cloneNode(true);
            row.dataset.id = mail.id;
            const [subject, statusCell, time, audience, owner, commands] = row.cells;
            const path = mail.result ? reportPath(mail) : mail.status === 'scheduled' ? confirmPath(mail) : mailPath(mail);
            $('a', subject).textContent = mail.subject || '（件名なし）';
            $('a', subject).href = pageUrl(path);
            if (!originalRows.has(mail.id) || mail.status === 'scheduled') {
                $('.m', subject).textContent = (mail.kind === 'text' ? '文字だけ' : '画像やボタンつき') +
                    (mail.pdfs.length ? '・PDF ' + mail.pdfs.length + '件' : '');
            }
            statusCell.replaceChildren(badge(mail.status, mailStatuses));
            time.textContent = mail.scheduled || mail.sentAt ? scheduleLabel(mail.scheduled || mail.sentAt) : '—';
            audience.textContent = mail.result ? people(mail.result.sent) :
                mail.status === 'scheduled' ? people(validAudience(mail).recipients.length) : '未設定';
            owner.textContent = mail.owner;
            commands.replaceChildren(link(mail.result ? '結果を見る' : mail.status === 'scheduled' ? '内容を確認する' :
                canEdit() ? '続きを作る' : '内容を見る', path, 'bs'));
            if (mail.result) {
                const duplicate = button('複製');
                duplicate.classList.add('md-table-extra');
                duplicate.disabled = !canEdit();
                duplicate.onclick = () => go('/mails/new' + (mail.kind === 'text' ? '/text' : '') + '?duplicate=' + encodeURIComponent(mail.id));
                commands.append(duplicate);
            }
            return row;
        });
        table.tBodies[0].replaceChildren(...rows);
        if (!rows.length) table.tBodies[0].append(el('tr', {}, el('td', { colSpan: 6, textContent: '該当するメールはありません。' })));
        total.textContent = rows.length ? '1〜' + rows.length + ' ／ ' + list.length + '件' : '0件';
        showAll.hidden = expanded || visible.length === list.length;
        const tabNames = { all: 'すべて', draft: '下書き', scheduled: '予約済み', sent: '送信済み' };
        tabs.forEach(tab => {
            const key = tab.dataset.action.split(':')[1];
            const count = state.mails.filter(mail => key === 'all' || mail.status === key || (key === 'sent' && mail.status === 'cancelled')).length;
            tab.textContent = tabNames[key] + ' ' + count;
        });
    }
    tabs.forEach(tab => tab.onclick = () => { active = tab.dataset.action.split(':')[1]; pressed(tabs, tab); render(); });
    showAll.onclick = () => { expanded = true; render(); };
    if (!canEdit()) $$('header a').forEach(disableLink);
    pressed(tabs, tabs[0]);
    render();
}

function missedRows(contacts, title) {
    const pageSize = 30;
    const pageList = el('ul', { className: 'md-edit-list' });
    const counter = el('span', { className: 'm', role: 'status' });
    const previous = button('前へ');
    const next = button('次へ');
    const pagination = el('div', { className: 'md-block-tools' }, previous, next, counter);
    let offset = 0;
    function render() {
        const rows = contacts.slice(offset, offset + pageSize).map(contact => el('li', {},
            link(nameOf(contact) + ' ／ ' + contact.company, '/contacts/detail?id=' + encodeURIComponent(contact.id))));
        pageList.replaceChildren(...rows);
        counter.textContent = (offset + 1) + '〜' + (offset + rows.length) + ' ／ ' + people(contacts.length);
        previous.disabled = offset === 0;
        next.disabled = offset + pageSize >= contacts.length;
    }
    previous.onclick = () => { offset -= pageSize; render(); };
    next.onclick = () => { offset += pageSize; render(); };
    render();
    promptFor(title, [], null, {
        intro: people(contacts.length) + 'が該当します。',
        children: contacts.length ? [pageList, ...(contacts.length > pageSize ? [pagination] : [])] : [],
    });
}

function fieldChoices() {
    return [['tag', 'タグ'], ['owner', '担当者'], ['origin', '入手経路'], ['acquired', '入手日'],
        ['reaction', '最近の反応'], ...state.fields.map(field => [field.id, field.name])];
}

function conditionValues(field, contacts) {
    if (field === 'tag') return state.tags;
    if (field === 'owner') return employees;
    if (field === 'origin') return origins;
    const custom = state.fields.find(entry => entry.id === field);
    if (custom?.type === '選択肢') return custom.options.split('／').filter(Boolean);
    return [...new Set(contacts.map(contact => contact[field] ?? contact.fields[field]).filter(Boolean))].sort().slice(0, 30);
}

function missingContent(text) {
    $('h1').textContent = text;
    $$('#screen-content > :is(section, div, ol)').forEach(node => { node.hidden = true; });
    $('header a').href = pageUrl('/mails');
    $('header a').textContent = '← メール一覧に戻る';
}

export function audienceScreen() {
    const mail = getMail();
    if (!mail || mail.result) return missingContent('送り先を設定できる下書きがありません');
    const allowed = () => editable(mail);
    $('header a').href = pageUrl(mailPath(mail));
    const [all, filtered] = $$('input[name=who]');
    const join = $('[aria-label="条件の組み合わせ方"]');
    options(join, [['any', 'どれか1つに当てはまる人'], ['all', 'すべてに当てはまる人']], mail.audience.join);
    const add = action('add-condition');
    const section = add.closest('section');
    const sample = action('remove-condition').parentElement.cloneNode(true);
    const list = el('div');
    for (const node of $$('[data-action="remove-condition"]')) node.parentElement.remove();
    add.parentElement.before(list);
    const table = $('table');
    const tableRow = table.tBodies[0].rows[0].cloneNode(true);
    const stats = $$('section:last-child > div:first-of-type .n', table.closest('.g'));
    const show = action('show-audience');
    const reserve = action('confirm-audience');
    const hint = reserve.previousElementSibling;

    function updateCounts() {
        const output = validAudience(mail);
        [stats[0].textContent, stats[1].textContent, stats[2].textContent, stats[3].textContent] = [
            people(output.matched.length), '− ' + people(output.stopped), '− ' + people(output.bounced), people(output.recipients.length),
        ];
        const other = $('#others-excluded');
        other.hidden = !output.other;
        $('.n', other).textContent = '− ' + people(output.other);
        show.textContent = people(output.recipients.length) + 'すべてを見る';
        reserve.disabled = !allowed() || !output.recipients.length;
        hint.textContent = (output.duplicates ? '条件が重なる' + people(output.duplicates) + 'には1通だけ送ります。' : '') +
            '配信対象外の人は自動で外れます。';
        const examples = output.recipients.slice(0, 5).map(contact => {
            const row = tableRow.cloneNode(true);
            const [who, tags, owner] = row.cells;
            $('strong', who).textContent = nameOf(contact);
            $('div', who).textContent = contact.company;
            tags.replaceChildren(...contact.tags.map(tag => el('span', { className: 'p pn', textContent: tag })));
            owner.textContent = contact.owner;
            return row;
        });
        table.tBodies[0].replaceChildren(...examples);
        if (!examples.length) table.tBodies[0].append(el('tr', {},
            el('td', { colSpan: 3, textContent: '配信できる人がいません。条件を変更してください。' })));
    }

    const other = stats[2].parentElement.cloneNode(true);
    other.id = 'others-excluded';
    other.firstElementChild.textContent = '確認待ち・迷惑メール報告';
    stats[2].parentElement.after(other);
    function renderConditions() {
        all.checked = mail.audience.mode === 'all';
        filtered.checked = !all.checked;
        section.hidden = all.checked;
        join.value = mail.audience.join;
        list.replaceChildren(...mail.audience.conditions.map((condition, index) => {
            const row = sample.cloneNode(true);
            const [field, operator, value, count, remove] = row.children;
            options(field, fieldChoices(), condition.field);
            options(operator, [['is', 'が次のもの'], ['not', 'が次以外']], condition.test);
            const values = conditionValues(condition.field, state.contacts);
            options(value, [['', '選んでください'], ...values], condition.value);
            for (const [node, label] of [[field, '項目'], [operator, '比べ方'], [value, '値']]) {
                node.setAttribute('aria-label', '条件' + (index + 1) + 'の' + label);
                node.disabled = !allowed();
            }
            remove.setAttribute('aria-label', '条件' + (index + 1) + 'を消す');
            remove.disabled = !allowed();
            remove.onclick = () => { mail.audience.conditions.splice(index, 1); persist(); };
            field.onchange = () => { condition.field = field.value; condition.value = ''; persist(); };
            operator.onchange = () => { condition.test = operator.value; persist(); };
            value.onchange = () => { condition.value = value.value; persist(); };
            count.textContent = people(audienceFor(state.contacts, { ...mail.audience, conditions: [condition] }).matched.length);
            return row;
        }));
        updateCounts();
    }
    function persist() {
        save();
        renderConditions();
    }

    [all, filtered, join].forEach(node => { node.disabled = !allowed(); });
    all.onchange = filtered.onchange = () => { mail.audience.mode = all.checked ? 'all' : 'filtered'; persist(); };
    join.onchange = () => { mail.audience.join = join.value; persist(); };
    $('.m', all.parentElement).textContent = 'いま送れる ' + people(state.contacts.filter(item => item.status === 'active').length) + 'に送ります。';
    on('add-condition', () => {
        mail.audience.conditions.push({ field: 'tag', test: 'is', value: '' });
        persist();
        $('div:last-child select', list)?.focus();
    }, allowed);
    on('show-audience', () => {
        const recipients = validAudience(mail).recipients;
        missedRows(recipients, '実際に送る人');
    }, () => true);
    on('confirm-audience', () => {
        if (!mail.subject.trim()) { go(mailPath(mail)); return; }
        if (validAudience(mail).recipients.length) go(confirmPath(mail));
    }, allowed);
    on('save-audience', () => promptFor('送り先の条件を保存する', [{ name: 'name', text: '条件の名前' }], ({ name }) => {
        if (!name.trim()) return '名前を入力してください。';
        state.audiences = state.audiences.filter(entry => entry.name !== name.trim());
        state.audiences.push({ name: name.trim(), value: structuredClone(mail.audience) });
        if (save()) { renderSaved(); status('条件を保存しました。'); }
    }), allowed);
    const saved = el('select', { className: 'f' });
    saved.setAttribute('aria-label', '保存した送り先の条件');
    $('h2', all.closest('section')).after(saved);
    function renderSaved() {
        saved.hidden = !state.audiences.length;
        saved.disabled = !allowed();
        options(saved, [['', '保存した条件を使う'], ...state.audiences.map(entry => entry.name)]);
    }
    saved.onchange = () => {
        const entry = state.audiences.find(item => item.name === saved.value);
        if (entry) { mail.audience = structuredClone(entry.value); persist(); }
        saved.value = '';
    };
    renderSaved();
    renderConditions();
}

export function confirmationScreen() {
    const mail = getMail();
    if (!mail || mail.result) return missingContent('確認できる下書きや予約がありません');
    const allowed = () => editable(mail);
    $('header a').href = pageUrl(mailPath(mail));
    const [subject, sender, pdf, audience] = $$('dd');
    const output = validAudience(mail);
    const count = output.recipients.length;
    const missing = output.recipients.filter(contact => !contact.last);
    const [conditions, metrics] = audience.children;
    const change = $('a', conditions);
    change.href = pageUrl('/mails/audience?id=' + encodeURIComponent(mail.id));
    $('strong', subject).textContent = mail.subject || '（件名なし）';
    const details = $('.m', sender);
    sender.firstChild.textContent = state.sender.name;
    details.textContent = (state.domainChecked ? state.domain : '共通アドレスから送信') +
        '・返信は ' + state.sender.reply + ' に届きます';
    pdf.replaceChildren(...(mail.pdfs.length ? mail.pdfs.map(file => el('div', {},
        file.title + '（' + file.size + 'MB）',
        el('div', { className: 'm', textContent: file.delivery === 'attachment' ? 'メールに直接付ける' :
            (mail.kind === 'text' ? 'リンクで開く' : 'ボタンで開く') + '・' + (file.days === 'never' ? '期限なし' : '送信から' + file.days + '日間') }),
    )) : [label('なし')]));
    if (mail.audience.mode === 'all') conditions.replaceChildren(label('名簿の全員'), change);
    else conditions.replaceChildren(...mail.audience.conditions.filter(entry => entry.value).map(entry =>
        el('span', { className: 'p pn', textContent: entry.value + (entry.test === 'not' ? '以外' : '') })), change);
    const [matched, excluded, recipients] = $$('.n', metrics);
    matched.textContent = people(output.matched.length);
    recipients.textContent = people(count);
    excluded.textContent = people(output.matched.length - count);
    excluded.nextElementSibling.textContent = '停止 ' + output.stopped + '・届かない ' + output.bounced +
        (output.other ? '・その他 ' + output.other : '');
    const missingButton = action('show-missing-name');
    const missingRow = missingButton.closest('li');
    missingRow.hidden = !missing.length;
    missingButton.textContent = people(missing.length) + 'を見る';
    $('strong', missingRow).textContent = '宛名の「姓」が空の人が ' + people(missing.length) + 'います';
    $('.m', missingRow).textContent = 'この' + people(missing.length) + 'には「' + (state.fallback[1] || 'ご担当者') + ' 様」と入ります。';
    on('show-missing-name', () => missedRows(missing, '宛名の「姓」が空の人'), () => true);

    const test = action('test-mail');
    const checklist = test.closest('ul');
    const warnings = [];
    const draftText = [mail.body, ...mail.blocks.map(block => block.text)].filter(Boolean).join(' ');
    if (!mail.subject.trim()) warnings.push('件名が入力されていません。内容へ戻って入力してください。');
    if (!mail.pdfs.length && draftText.includes('添付')) warnings.push('本文に「添付」がありますが、PDFがありません。');
    if (!mail.pdfs.length && mail.blocks.some(block => block.type === 'pdf')) warnings.push('PDFの部品にファイルがありません。');
    if (/\{(?:会社|部署|姓|名)[^}]*$/.test(draftText)) warnings.push('差し込みの印が閉じていません。');
    const contentCheck = checklist.children[2];
    if (warnings.length) $('.m', contentCheck)?.remove();
    contentCheck.lastElementChild.textContent = warnings.length ? warnings.join(' ') : '件名・リンク・PDFに問題はありません';
    const limits = checklist.lastElementChild;
    const aboveLimit = !state.domainChecked && count > 1000;
    limits.lastElementChild.textContent = aboveLimit ? '見本の共通アドレスは1日1,000通までです。超える人数の確認操作を試せます。' :
        state.domainChecked ? '送信元は確認済みの自社アドレスです（見本）。' : '今日の上限（1,000通）におさまります';
    function testState() {
        const row = test.closest('li');
        row.style.background = mail.tested ? '#F3F8F3' : '#FFFAEB';
        $('strong', row).textContent = mail.tested ? 'テスト送信の見本を確認済み' : 'まだテスト送信をしていません';
        $('.m', row).textContent = mail.tested ? 'この確認で実際のメールは送っていません。' :
            'テスト送信の見本で、見た目とPDFの確認を試せます。';
    }
    on('test-mail', () => testMail(mail, testState), allowed);
    testState();

    const [immediately, scheduled] = $$('input[name=when]');
    const date = $('input[type=date]');
    const time = $('[aria-label="送る時刻"]');
    const scheduledValue = mail.scheduled || clock(Math.ceil((now() + 3600000) / 900000) * 900000);
    [date.value] = scheduledValue.split('T');
    date.min = clock(now()).slice(0, 10);
    date.max = clock(now() + 365 * day).slice(0, 10);
    options(time, Array.from({ length: 96 }, (_, index) =>
        String(Math.floor(index / 4)).padStart(2, '0') + ':' + String(index % 4 * 15).padStart(2, '0')), scheduledValue.split('T')[1]);
    const commit = action('commit-mail');
    const summary = commit.previousElementSibling;
    $('.n', summary).textContent = num(count);
    const sendWhen = $('p:nth-child(2)', summary);
    $('.m', immediately.parentElement).textContent = num(count) + '通の送信操作を試します。';
    const input = el('input', { className: 'f', type: 'text', inputMode: 'numeric', maxLength: 8, autocomplete: 'off' });
    const countField = el('label', { className: 'md-field' }, '送る人数を数字で入力', input);
    countField.hidden = count < 1000;
    summary.after(countField);
    const warning = el('p', { className: 'm md-error' });
    warning.hidden = true;
    commit.before(warning);
    const readySender = state.sender.company && state.sender.zip && state.sender.address &&
        state.sender.name && (state.sender.email || state.sender.phone) && !state.replyPending;
    function refresh() {
        const value = date.value + 'T' + time.value;
        date.disabled = time.disabled = !allowed() || immediately.checked;
        sendWhen.textContent = immediately.checked ? 'いますぐ送信（見本）' :
            date.value ? scheduleLabel(value) + ' に送信' : '送る日時を指定してください';
        commit.textContent = immediately.checked ? 'この内容で送る' : 'この内容で予約する';
        const error = !canEdit() ? '' : !allowed() ? '変更・取り消しができるのは送信の5分前までです。' :
            !mail.subject.trim() ? '件名を入力してください。' :
            !readySender ? '設定で送信者の必須情報と返信先を確認してください。' :
            !count ? '送り先が0人です。条件を変えてください。' :
            !immediately.checked && (!date.value || !date.validity.valid || jst(value) - now() < 5 * 60000) ?
                '5分以上先で、1年以内の日時を指定してください。' : '';
        warning.textContent = error;
        warning.hidden = !error;
        commit.disabled = !allowed() || !!error || (!countField.hidden && !(/^[0-9]+$/.test(input.value) && Number(input.value) === count));
        for (const choice of [immediately, scheduled]) choice.parentElement.classList.toggle('md-option-selected', choice.checked);
    }
    [immediately, scheduled].forEach(node => { node.disabled = !allowed(); });
    input.disabled = !allowed();
    [date, time, immediately, scheduled].forEach(control => { control.onchange = refresh; });
    input.oninput = refresh;

    function schedule() {
        refresh();
        if (commit.disabled) return;
        if (immediately.checked) {
            mail.status = 'sent';
            mail.sentAt = clock(now());
            mail.scheduled = '';
            mail.result = { sent: count, bounced: 0, opened: 0, clicked: 0, pdf: 0, stopped: 0 };
            if (save()) go(reportPath(mail));
        } else {
            mail.status = 'scheduled';
            mail.scheduled = date.value + 'T' + time.value;
            if (save()) go('?reservation=1');
        }
    }
    on('commit-mail', () => {
        if (warnings.length || immediately.checked || aboveLimit) {
            promptFor(immediately.checked ? '送信の操作を確定しますか？' : 'この内容で予約しますか？', [], schedule, {
                intro: people(count) + 'が対象です。' + warnings.join(' ') + '見本の操作で、実際のメールは送信されません。',
                confirm: immediately.checked ? '送信を試す' : '予約する',
            });
        } else schedule();
    }, allowed);
    on('close-draft', () => go('/mails'), () => true);
    if (mail.status === 'scheduled') {
        const cancel = button('予約を取り消す');
        cancel.disabled = !allowed();
        cancel.onclick = () => cancelReservation(mail, () => go('/mails'));
        commit.after(cancel);
        action('close-draft').textContent = '一覧へ戻る';
    }
    refresh();
}
