import { articles, defaultAudience, emptyMail, pdfs } from './data.js';
import { blockNames, createCanvas, draftHistory, newBlock, normalizeRichBlocks } from './composer-canvas.js';
import {
    $, $$, action, button, canEdit, content, el, go, jst, label, link, mailPath, now, on, options,
    pressed, promptFor, query, pageUrl, save, screen, state, status,
} from './ui.js';

export const editable = mail => canEdit() && ['draft', 'scheduled'].includes(mail.status) &&
    (mail.status !== 'scheduled' || jst(mail.scheduled) - now() >= 5 * 60000);
export const getMail = (fallback = 'year-end') => state.mails.find(mail => mail.id === (query.get('id') || state.selectedMail || fallback));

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

function editTextBlock(type, original, apply) {
    const field = {
        name: 'text', text: type === 'image' ? '代替テキスト' : blockNames[type],
        value: original?.text || '', type: ['body', 'columns'].includes(type) ? 'textarea' : 'text',
    };
    const fields = [field];
    if (['image', 'columns'].includes(type)) {
        fields.unshift({ name: 'image', text: '見本の画像', choices: sampleImages, value: original?.image || 'catalog' });
    }
    if (type === 'link') {
        fields.push({ name: 'url', text: 'リンク先URL（見本）', value: original?.url || '', required: false });
    }
    promptFor(blockNames[type] + (original ? 'を編集する' : 'を足す'), fields, values => {
        if (!values.text.trim()) return '文字を入力してください。';
        if (values.url && !/^https?:\/\/[^\s]+$/i.test(values.url.trim())) {
            return 'リンク先は https:// または http:// で始まるURLを入力してください。';
        }
        const next = { ...values, text: values.text.trim() };
        if (values.url) next.url = values.url.trim();
        if (!apply(next)) return '変更を保存できませんでした。';
    }, { confirm: original ? '変更を保存' : '部品を足す' });
}

function pdfChoices(mail, index, apply) {
    const previous = mail.pdfs[index];
    promptFor(previous ? 'PDFの見本を替える' : 'PDFを足す', [
        { name: 'file', text: '見本のファイル', choices: pdfs.map((pdf, i) => [String(i), pdf.file + '（' + pdf.size + 'MB）']) },
        { name: 'delivery', text: '送り方', choices: [['link', 'ボタン・リンクで開く（標準）'], ['attachment', 'メールに直接付ける']],
            value: previous?.delivery || 'link' },
    ], ({ file, delivery }) => {
        const sample = { ...pdfs[Number(file)], delivery, days: previous?.days || '90' };
        const error = pdfError(mail, sample, index);
        if (error) return error;
        if (!apply(sample)) return '変更を保存できませんでした。';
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
        if (!save()) return false;
        info.textContent = '下書きの変更をこのタブに保存しました。';
        return true;
    };
    let canvas;
    if (kind === 'rich') normalizeRichBlocks(mail);
    const undo = action('undo-draft');
    const redo = action('redo-draft');
    const history = kind === 'rich' ? draftHistory(mail, {
        allowed, persist: saveEditor,
        notify(redraw) {
            syncHistoryButtons();
            if (document.activeElement !== subject) subject.value = mail.subject;
            if (redraw) renderPdfs();
        },
    }) : null;
    function syncHistoryButtons() {
        if (!history) return;
        undo.disabled = !allowed() || !history.canUndo();
        redo.disabled = !allowed() || !history.canRedo();
    }
    if (history) {
        undo.onclick = history.undo;
        redo.onclick = history.redo;
        syncHistoryButtons();
    }
    const change = (update, options) => {
        if (history) return history.change(update, options);
        if (!allowed()) return false;
        update();
        if (!saveEditor()) return false;
        if (options?.render !== false) renderPdfs();
        return true;
    };
    subject.oninput = () => change(() => { mail.subject = subject.value; }, { group: subject, render: false });
    subject.onblur = () => history?.endGroup();
    if (body) body.oninput = () => { mail.body = body.value; saveEditor(); };
    on('choose-audience', () => {
        if (!mail.subject.trim()) { subject.focus(); return status('件名を入力してください。'); }
        state.selectedMail = mail.id;
        if (save()) go('/mails/audience?id=' + encodeURIComponent(mail.id));
    }, allowed);
    on('test-mail', () => testMail(mail), allowed);
    const pdfPane = action(kind === 'rich' ? 'replace-pdf' : 'remove-pdf').closest('section');
    const emptyPdfs = $('.md-canvas-empty-pdfs', pdfPane);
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

    function renderPdfs(redraw = true) {
        pdfIndex = Math.max(0, Math.min(pdfIndex, mail.pdfs.length - 1));
        const pdf = mail.pdfs[pdfIndex];
        if (emptyPdfs) emptyPdfs.hidden = !!pdf;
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
        if (redraw) renderBody();
    }

    function choosePdf(index) {
        pdfIndex = index;
        if (canvas) {
            const block = mail.blocks.find(block => block.pdfId === mail.pdfs[index]?.id);
            if (block) canvas.select(block.id, false);
        }
        renderPdfs(false);
    }
    pdfSelect.onchange = () => choosePdf(Number(pdfSelect.value));
    for (const [index, choice] of choices.entries()) choice.onchange = () => {
        const pdf = mail.pdfs[pdfIndex];
        const next = { ...pdf, delivery: index ? 'attachment' : 'link' };
        const error = pdfError(mail, next, pdfIndex);
        if (error) return status(error);
        change(() => { mail.pdfs[pdfIndex] = next; });
    };
    if (duration) {
        duration.disabled = !allowed();
        duration.onchange = () => change(() => { mail.pdfs[pdfIndex].days = duration.value; });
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
        textDuration.onchange = () => change(() => { mail.pdfs[pdfIndex].days = textDuration.value; }, { render: false });
    }
    if (pdfLabel) {
        pdfLabel.disabled = !allowed();
        pdfLabel.maxLength = 180;
        pdfLabel.oninput = () => change(() => {
            mail.pdfs[pdfIndex].title = pdfLabel.value.trim() || mail.pdfs[pdfIndex].file;
        }, { group: pdfLabel });
        pdfLabel.onblur = () => history.endGroup();
        on('replace-pdf', () => pdfChoices(mail, pdfIndex, sample => change(() => {
            mail.pdfs[pdfIndex] = { ...sample, id: mail.pdfs[pdfIndex].id };
        })), allowed);
    }
    function removeRichBlock(block) {
        mail.blocks = mail.blocks.filter(item => item.id !== block.id);
        if (block.type === 'pdf') mail.pdfs = mail.pdfs.filter(pdf => pdf.id !== block.pdfId);
    }
    remove.disabled = !allowed();
    remove.onclick = () => change(() => {
        const block = canvas && mail.blocks.find(item => item.pdfId === mail.pdfs[pdfIndex]?.id);
        if (block) removeRichBlock(block);
        else mail.pdfs.splice(pdfIndex, 1);
    });
    if (!history) on('add-pdf', () => pdfChoices(mail, undefined, sample => change(() => {
        pdfIndex = mail.pdfs.push(sample) - 1;
    })), allowed);

    if (kind === 'rich') {
        const preview = $('#rich-mail-canvas');
        const [brand, salutations, head, para, , samplePdf, , footer] = preview.children;
        samplePdf.classList.add('md-preview-pdf');
        brand.textContent = state.sender.company;
        brand.style.color = state.sender.color;
        brand.style.borderColor = state.sender.color;
        lockedFooter(footer);
        const tools = action('add-pdf').closest('section');
        for (const type of ['spacer', 'columns']) {
            const control = button(blockNames[type]);
            control.dataset.action = 'block:' + type;
            tools.lastElementChild.before(control);
        }

        function paint(block, receiving) {
            if (block.type === 'pdf') {
                const index = mail.pdfs.findIndex(pdf => pdf.id === block.pdfId);
                const pdf = mail.pdfs[index];
                if (!pdf) return el('div');
                const row = samplePdf.cloneNode(true);
                $('strong', row).textContent = pdf.title;
                $('.m', row).textContent = 'PDF・' + pdf.size + 'MB' + (pdf.delivery === 'attachment' ? '・直接添付' : '');
                const pdfLink = $('a', row);
                pdfLink.href = pageUrl('/r/pdf?draft=' + encodeURIComponent(mail.id) + '&file=' + index);
                pdfLink.parentElement.hidden = pdf.delivery === 'attachment';
                if (!receiving) pdfLink.replaceWith(label(pdfLink.textContent));
                return row;
            }
            if (block.type === 'line') return el('hr', { className: 'md-added-block' });
            if (block.type === 'spacer') return el('div', { className: 'md-spacer' });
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
                if (receiving) {
                    const control = button(block.text, 'bs');
                    control.onclick = () => promptFor('ボタンの見本', [], null, {
                        intro: block.url ? 'リンク先（見本）：' + block.url : '見本の案内ボタンです。',
                    });
                    node.append(control);
                } else {
                    node.append(el('span', { className: 'bs', textContent: block.text }));
                }
            } else {
                node.textContent = block.text;
            }
            return node;
        }

        function place(index, block, update = () => {}) {
            if (!change(() => { update(); mail.blocks.splice(index, 0, block); })) return false;
            queueMicrotask(() => canvas.select(block.id));
            return true;
        }

        function add(type, index) {
            if (!allowed()) return;
            if (type === 'pdf') {
                pdfChoices(mail, undefined, sample => {
                    const pdfId = crypto.randomUUID();
                    return place(index, newBlock('pdf', { pdfId }), () => mail.pdfs.push({ ...sample, id: pdfId }));
                });
            } else if (['line', 'spacer'].includes(type)) {
                const picker = $('#preview-dialog');
                if (picker.open) picker.close();
                place(index, newBlock(type));
            } else {
                editTextBlock(type, null, values => place(index, newBlock(type, values)));
            }
        }

        function focusAfterEdit(id) {
            queueMicrotask(() => canvas.focusBlock(id)?.focus({ preventScroll: true }));
        }

        canvas = createCanvas({
            preview, brand, salutations, footer, mail, allowed, paint, add,
            edit(block) {
                if (block.type === 'pdf') {
                    const index = mail.pdfs.findIndex(pdf => pdf.id === block.pdfId);
                    pdfIndex = index;
                    renderPdfs(false);
                    pdfLabel.focus();
                    return;
                }
                editTextBlock(block.type, block, values => {
                    if (!change(() => Object.assign(block, values))) return false;
                    focusAfterEdit(block.id);
                    return true;
                });
            },
            move(id, target, isGap = false) {
                const index = mail.blocks.findIndex(block => block.id === id);
                if (index < 0) return;
                const destination = isGap && target > index ? target - 1 : target;
                if (destination < 0 || destination >= mail.blocks.length || destination === index) return;
                if (!change(() => {
                    const [block] = mail.blocks.splice(index, 1);
                    mail.blocks.splice(destination, 0, block);
                })) return;
                canvas.select(id);
                status('部品を' + (destination + 1) + '番目に移動しました。');
            },
            duplicate(block) {
                const index = mail.blocks.indexOf(block) + 1;
                if (block.type !== 'pdf') return place(index, newBlock(block.type, block));
                const pdf = mail.pdfs.find(pdf => pdf.id === block.pdfId);
                const error = pdfError(mail, pdf);
                if (error) return status(error);
                const pdfId = crypto.randomUUID();
                place(index, newBlock('pdf', { pdfId }), () => mail.pdfs.push({ ...pdf, id: pdfId }));
            },
            remove(block) {
                const index = mail.blocks.indexOf(block);
                if (change(() => removeRichBlock(block))) {
                    const neighbor = mail.blocks[Math.min(index, mail.blocks.length - 1)];
                    if (neighbor) canvas.select(neighbor.id);
                    else $('[data-insert-at="0"]', preview)?.focus();
                    status('部品を削除しました。「元に戻す」で復元できます。');
                }
            },
            onSelect(block) {
                if (block.type === 'pdf') {
                    pdfIndex = mail.pdfs.findIndex(pdf => pdf.id === block.pdfId);
                    renderPdfs(false);
                }
            },
        });
        renderBody = canvas.render;
        on('use-article', () => articleDialog((title, blocks) => {
            const index = canvas.insertAfterSelection();
            const named = blocks.map(block => newBlock(block.type, block));
            if (change(() => {
                if (!mail.subject.trim()) mail.subject = title;
                mail.blocks.splice(index, 0, ...named);
            })) queueMicrotask(() => canvas.select(named[0].id));
        }), allowed);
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
                change(() => {
                    const textBlock = mail.blocks.find(block => block.type === 'body');
                    if (textBlock) textBlock.text += marker;
                    else mail.blocks.push(newBlock('body', { text: marker }));
                });
            }
        }, allowed);
    }
    renderPdfs();
}
