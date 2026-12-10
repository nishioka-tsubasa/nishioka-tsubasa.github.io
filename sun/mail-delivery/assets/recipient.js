import { pdfs } from './data.js';
import { $, $$, action, day, download, el, formatDate, go, jst, label, now, on, query, save, state, status } from './ui.js';

const contact = () => state.contacts.find(item => item.id === 'yamada');
const anybody = () => true;

function senderBrand() {
    const brand = $('[data-recipient-brand]');
    brand.textContent = state.sender.company;
    brand.style.color = state.sender.color;
    brand.style.borderColor = state.sender.color;
    for (const node of $$('.md-recipient-cta, .md-inline-button')) {
        if (node.classList.contains('md-recipient-cta')) node.style.background = state.sender.color;
        else node.style.color = state.sender.color;
    }
    const footer = $('.md-preview-tools').previousElementSibling;
    footer.replaceChildren(label(state.sender.company), el('br'),
        label('〒' + state.sender.zip + ' ' + state.sender.address), el('br'),
        label('お問い合わせ：' + [state.sender.phone, state.sender.email].filter(Boolean).join(' ／ ')));
}

function masked() {
    const email = contact()?.email || 't.yamada@towa-seiki.example';
    const [name, host] = email.split('@');
    return name.slice(0, 4) + '•••@' + host;
}

function unsubscribeScreen() {
    senderBrand();
    const confirm = action('unsubscribe');
    const intro = $('h1 + p');
    intro.textContent = '下のアドレスあてに、' + state.sender.company + 'からのご案内メールが今後届かなくなります。';
    $('strong', intro.nextElementSibling).textContent = masked();
    if (state.unsubscribe && contact()?.status === 'stopped') {
        confirm.textContent = '停止の内容を確認する';
        confirm.onclick = () => go('/r/unsubscribe/done');
        return;
    }
    on('unsubscribe', () => {
        const reader = contact();
        if (!reader || reader.status !== 'active') {
            status('この見本のアドレスは現在、配信対象になっていません。');
            return;
        }
        state.unsubscribe = { when: now(), reason: '', reaction: reader.reaction };
        reader.status = 'stopped';
        reader.reaction = '配信停止';
        if (save()) go('/r/unsubscribe/done');
    }, anybody);
}

function unsubscribeDoneScreen() {
    senderBrand();
    $('h1 + p').textContent = masked() + ' あてのご案内メールは、今後お送りしません。これまでお読みいただき、ありがとうございました。';
    const stopped = contact()?.status === 'stopped' && state.unsubscribe;
    const reason = action('unsubscribe-reason');
    const reverse = action('undo-unsubscribe');
    const reasons = $$('input[name=why]');
    if (stopped?.reason) reasons[Number(stopped.reason)].checked = true;
    if (!stopped) {
        $('h1 + p').textContent = '配信を停止したあとの見本です。この画面を開いただけでは配信は停止されません。';
        reason.disabled = true;
        reverse.disabled = true;
        return;
    }
    on('unsubscribe-reason', () => {
        const answer = reasons.findIndex(input => input.checked);
        if (answer < 0) return status('理由を選んでください。選ばなくても配信は停止されています。');
        stopped.reason = String(answer);
        if (save()) status('理由を受け付けました。');
    }, anybody);
    on('undo-unsubscribe', () => {
        const reader = contact();
        if (!reader || reader.status !== 'stopped' || now() > stopped.when + 30 * day) {
            return status('停止を元に戻せる期間が終了しています。');
        }
        reader.status = 'active';
        reader.reaction = stopped.reaction;
        state.unsubscribe = null;
        if (save()) go('/r/unsubscribe?restored=1');
    }, anybody);
    reverse.disabled = now() > stopped.when + 30 * day;
}

function samplePdf() {
    const page = 'BT /F1 18 Tf 58 760 Td (SUN Mail Delivery - Sample PDF) Tj '
        + '0 -32 Td /F1 11 Tf (This file is a local preview. No external files were used.) Tj ET';
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        '<< /Length ' + page.length + ' >>\nstream\n' + page + '\nendstream',
    ];
    let text = '%PDF-1.4\n';
    const pointers = ['0000000000 65535 f \n'];
    objects.forEach((object, index) => {
        pointers.push(String(text.length).padStart(10, '0') + ' 00000 n \n');
        text += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    });
    const start = text.length;
    return text + 'xref\n0 6\n' + pointers.join('') + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n';
}

function pdfScreen() {
    senderBrand();
    const mail = state.mails.find(item => item.id === query.get('draft'));
    const file = mail?.pdfs[Number(query.get('file'))] || pdfs[0];
    const baseline = mail?.sentAt || mail?.scheduled || '2026-12-10T10:00';
    const expiry = file.days === 'never' ? Infinity : jst(baseline) + Number(file.days || 90) * day;
    const expired = query.has('expired') || now() > expiry;
    const open = action('open-pdf');
    $('h1').textContent = file.title;
    $('h1 + p').textContent = 'PDF・' + file.size + 'MB・' + file.pages + 'ページ';
    open.nextElementSibling.textContent = expiry === Infinity ? '公開期限はありません。' :
        formatDate(expiry, { year: 'numeric', month: 'long', day: 'numeric' }) +
            'までご覧いただけます。通信量が多いため、Wi-Fiでのご利用をおすすめします。';
    if (expired) {
        $('h1').textContent = '公開は終了しました';
        open.hidden = true;
        open.nextElementSibling.textContent = '資料については、下のお問い合わせ先にご連絡ください。';
        open.parentElement.lastElementChild.hidden = true;
    }
    on('open-pdf', () => {
        if (expired) return;
        state.pdfOpened = true;
        if (save()) download('見本_' + file.file, samplePdf(), 'application/pdf');
        status('見本のPDFをダウンロードしました。');
    }, anybody);
}

export const recipientScreens = { Unsubscribe: unsubscribeScreen, UnsubscribeDone: unsubscribeDoneScreen, PdfPage: pdfScreen };
