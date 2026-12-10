import { $, $$, button, el, promptFor, status } from './ui.js';

export const blockNames = {
    heading: '見出し', body: '文章', image: '画像', link: 'ボタン', pdf: 'PDF',
    line: '区切り線', spacer: '余白', columns: '2列',
};
export const editableTextTypes = ['heading', 'body', 'image', 'link', 'columns'];
const HISTORY_LIMIT = 30;

export function newBlock(type, values = {}) {
    return { ...values, id: crypto.randomUUID(), type };
}

// Earlier drafts represented all PDF files with a single body block.
export function normalizeRichBlocks(mail) {
    mail.pdfs.forEach(pdf => { pdf.id ||= crypto.randomUUID(); });
    const seen = new Set();
    const fileIds = new Set(mail.pdfs.map(pdf => pdf.id));
    const linked = new Set(mail.blocks.filter(block => fileIds.has(block.pdfId)).map(block => block.pdfId));
    const withoutBlock = mail.pdfs.filter(pdf => !linked.has(pdf.id));
    mail.blocks = mail.blocks.flatMap(block => {
        block.id ||= crypto.randomUUID();
        if (block.type !== 'pdf') return [block];
        if (!block.pdfId) return withoutBlock.splice(0).map(pdf => newBlock('pdf', { pdfId: pdf.id }));
        if (!fileIds.has(block.pdfId) || seen.has(block.pdfId)) return [];
        seen.add(block.pdfId);
        return [block];
    });
    mail.blocks.push(...withoutBlock.map(pdf => newBlock('pdf', { pdfId: pdf.id })));
}

export function draftHistory(mail, { allowed, persist, notify }) {
    const previous = [];
    const next = [];
    let activeGroup = null;
    const snapshot = () => JSON.stringify({ subject: mail.subject, blocks: mail.blocks, pdfs: mail.pdfs });
    const restore = snapshot => Object.assign(mail, JSON.parse(snapshot));

    function change(update, { group = null, render = true } = {}) {
        if (!allowed()) return false;
        const before = snapshot();
        update();
        if (before === snapshot()) return true;
        if (!persist()) {
            restore(before);
            notify(render);
            return false;
        }
        if (!group || activeGroup !== group) {
            previous.push(before);
            if (previous.length > HISTORY_LIMIT) previous.shift();
        }
        next.length = 0;
        activeGroup = group;
        notify(render);
        return true;
    }

    function travel(from, to) {
        if (!allowed() || !from.length) return;
        const before = snapshot();
        restore(from.at(-1));
        if (!persist()) {
            restore(before);
            return;
        }
        to.push(before);
        from.pop();
        activeGroup = null;
        notify(true);
    }
    return {
        change,
        undo: () => travel(previous, next),
        redo: () => travel(next, previous),
        canUndo: () => previous.length > 0,
        canRedo: () => next.length > 0,
        endGroup: () => { activeGroup = null; },
    };
}

export function createCanvas({
    preview, brand, salutations, footer, mail, allowed, paint, add, edit, move, duplicate, remove, onSelect,
}) {
    let selected = '';
    let receiving = false;
    let drag = null;
    const deviceButtons = $$('[data-action^="device:"]');
    const mode = $('[data-action="preview-recipient"]');
    const description = $('.md-canvas-help');

    function focusBlock(id) {
        return $$('[data-editor-block]', preview).find(block => block.dataset.editorBlock === id)
            ?.querySelector('.md-canvas-handle');
    }

    function select(id, focus = true) {
        selected = id;
        render();
        const block = mail.blocks.find(block => block.id === id);
        if (block) onSelect(block);
        if (focus) {
            const handle = focusBlock(id);
            handle?.focus({ preventScroll: true });
            handle?.scrollIntoView({ block: 'nearest' });
        }
    }

    const insertAfterSelection = () => {
        const index = mail.blocks.findIndex(block => block.id === selected);
        return index === -1 ? mail.blocks.length : index + 1;
    };

    function choosePart(index) {
        const choices = el('div', { className: 'md-canvas-choice' }, ...Object.entries(blockNames).map(([type, name]) => {
            const control = button(name);
            control.onclick = () => add(type, index);
            return control;
        }));
        promptFor('ここに追加する部品', [], null, { children: [choices] });
        $('button', choices).focus();
    }

    function finishDrag() {
        drag = null;
        preview.classList.remove('md-canvas-dragging');
        for (const target of $$('.is-drop-target', preview)) target.classList.remove('is-drop-target');
    }

    function makeDraggable(control, payload) {
        control.draggable = allowed();
        control.addEventListener('dragstart', event => {
            if (!allowed() || receiving || !event.dataTransfer) {
                event.preventDefault();
                return;
            }
            drag = payload;
            event.dataTransfer.effectAllowed = payload.id ? 'move' : 'copy';
            event.dataTransfer.setData('text/plain', 'SUN メールの部品');
            preview.classList.add('md-canvas-dragging');
        });
        control.addEventListener('dragend', finishDrag);
    }

    function dropZone(index) {
        const control = button('＋ ここに追加', 'md-canvas-insert');
        control.dataset.insertAt = index;
        control.setAttribute('aria-label', 'ここに追加：' + (index === 0 ? '本文の先頭' : index + '番目の部品の後'));
        control.onclick = () => choosePart(index);
        control.ondragover = event => {
            if (!drag || !allowed()) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = drag.id ? 'move' : 'copy';
            control.classList.add('is-drop-target');
        };
        control.ondragleave = () => control.classList.remove('is-drop-target');
        control.ondrop = event => {
            if (!drag || !allowed()) return;
            event.preventDefault();
            const payload = drag;
            finishDrag();
            if (payload.id) move(payload.id, index, true);
            else add(payload.type, index);
        };
        return control;
    }

    function editorBlock(block, index) {
        const selectedBlock = selected === block.id;
        const wrapper = el('div', { className: 'md-canvas-block' });
        wrapper.dataset.editorBlock = block.id;
        wrapper.classList.toggle('is-selected', selectedBlock);
        const controls = el('div', { className: 'md-canvas-block-bar' });
        const handle = button('⋮⋮  ' + blockNames[block.type], 'bq md-canvas-handle');
        const subject = blockNames[block.type] + '（' + (index + 1) + '番目）';
        handle.setAttribute('aria-label', subject + 'を選択');
        handle.setAttribute('aria-pressed', String(selectedBlock));
        handle.onclick = () => select(block.id);
        makeDraggable(handle, { id: block.id });
        controls.append(handle);
        if (selectedBlock) {
            const tools = el('div', { className: 'md-canvas-block-actions' });
            const command = (caption, run, enabled = true) => {
                const control = button(caption);
                control.disabled = !enabled;
                control.onclick = run;
                tools.append(control);
            };
            if (editableTextTypes.includes(block.type) || block.type === 'pdf') {
                command('編集', () => edit(block));
            }
            command('上へ', () => move(block.id, index - 1), index > 0);
            command('下へ', () => move(block.id, index + 1), index < mail.blocks.length - 1);
            command('複製', () => duplicate(block));
            command('削除', () => remove(block));
            controls.append(tools);
        }
        const body = el('div', { className: 'md-canvas-block-content' }, paint(block));
        body.onclick = () => {
            if (!selectedBlock) select(block.id, false);
        };
        wrapper.append(controls, body);
        return wrapper;
    }

    function render() {
        const editing = allowed() && !receiving;
        if (selected && !mail.blocks.some(block => block.id === selected)) selected = '';
        const nodes = mail.blocks.flatMap((block, index) => editing
            ? [dropZone(index), editorBlock(block, index)] : [paint(block, true)]);
        if (editing) nodes.push(dropZone(mail.blocks.length));
        preview.classList.toggle('md-canvas-editing', editing);
        preview.replaceChildren(brand, salutations, ...nodes, footer);
        description.hidden = !editing;
        mode.textContent = receiving ? '編集に戻る' : '受け手表示';
        mode.setAttribute('aria-pressed', String(receiving));
        mode.hidden = !allowed();
    }

    mode.onclick = () => {
        receiving = !receiving;
        render();
    };
    for (const [index, control] of deviceButtons.entries()) {
        control.onclick = () => {
            preview.style.maxWidth = index ? '350px' : '560px';
            preview.classList.toggle('md-phone-preview', index === 1);
            deviceButtons.forEach((button, position) => {
                button.classList.toggle('md-selected', position === index);
                button.setAttribute('aria-pressed', String(position === index));
            });
        };
    }
    deviceButtons[0].click();
    const palette = $$('[data-action^="block:"], [data-action="add-pdf"]');
    for (const control of palette) {
        const type = control.dataset.action.split(':')[1] || 'pdf';
        control.disabled = !allowed();
        makeDraggable(control, { type });
        control.onclick = () => {
            if (!allowed()) return;
            if (receiving) {
                receiving = false;
                render();
                status('編集表示に切り替えました。');
            }
            add(type, insertAfterSelection());
        };
    }
    return { render, select, focusBlock, insertAfterSelection };
}
