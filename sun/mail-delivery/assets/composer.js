import { articles, defaultAudience, emptyMail, pdfs } from './data.js';
import {
    $, $$, action, button, canEdit, content, el, go, jst, label, link, mailPath, now, on, options,
    pressed, promptFor, query, pageUrl, save, screen, state, status,
} from './ui.js';

export const editable = mail => canEdit() && ['draft', 'scheduled'].includes(mail.status) &&
    (mail.status !== 'scheduled' || jst(mail.scheduled) - now() >= 5 * 60000);
export const getMail = (fallback = 'year-end') => state.mails.find(mail => mail.id === (query.get('id') || state.selectedMail || fallback));

const blockNames = {
    heading: '見出し', body: '文章', image: '画像', link: 'ボタン', line: '区切り線', spacer: '余白', columns: '2列',
};
const sampleImages = [
    ['catalog', 'カタログ表紙の見本'], ['exhibition', '展示会の案内画像の見本'],
];

export function lockedFooter(container) {
    container.dataset.lockedFooter = '';
    const marker = container.firstElementChild;
    const unsubscribe = link('配信停止はこちら', '/r/unsubscribe');
    unsubscribe.style.color = state.sender.color;
    unsubscribe.style.textDecoration = 'underline';
    const sender = state.sender;
    container.replaceChildren(
        ...(marker?.tagName === 'DIV' ? [marker] : []),
        label(sender.company + '　〒' + sender.zip + ' ' + sender.address), el('br'),
        label('お問い合わせ：' + [sender.phone, sender.email].filter(Boolean).join(' ／ ')), el('br'),
        label(sender.purpose), el('br'), unsubscribe,
    );
}

function insertDraft(kind, extra) {
    if (!canEdit()) return null;
    const draft = emptyMail('mail-' + crypto.randomUUID(), kind, extra);
    state.mails.unshift(draft);
    state.selectedMail = draft.id;
    return save() ? draft : null;
}

export function articleDialog(use) {
    promptFor('サイトの記事からメールを作る', [
        { name: 'article', text: '公開済みの記事（見本）', choices: articles.map(([title], index) => [String(index), title]) },
    ], ({ article }) => {
        const [subject, text] = articles[Number(article)];
        use(subject, [
            { type: 'heading', text: subject }, { type: 'image', text: sampleImages[1][1], image: 'exhibition' },
            { type: 'body', text }, { type: 'link', text: '続きを読む' },
        ]);
    }, { confirm: '下書きに入れる', intro: '見本の記事を選ぶと、題名と内容が下書きに入ります。' });
}

export function articleDraft() {
    articleDialog((subject, blocks) => {
        const mail = insertDraft('rich', { subject, blocks });
        if (mail) go(mailPath(mail));
    });
}

function createOrOpen(kind) {
    const originalId = query.get('duplicate');
    if (originalId) {
        const original = state.mails.find(mail => mail.id === originalId);
        if (!original || !canEdit()) return null;
        const copy = insertDraft(kind, {
            subject: original.subject + '（' + (query.has('resend') ? '再送' : '複製') + '）',
            body: original.body, blocks: structuredClone(original.blocks), pdfs: structuredClone(original.pdfs),
            audience: query.has('resend') ? {
                ...defaultAudience(), conditions: [{ field: 'reaction', test: 'is', value: 'まだ送っていません' }],
            } : structuredClone(original.audience),
        });
        if (copy) location.replace(pageUrl(mailPath(copy)));
        return copy;
    }
    if (query.get('create') === '1' && canEdit()) {
        const draft = insertDraft(kind);
        if (draft) location.replace(pageUrl(mailPath(draft)));
        return draft;
    }
    return query.has('id') ? getMail() :
        state.mails.find(mail => mail.id === (kind === 'text' ? 'price-draft' : 'year-end'));
}

export function testMail(mail, update) {
    if (!mail.subject.trim()) return status('テスト送信の前に件名を入力してください。');
    promptFor('自分にテスト送信', [
        { name: 'email', text: '見本の送信先', type: 'email', value: 'sato@sample-kogyo.example' },
    ], () => {
        mail.tested = true;
        if (save()) {
            status('テスト送信の見本を完了しました。実際のメールは送信されません。');
            update?.();
        }
    }, { confirm: 'テスト送信を試す' });
}

function editBlock(mail, type, index, render) {
    const original = mail.blocks[index];
    const storeBlock = next => {
        if (index === undefined) mail.blocks.push(next);
        else mail.blocks.splice(index, 1, next);
        if (save()) render();
    };
    if (type === 'line' || type === 'spacer') return storeBlock({ type });
    const editableText = ['body', 'columns'].includes(type) ? 'textarea' : 'text';
    const editFields = [{ name: 'text', text: type === 'image' ? '代替テキスト' : blockNames[type],
        value: original?.text || '', type: editableText }];
    if (['image', 'columns'].includes(type)) {
        editFields.unshift({ name: 'image', text: '見本の画像', choices: sampleImages, value: original?.image || 'catalog' });
    }
    promptFor(blockNames[type] + (original ? 'を編集する' : 'を足す'), editFields, values => {
        if (!values.text.trim()) return '文字を入力してください。';
        storeBlock({ type, text: values.text.trim(), image: values.image });
    }, { confirm: original ? '変更を保存' : '部品を足す' });
}

function manageBlocks(mail, render) {
    function show(focus = 0) {
        const items = mail.blocks.map((block, index) => {
            const row = el('li', { className: 'md-edit-row' }, blockNames[block.type] || 'PDF');
            const tools = el('div', { className: 'md-block-tools' });
            const commands = [
                ['上へ', index > 0, () => {
                    [mail.blocks[index - 1], mail.blocks[index]] = [mail.blocks[index], mail.blocks[index - 1]];
                    return index - 1;
                }],
                ['下へ', index < mail.blocks.length - 1, () => {
                    [mail.blocks[index + 1], mail.blocks[index]] = [mail.blocks[index], mail.blocks[index + 1]];
                    return index + 1;
                }],
                ['複製', block.type !== 'pdf', () => { mail.blocks.splice(index + 1, 0, { ...block }); return index + 1; }],
                ['削除', block.type !== 'pdf', () => { mail.blocks.splice(index, 1); return Math.max(0, index - 1); }],
            ];
            if (['heading', 'body', 'image', 'link', 'columns'].includes(block.type)) {
                const edit = button('編集');
                edit.onclick = () => editBlock(mail, block.type, index, render);
                tools.append(edit);
            }
            for (const [name, allowed, mutate] of commands) {
                const control = button(name);
                control.disabled = !allowed;
                control.onclick = () => {
                    const next = mutate();
                    if (save()) { render(); show(next); }
                };
                tools.append(control);
            }
            row.append(tools);
            return row;
        });
        const list = el('ol', { className: 'md-edit-list' }, ...items);
        promptFor('部品の編集・並べ替え', [], null, {
            intro: items.length ? '本文の部品を移動・編集できます。末尾の必須情報は固定です。' : '本文の部品を足すとここに並びます。',
            children: [list],
        });
        $('button:not([disabled])', items[focus] || list)?.focus();
    }
    show();
}

function pdfChoices(mail, index, update) {
    const previous = mail.pdfs[index];
    promptFor(previous ? 'PDFの見本を替える' : 'PDFを足す', [
        { name: 'file', text: '見本のファイル', choices: pdfs.map((pdf, i) => [String(i), pdf.file + '（' + pdf.size + 'MB）']) },
        { name: 'delivery', text: '送り方', choices: [['link', 'ボタン・リンクで開く（標準）'], ['attachment', 'メールに直接付ける']],
            value: previous?.delivery || 'link' },
    ], ({ file, delivery }) => {
        const sample = { ...pdfs[Number(file)], delivery, days: previous?.days || '90' };
        const error = pdfError(mail, sample, index);
        if (error) return error;
        if (previous) mail.pdfs[index] = sample;
        else mail.pdfs.push(sample);
        if (mail.kind === 'rich' && !mail.blocks.some(block => block.type === 'pdf')) mail.blocks.push({ type: 'pdf' });
        if (save()) update(previous ? index : mail.pdfs.length - 1);
    }, { confirm: previous ? 'ファイルを替える' : 'PDFを足す',
        intro: '直接添付は合計2MB・3個まで。ボタン・リンクは1個20MB・5個までです。' });
}

function pdfError(mail, sample, index) {
    const others = mail.pdfs.filter((pdf, i) => i !== index && pdf.delivery === sample.delivery);
    if (sample.delivery === 'link') {
        return others.length >= 5 || sample.size > 20 ? 'ボタン方式は1個20MB・5個までです。' : '';
    }
    return others.length >= 3 || others.reduce((sum, pdf) => sum + pdf.size, sample.size) > 2.00001
        ? '直接添付は合計2MB・3個までです。ボタン・リンク方式を選べます。' : '';
}

export function composeScreen() {
    const kind = screen === 'ComposeText' ? 'text' : 'rich';
    const mail = createOrOpen(kind);
    if (!mail || mail.kind !== kind) {
        $('h1').textContent = 'このメールはここから編集できません';
        $$('#screen-content > :is(section, div, ol)').forEach(node => { node.hidden = true; });
        $$('header button').forEach(node => { node.hidden = true; });
        $('header p').replaceChildren(link('メール一覧へ戻る', '/mails'));
        return;
    }
    const allowed = () => editable(mail);
    const subject = $('input[type=text]', content);
    const body = $('textarea', content);
    const info = $('header p');
    subject.value = mail.subject;
    subject.disabled = !allowed();
    subject.maxLength = 180;
    if (body) { body.value = mail.body; body.disabled = !allowed(); body.maxLength = 5000; }
    if (!allowed()) info.textContent = 'このメールの内容を確認できます。';
    const saveEditor = () => {
        if (save()) info.textContent = '下書きの変更をこのタブに保存しました。';
    };
    subject.oninput = () => { mail.subject = subject.value; saveEditor(); };
    if (body) body.oninput = () => { mail.body = body.value; saveEditor(); };
    on('choose-audience', () => {
        if (!mail.subject.trim()) { subject.focus(); return status('件名を入力してください。'); }
        state.selectedMail = mail.id;
        if (save()) go('/mails/audience?id=' + encodeURIComponent(mail.id));
    }, allowed);
    on('test-mail', () => testMail(mail), allowed);
    const pdfPane = action(kind === 'rich' ? 'replace-pdf' : 'remove-pdf').closest('section');
    const pdfLabel = kind === 'rich' ? $('input[type=text]', pdfPane) : null;
    const choices = $$('input[type=radio]', pdfPane);
    const duration = $('select', pdfPane);
    const fileRow = action(kind === 'rich' ? 'replace-pdf' : 'remove-pdf').parentElement;
    const fileName = $('strong', fileRow);
    const size = $('.m', fileRow);
    const pdfSelect = el('select', { className: 'f' });
    pdfSelect.setAttribute('aria-label', '編集するPDF');
    fileRow.before(pdfSelect);
    const remove = kind === 'rich' ? button('外す') : action('remove-pdf');
    if (kind === 'rich') fileRow.append(remove);
    const durationChoices = [['90', '送信から90日間'], ['30', '送信から30日間'], ['never', '期限なし']];
    let pdfIndex = 0;
    let renderBody = () => {};
    let device = 'desktop';

    function renderPdfs() {
        const pdf = mail.pdfs[pdfIndex];
        fileRow.hidden = !pdf;
        $('fieldset', pdfPane).hidden = !pdf;
        if (pdfLabel) pdfLabel.parentElement.hidden = !pdf;
        if (duration) duration.parentElement.hidden = !pdf || pdf.delivery !== 'link';
        pdfSelect.hidden = mail.pdfs.length < 2;
        if (pdfSelect.hidden === false) options(pdfSelect, mail.pdfs.map((item, index) => [String(index), item.title]), String(pdfIndex));
        if (pdf) {
            fileName.textContent = pdf.file;
            size.textContent = pdf.size + 'MB・' + pdf.pages + 'ページ';
            if (pdfLabel && document.activeElement !== pdfLabel) pdfLabel.value = pdf.title;
            const attachmentError = pdfError(mail, { ...pdf, delivery: 'attachment' }, pdfIndex);
            choices[0].checked = pdf.delivery === 'link';
            choices[1].checked = pdf.delivery === 'attachment';
            choices[0].disabled = !allowed() || !!pdfError(mail, { ...pdf, delivery: 'link' }, pdfIndex);
            choices[1].disabled = !allowed() || !!attachmentError;
            $('.m', choices[1].parentElement).textContent = attachmentError ||
                '合計2MB・3個まで。誰が開いたかは分かりません。';
            for (const choice of choices) choice.parentElement.classList.toggle('md-option-selected', choice.checked);
            if (duration) options(duration, durationChoices, pdf.days);
        }
        renderBody();
    }

    function choosePdf(index) {
        pdfIndex = index;
        renderPdfs();
    }
    pdfSelect.onchange = () => choosePdf(Number(pdfSelect.value));
    for (const [index, choice] of choices.entries()) choice.onchange = () => {
        const pdf = mail.pdfs[pdfIndex];
        const next = { ...pdf, delivery: index ? 'attachment' : 'link' };
        const error = pdfError(mail, next, pdfIndex);
        if (error) return status(error);
        mail.pdfs[pdfIndex] = next;
        if (save()) renderPdfs();
    };
    if (duration) {
        duration.disabled = !allowed();
        duration.onchange = () => { mail.pdfs[pdfIndex].days = duration.value; save(); };
    } else {
        const textDuration = el('select', { className: 'f' });
        textDuration.setAttribute('aria-label', 'PDFを開ける期間');
        const durationRow = el('label', { className: 'md-field' }, '開ける期間', textDuration);
        $('fieldset', pdfPane).after(durationRow);
        const originalRender = renderBody;
        renderBody = () => {
            originalRender();
            const pdf = mail.pdfs[pdfIndex];
            durationRow.hidden = pdf?.delivery !== 'link';
            if (!durationRow.hidden) options(textDuration, durationChoices, pdf.days);
            textDuration.disabled = !allowed();
        };
        textDuration.onchange = () => { mail.pdfs[pdfIndex].days = textDuration.value; save(); };
    }
    if (pdfLabel) {
        pdfLabel.disabled = !allowed();
        pdfLabel.maxLength = 180;
        pdfLabel.oninput = () => {
            mail.pdfs[pdfIndex].title = pdfLabel.value.trim() || mail.pdfs[pdfIndex].file;
            if (save()) renderBody();
        };
        on('replace-pdf', () => pdfChoices(mail, pdfIndex, choosePdf), allowed);
    }
    remove.disabled = !allowed();
    remove.onclick = () => {
        mail.pdfs.splice(pdfIndex, 1);
        if (!mail.pdfs.length) mail.blocks = mail.blocks.filter(block => block.type !== 'pdf');
        if (save()) choosePdf(Math.max(0, pdfIndex - 1));
    };
    on('add-pdf', () => pdfChoices(mail, undefined, choosePdf), allowed);

    if (kind === 'rich') {
        const preview = $('.c > div', action('device:desktop').closest('section'));
        const [brand, salutations, head, para, , samplePdf, , footer] = preview.children;
        samplePdf.classList.add('md-preview-pdf');
        brand.textContent = state.sender.company;
        brand.style.color = state.sender.color;
        brand.style.borderColor = state.sender.color;
        lockedFooter(footer);
        renderBody = () => {
            const blockElements = mail.blocks.flatMap((block, index) => {
                if (block.type === 'pdf') return mail.pdfs.map((pdf, fileIndex) => {
                    const row = samplePdf.cloneNode(true);
                    $('strong', row).textContent = pdf.title;
                    $('.m', row).textContent = 'PDF・' + pdf.size + 'MB' + (pdf.delivery === 'attachment' ? '・直接添付' : '');
                    const pdfLink = $('a', row);
                    pdfLink.href = pageUrl('/r/pdf?draft=' + encodeURIComponent(mail.id) + '&file=' + fileIndex);
                    pdfLink.parentElement.hidden = pdf.delivery === 'attachment';
                    return row;
                });
                if (block.type === 'line') return [el('hr', { className: 'md-added-block' })];
                if (block.type === 'spacer') return [el('div', { className: 'md-spacer' })];
                const node = (block.type === 'heading' ? head : para).cloneNode(false);
                node.classList.add('md-rich-block');
                if (['image', 'columns'].includes(block.type)) {
                    const image = el('span', {
                        className: 'md-sample-image md-sample-image-' + (block.image === 'exhibition' ? 'exhibition' : 'catalog'),
                        textContent: block.type === 'columns' ? sampleImages.find(([key]) => key === block.image)?.[1] : block.text,
                    });
                    image.setAttribute('role', 'img');
                    image.setAttribute('aria-label', image.textContent);
                    if (block.type === 'columns') node.classList.add('md-two-column-block');
                    node.replaceChildren(image, ...(block.type === 'columns' ? [el('span', { textContent: block.text })] : []));
                } else if (block.type === 'link') {
                    const control = button(block.text, 'bs');
                    control.onclick = () => promptFor('ボタンの見本', [], null, { intro: '見本の案内ボタンです。リンク先への通信は行いません。' });
                    node.append(control);
                } else {
                    const control = button(block.text, 'md-block-text');
                    control.setAttribute('aria-label', blockNames[block.type] + 'を編集：' + block.text.slice(0, 45));
                    if (allowed()) control.onclick = () => editBlock(mail, block.type, index, renderBody);
                    else control.disabled = true;
                    node.append(control);
                }
                return [node];
            });
            preview.replaceChildren(brand, salutations, ...blockElements, footer);
            preview.style.maxWidth = device === 'phone' ? '350px' : '560px';
            preview.classList.toggle('md-phone-preview', device === 'phone');
        };
        const tools = action('add-pdf').closest('section');
        for (const type of ['spacer', 'columns']) {
            const control = button(blockNames[type]);
            control.disabled = !allowed();
            control.onclick = () => editBlock(mail, type, undefined, renderBody);
            tools.lastElementChild.before(control);
        }
        const reorder = button('部品の編集・並べ替え');
        reorder.disabled = !allowed();
        reorder.onclick = () => manageBlocks(mail, renderBody);
        tools.append(reorder);
        for (const type of ['heading', 'body', 'image', 'link', 'line']) {
            on('block:' + type, () => editBlock(mail, type, undefined, renderBody), allowed);
        }
        on('use-article', () => articleDialog((title, blocks) => {
            if (!mail.subject.trim()) { mail.subject = title; subject.value = title; }
            mail.blocks.push(...blocks);
            if (save()) renderBody();
        }), allowed);
        const deviceButtons = [action('device:desktop'), action('device:phone')];
        for (const [index, entry] of deviceButtons.entries()) {
            entry.onclick = () => { device = index ? 'phone' : 'desktop'; pressed(deviceButtons, entry); renderBody(); };
        }
        pressed(deviceButtons, deviceButtons[0]);
    } else {
        lockedFooter(body.parentElement.nextElementSibling);
        on('convert-mail', () => promptFor('画像やボタンつきで作り直しますか？', [], () => {
            const next = insertDraft('rich', { subject: mail.subject, blocks: [{ type: 'body', text: mail.body }],
                pdfs: structuredClone(mail.pdfs), audience: structuredClone(mail.audience) });
            if (next) {
                if (next.pdfs.length) next.blocks.push({ type: 'pdf' });
                if (save()) go(mailPath(next));
            }
        }, { intro: '元の文字だけの下書きを残し、新しい下書きを作ります。', confirm: '新しい下書きを作る' }), allowed);
    }
    for (const control of $$('[data-action^="merge:"]')) {
        on(control.dataset.action, () => {
            const marker = '｛' + control.dataset.action.split(':')[1] + '｝';
            if (body) {
                body.setRangeText(marker, body.selectionStart, body.selectionEnd, 'end');
                mail.body = body.value;
                body.focus();
                saveEditor();
            } else {
                const textBlock = mail.blocks.find(block => block.type === 'body');
                if (textBlock) textBlock.text += marker;
                else mail.blocks.push({ type: 'body', text: marker });
                if (save()) renderBody();
            }
        }, allowed);
    }
    renderPdfs();
}
