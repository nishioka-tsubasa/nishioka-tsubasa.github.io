import { defaultAudience, emptyContact, emptyMail, employees, nameOf, origins, seed } from './data.js';
import {
    $, $$, action, canEdit, csv, day, formatDate, go, mailPath, now, num, on, options, promptFor, save, state, status,
} from './ui.js';

const fileName = '産業展_名刺_2026-11.csv';
const mappings = [
    ['company', '会社名'], ['department', '部署'], ['position', '役職'], ['fullName', '姓と名（空白で分ける）'],
    ['email', 'メールアドレス（必須）'], ['phone', '電話'], ['address', '住所'],
    ['', '選んでください'], ['acquired', '入手日'], ['ignore', '取り込まない'],
];
const defaultDraft = () => ({
    mapping: mappings.map(([key]) => key),
    origin: '名刺交換', detail: '2026 秋の産業展', tag: '2026秋 産業展',
    owner: employees[0], duplicate: 'fill', preset: 'auto', ready: false,
});

function sampleRows() {
    const roster = seed().contacts;
    const row = (contact, alternate = {}) => {
        const value = { ...contact, ...alternate };
        return [
            value.company, value.department, value.position, value.last + ' ' + value.first, value.email,
            value.phone, value.address, value.fields.product || '', value.acquired, 'https://…',
        ];
    };
    const rows = Array.from({ length: 312 }, (_, index) => row({
        ...emptyContact(), last: '取り込み見本', first: String(index + 1),
        company: '見本企業 ' + (index + 1), department: '営業部',
        email: 'expo-' + (index + 1) + '@contacts.example', phone: '03-0000-0000', fields: { product: 'SK-200' },
    }));
    const index = new Map(roster.map(contact => [contact.id, contact]));
    for (let n = 50; n <= 108; n++) {
        const contact = index.get('reader-' + n);
        rows.push(row(contact, n < 91 ? { phone: '03-0000-0000', department: '調達部' } : {}));
    }
    for (const id of ['ito', 'nakamura', 'reader-9']) rows.push(row(index.get(id), { phone: '03-0000-0000' }));
    rows.splice(10, 0, row(index.get('yamada')));
    // The first 山田 row is one of the unchanged entries.
    rows.splice(rows.findIndex(item => item[4] === index.get('reader-108').email), 1);
    for (const [line, sample] of [
        [27, ['松本運輸株式会社', '', '', '松本 剛', 'matsumoto@matsumoto-unyu']],
        [64, ['株式会社井上製作所', '', '', '井上 香織', '']],
        [118, ['木村工業株式会社', '', '', '木村 浩', 'kimura＠kimura-kogyo.example']],
        [203, row(index.get('yamada'))],
        [259, ['見本製作所', '', '', '森 健太', 'mori contacts.example']],
        [312, ['見本販売', '', '', '斎藤 梨香', '']],
    ]) rows.splice(line - 2, 0, sample);
    return rows;
}

function analyze(draft) {
    const roster = new Map(state.contacts.map(contact => [contact.email.toLowerCase(), contact]));
    const seen = new Map();
    const result = { added: [], updated: [], unchanged: [], rejected: [], excluded: [] };
    sampleRows().forEach((row, index) => {
        const line = index + 2;
        const values = Object.fromEntries(draft.mapping.map((key, column) => [key, row[column] || '']));
        const email = (values.email || '').trim().toLowerCase();
        let error = '';
        if (!email) error = 'メールアドレスがありません';
        else if (email.includes('＠')) error = '「＠」が全角です';
        else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) error = 'メールアドレスの形が正しくありません';
        else if (seen.has(email)) error = 'このファイルの' + seen.get(email) + '行目と同じアドレスです';
        if (error) {
            result.rejected.push({ line, name: row[3], company: row[0], email, error });
            return;
        }
        seen.set(email, line);
        const existing = roster.get(email);
        const updated = existing ? structuredClone(existing) : { ...emptyContact(), email, owner: '', origin: '', acquired: '' };
        if (values.fullName) {
            const [surname, ...firstNames] = values.fullName.trim().split(/\s+/);
            values.last = surname;
            values.first = firstNames.join(' ');
        }
        for (const key of ['company', 'department', 'position', 'last', 'first', 'phone', 'address', 'memo', 'acquired']) {
            if (values[key] && (!updated[key] || draft.duplicate === 'overwrite')) updated[key] = values[key];
        }
        for (const field of state.fields) {
            const value = values['field-' + field.id];
            if (value && (!updated.fields[field.id] || draft.duplicate === 'overwrite')) updated.fields[field.id] = value;
        }
        if (!updated.origin) {
            updated.origin = draft.origin;
            updated.originDetail = draft.detail;
        }
        if (!updated.owner) updated.owner = draft.owner;
        if (!updated.acquired) updated.acquired = '2026-12-08';
        if (draft.tag && !updated.tags.includes(draft.tag)) updated.tags.push(draft.tag);

        if (state.suppressed?.[email]) updated.status = state.suppressed[email];
        if (updated.status !== 'active') result.excluded.push(updated);
        else if (!existing) result.added.push(updated);
        else if (JSON.stringify(updated) !== JSON.stringify(existing)) result.updated.push(updated);
        else result.unchanged.push(updated);
    });
    return result;
}

function mapScreen() {
    const draft = state.importDraft || defaultDraft();
    const tableFields = $$('table select');
    const statusNote = action('review-import').parentElement.previousElementSibling;
    const [preset, origin, owner] = $$('select').filter(node => !tableFields.includes(node) && node.id !== 'role-switch');
    const [place, tag] = $$('input[type=text]');
    const dup = $$('input[name=dup]');

    options(preset, [['auto', '自動で判定'], ['last', '前回の産業展と同じ'], ['business', '名刺アプリの型を選ぶ']], draft.preset);
    options(origin, [['', '入手経路を選んでください'], ...origins], draft.origin);
    options(owner, [[employees[0], employees[0] + '（自分）'], ...employees.slice(1), ['', '付けない']], draft.owner);
    place.value = draft.detail;
    tag.value = draft.tag;
    dup[draft.duplicate === 'overwrite' ? 1 : 0].checked = true;
    const choices = [...mappings, ['last', '姓'], ['first', '名'], ['memo', 'メモに入れる'],
        ...state.fields.map(field => ['field-' + field.id, '足した項目「' + field.name + '」に入れる'])];

    function refresh() {
        const remaining = draft.mapping.filter(key => !key).length;
        statusNote.textContent = remaining
            ? 'あと' + remaining + '列、あてはめ先を選ぶと進めます。'
            : 'あてはめ先を確認して、次に進んでください。';
        for (const [index, field] of tableFields.entries()) {
            options(field, [choices.find(([key]) => key === draft.mapping[index]) || mappings[index],
                ...choices.filter(([key]) => key !== draft.mapping[index])], draft.mapping[index]);
            const marker = $('.p', field.closest('tr'));
            marker.textContent = !field.value ? '要確認' : field.value === 'ignore' ? '対象外' :
                field.value === mappings[index][0] ? '自動' : '手動';
            marker.className = 'p ' + (!field.value ? 'py' : field.value === 'ignore' ? 'pn' : 'pg');
        }
    }

    function keep() {
        draft.preset = preset.value;
        draft.origin = origin.value;
        draft.detail = place.value.trim();
        draft.tag = tag.value.trim();
        draft.owner = owner.value;
        draft.duplicate = dup[1].checked ? 'overwrite' : 'fill';
        draft.ready = false;
        draft.committed = false;
        state.importDraft = draft;
    }
    preset.onchange = () => {
        if (preset.value === 'last' && state.previousMapping) draft.mapping = [...state.previousMapping];
        else draft.mapping = mappings.map(([key]) => key);
        if (preset.value === 'business') draft.mapping[7] = state.fields.some(field => field.id === 'product') ? 'field-product' : 'ignore';
        keep();
        if (save()) refresh();
    };
    for (const [index, field] of tableFields.entries()) field.onchange = () => {
        draft.mapping[index] = field.value;
        keep();
        if (save()) refresh();
        field.focus();
    };
    [origin, owner, place, tag, ...dup].forEach(control => {
        control.disabled = !canEdit();
        control.onchange = () => { keep(); save(); };
    });
    for (const control of [...tableFields, preset]) control.disabled = !canEdit();

    on('pick-csv', () => promptFor('見本のCSVを選ぶ', [], () => {
        status(fileName + 'を選びました。');
    }, { intro: fileName + '（380行）の見本を使います。お使いの端末のファイルは読み込みません。', confirm: 'このCSVを選ぶ' }));
    on('leave-import', () => go('/contacts'), () => true);
    on('review-import', () => {
        keep();
        if (draft.mapping.includes('')) return status('あてはめ先を選ぶか、「取り込まない」を選んでください。');
        if (!draft.mapping.includes('email')) return status('1つの列をメールアドレスにあてはめてください。');
        const targets = draft.mapping.filter(key => key !== 'ignore');
        if (new Set(targets).size !== targets.length) return status('同じ名簿の項目に複数の列があてはまっています。');
        if (!draft.origin) {
            origin.focus();
            return status('入手経路を選んでください。');
        }
        if (draft.origin === 'その他' && !draft.detail) {
            place.focus();
            return status('「どこで」に入手経路の詳細を入力してください。');
        }
        draft.ready = true;
        if (save()) go('/import/confirm');
    });
    refresh();
}

function errorCsv(errors) {
    csv('見本_CSV取り込みエラー.csv', [
        ['行', '氏名', '会社名', 'メールアドレス', '理由'],
        ...errors.map(item => [item.line, item.name, item.company, item.email, item.error]),
    ]);
}

function confirmScreen() {
    const transient = !state.importDraft?.ready;
    const draft = transient ? { ...defaultDraft(), ready: true } : state.importDraft;
    if (transient) draft.mapping[7] = 'ignore';
    const choice = $('#confirm-duplicate');
    const [origin, tag, owner] = $$('dd');
    choice.value = draft.duplicate;
    origin.textContent = draft.origin + (draft.detail ? '（' + draft.detail + '）' : '');
    $('.p', tag).textContent = draft.tag || '付けない';
    owner.textContent = draft.owner || '付けない';
    const cards = $$('#screen-content > section:first-of-type .n');
    const table = $('table');
    const sample = table.tBodies[0].rows[0].cloneNode(true);
    const errorHeading = table.closest('section').querySelector('h2');
    const remaining = $('p:last-child', table.closest('section'));
    let summary;

    function render() {
        summary = analyze(draft);
        const figures = [summary.added.length, summary.updated.length, summary.unchanged.length, summary.rejected.length, summary.excluded.length];
        cards.forEach((card, index) => { card.firstChild.textContent = num(figures[index]); });
        action('commit-import').textContent = num(figures[0] + figures[1]) + '人を取り込む';
        errorHeading.textContent = 'エラーの' + figures[3] + '行（この行は取り込まれません）';
        remaining.textContent = figures[3] > 4
            ? 'ほか' + (figures[3] - 4) + '行。すべての行は「エラーの行をCSVで受け取る」で確認できます。'
            : figures[3] ? '' : 'エラーはありません。';
        table.tBodies[0].replaceChildren(...summary.rejected.slice(0, 4).map(error => {
            const row = sample.cloneNode(true);
            row.cells[0].textContent = error.line;
            $('strong', row.cells[1]).textContent = error.name;
            $('div', row.cells[1]).textContent = error.company;
            row.cells[2].textContent = error.email || '（空欄）';
            row.cells[3].textContent = error.error;
            return row;
        }));
        const exclusion = $$('section.c h2').find(node => node.textContent.includes('送らない人'));
        exclusion.textContent = '送らない人が' + figures[4] + '人含まれています';
        $('p', exclusion.parentElement).textContent = figures[4]
            ? '配信対象外の方は、名簿の情報が更新されてもメールは送られません。'
            : '配信対象外の方は含まれていません。';
    }

    choice.disabled = !canEdit();
    choice.onchange = () => { draft.duplicate = choice.value; render(); };
    on('import-errors', () => errorCsv(summary.rejected), () => true);
    on('commit-import', () => {
        if (!draft.origin) return status('入手経路を選んでから取り込んでください。');
        if (!transient && draft.committed) return go('/import/done');
        const additions = [];
        const updates = new Map([...summary.updated, ...summary.excluded].map(entry => [entry.email, entry]));
        state.contacts = state.contacts.map(entry => updates.get(entry.email) || entry);
        for (const entry of summary.added) {
            entry.id = 'import-' + crypto.randomUUID();
            entry.imported = true;
            entry.registeredAt = now();
            additions.push(entry.id);
        }
        state.contacts.push(...summary.added);
        if (draft.tag && !state.tags.includes(draft.tag)) state.tags.push(draft.tag);
        state.previousMapping = [...draft.mapping];
        state.importBatch = {
            when: now(), additions, updates: summary.updated.length, excluded: summary.excluded.length,
            unchanged: summary.unchanged.length, errors: summary.rejected, tag: draft.tag, undone: false,
        };
        draft.committed = true;
        state.importDraft = draft;
        if (save()) go('/import/done');
    });
    render();
}

function doneScreen() {
    const batch = state.importBatch;
    const heading = $('#screen-content > section h2');
    const summary = $('p', heading.parentElement);
    const undo = action('undo-import');
    const error = action('import-errors');
    function render() {
        if (!batch) {
            heading.textContent = 'CSVの取り込み結果の見本';
            summary.textContent = '実際の動きを試すには、見本のCSVを選んで取り込んでください。';
            undo.disabled = true;
            return;
        }
        heading.textContent = batch.undone ? '新しく入った人の取り込みを取り消しました' :
            num(batch.additions.length + batch.updates) + '人を名簿に取り込みました';
        summary.textContent = '新しく入った人 ' + num(batch.additions.length) + '人・情報を足した人 ' + num(batch.updates) +
            '人。' + (batch.tag ? 'タグ「' + batch.tag + '」が付きました。' : '');
        const caption = $('.m', undo.parentElement);
        caption.textContent = batch.undone ? '更新した既存の人は名簿に残っています。' :
            formatDate(batch.when + 7 * day, { month: 'long', day: 'numeric' }) + 'まで。新しく入った' +
            num(batch.additions.length) + '人が名簿から消えます。';
        undo.disabled = !canEdit() || batch.undone || !batch.additions.length || now() > batch.when + 7 * day;
        $('strong', error.parentElement).textContent = 'エラー ' + num(batch.errors.length) + '行';
        $('strong', error.parentElement.nextElementSibling).textContent = '変更なし ' + num(batch.unchanged) + '人';
    }
    on('import-errors', () => errorCsv(batch?.errors || analyze(defaultDraft()).rejected), () => true);
    on('undo-import', () => promptFor('この取り込みを取り消しますか？', [], () => {
        if (batch.undone || now() > batch.when + 7 * day) return '取り消せる期間が終了しています。';
        const added = new Set(batch.additions);
        state.contacts = state.contacts.filter(contact => !added.has(contact.id));
        batch.undone = true;
        if (save()) render();
    }, { intro: '今回新しく入った人だけを名簿から削除します。既存の人への更新は残ります。', confirm: '取り消す' }));
    on('repeat-import', () => {
        state.importDraft = { ...defaultDraft(), mapping: state.previousMapping || defaultDraft().mapping, preset: 'last' };
        if (save()) go('/import');
    });
    on('compose-for-import', () => {
        const tag = batch?.tag || defaultDraft().tag;
        const audience = { ...defaultAudience(), conditions: tag ? [{ field: 'tag', test: 'is', value: tag }] : [] };
        const mail = emptyMail('mail-' + crypto.randomUUID(), 'rich', { audience });
        state.mails.unshift(mail);
        if (save()) go(mailPath(mail));
    });
    render();
}

export const importScreens = { ImportMap: mapScreen, ImportConfirm: confirmScreen, ImportDone: doneScreen };
