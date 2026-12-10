export const statuses = {
    active: ['配信中', 'pg'],
    pending: ['確認待ち', 'py'],
    stopped: ['停止', 'pn'],
    bounced: ['届かない', 'pr'],
    complaint: ['迷惑メール報告', 'pr'],
};

export const roles = { admin: '管理者', editor: '配信担当', viewer: '閲覧のみ' };
export const employees = ['佐藤 美咲', '高橋 健', '田中 直子'];
export const origins = ['名刺交換', 'サイトのフォーム', '登録フォーム', '既存の取引先', 'その他'];
const expo = '2026秋 産業展';
const customer = '既存のお客様';

export const articles = [
    ['1月の展示会 出展のご案内', '1月の展示会で新しい製品をご紹介します。会場で担当者がお待ちしています。'],
    ['年末年始の営業日のお知らせ', '12月29日から1月4日まで休業します。年内の出荷は12月25日ご注文分までです。'],
];
export const pdfs = [
    { file: 'catalog_2027.pdf', title: '2027年版 総合カタログ', size: 8.4, pages: 24 },
    { file: 'kakaku_2027-04.pdf', title: '2027年4月 価格一覧', size: 0.4, pages: 2 },
    { file: 'sk-200.pdf', title: '新製品 SK-200 仕様書', size: 1.2, pages: 6 },
];

export function emptyContact() {
    return {
        last: '', first: '', company: '', department: '', position: '', email: '',
        phone: '', zip: '', address: '', memo: '', owner: employees[0], origin: origins[0],
        originDetail: '', acquired: '2026-11-12', registeredAt: 0, status: 'active', tags: [], fields: {}, reaction: 'まだ送っていません',
    };
}

export const nameOf = contact => [contact.last, contact.first].filter(Boolean).join(' ') || '（氏名なし）';
export const companyOf = contact => [
    contact.company, [contact.department, contact.position].filter(Boolean).join(' '),
].filter(Boolean).join('・');

function seedContacts() {
    const samples = [
        ['yamada', '山田', '太郎', '東和精機株式会社', '購買部', '課長', 't.yamada@towa-seiki.example', [expo], 0, 'active', '11/18 PDFを開いた'],
        ['suzuki', '鈴木', '恵', '北陽物流株式会社', '総務部', '', 'suzuki@hokuyo-logi.example', [customer], 1, 'active', '11/18 リンクを押した'],
        ['ito', '伊藤', '大輔', 'みなと建設株式会社', '工事部', '部長', 'd.ito@minato-kensetsu.example', [expo], 0, 'stopped', '11/19 配信停止'],
        ['watanabe', '渡辺', '由美', '株式会社青葉商事', '営業企画', '', 'watanabe@aoba-shoji.example', ['代理店'], 2, 'active', '11/18 開いた'],
        ['nakamura', '中村', '聡', '中央化工株式会社', '技術開発室', '', 'nakamura@chuo-kako.example', [expo], 1, 'bounced', '11/18 あて先不明'],
        ['kobayashi', '小林', '真一', '小林鉄工所', '', '代表', 'info@kobayashi-tekko.example', [customer], 0, 'active', '10/29 PDFを開いた'],
        ['kato', '加藤', '理沙', '株式会社ひかり電設', '資材課', '', 'kato@hikari-densetsu.example', [expo], 2, 'pending', 'まだ送っていません'],
        ['yoshida', '吉田', '誠', '吉田金属株式会社', '', '', 'yoshida@yoshida-kinzoku.example', [expo, customer], 1, 'active', 'まだ送っていません'],
    ];
    const contacts = samples.map(([id, last, first, company, department, position, email, tags, owner, status, reaction]) => ({
        ...emptyContact(), id, last, first, company, department, position, email, tags,
        owner: employees[owner], status, reaction, origin: id === 'kato' ? '登録フォーム' : '名刺交換',
    }));
    Object.assign(contacts[0], {
        phone: '03-0000-0000', zip: '000-0000', address: '東京都〇〇区〇〇 1-2-3',
        originDetail: '2026 秋の産業展', fields: { product: 'SK-200' },
        memo: '来春に設備の入れ替えを検討中。2月ごろに再度ご連絡する。',
    });

    // Generate actual distinct sample addresses so every filter and count derives from the same roster.
    const cohorts = [
        [[expo], 337, 15, 6],
        [[customer], 557, 0, 0],
        [[expo, customer], 11, 0, 0],
        [[], 371, 15, 10],
    ];
    for (const [tags, count, stopped, bounced] of cohorts) {
        for (let i = 0; i < count; i++) {
            const n = contacts.length + 1;
            const otherTag = i < 63 ? '代理店' : i < 271 ? '2025春 展示会' : '資料請求';
            contacts.push({
                ...emptyContact(), id: 'reader-' + n, last: n <= 66 ? '' : '見本', first: '読者 ' + n,
                company: '見本事業所 ' + (n % 80 + 1),
                email: 'reader-' + n + '@contacts.example',
                tags: tags.length ? [...tags] : [otherTag],
                owner: n <= 217 ? employees[0] : n > 1236 ? '森 一郎' : employees[1 + n % 2],
                origin: origins[n % 4], acquired: n % 2 ? '2026-11-12' : '2026-11-18',
                fields: {
                    product: n <= 419 ? (n % 2 ? 'SK-200' : 'SK-100') : '',
                    industry: n < 977 ? (n % 2 ? '製造' : '物流') : '',
                    next: n < 66 ? '2027-02-01' : '',
                },
                status: i < stopped ? 'stopped' : i < stopped + bounced ? 'bounced' :
                    n === 1284 ? 'complaint' : 'active',
            });
        }
    }
    return contacts;
}

export function defaultAudience() {
    return {
        mode: 'filtered', join: 'any',
        conditions: [{ field: 'tag', test: 'is', value: expo }, { field: 'tag', test: 'is', value: customer }],
    };
}

export function emptyMail(id, kind, overrides = {}) {
    return {
        id, kind, status: 'draft', subject: '', body: '', blocks: [], pdfs: [], tested: false,
        owner: employees[0], audience: defaultAudience(), scheduled: '', sentAt: '', ...overrides,
    };
}

const yearEndBlocks = [
    { type: 'heading', text: '年末年始の営業日と、2027年版カタログのご案内' },
    { type: 'body', text: 'いつもお世話になっております。年末年始は12月29日（火）から1月4日（月）までお休みをいただきます。年内の出荷は12月25日（金）のご注文分までとなります。' },
    { type: 'body', text: 'あわせて、2027年版の総合カタログができましたのでお届けします。' },
    { type: 'pdf' },
    { type: 'body', text: 'ご不明な点は、担当までお気軽にお問い合わせください。' },
];

function seedMails() {
    const sent = [
        ['autumn-thanks', '秋の産業展 ご来場のお礼と資料のお届け', '2026-11-18T10:00', 1236, 15, 503, 156, 96, 4],
        ['sk-200', '新製品「SK-200」発売のお知らせ', '2026-10-29T14:00', 890, 6, 340, 83, 61, 2],
        ['autumn-invite', '秋の産業展 出展のご案内', '2026-10-06T10:00', 879, 8, 0, 62, 0, 5],
        ['summer', '夏季休業のお知らせ', '2026-08-03T09:00', 412, 6, 0, 15, 0, 1],
        ['spring', '春の展示会 ご来場のお礼', '2026-04-20T10:00', 622, 4, 211, 52, 43, 1],
        ['winter', '年明けの営業日のご案内', '2026-01-05T10:00', 594, 9, 0, 27, 0, 0],
    ];
    return [
        emptyMail('exhibition-draft', 'rich', {
            subject: articles[0][0], blocks: [{ type: 'heading', text: articles[0][0] }, { type: 'body', text: articles[0][1] }],
        }),
        emptyMail('price-draft', 'text', {
            subject: '価格改定のお知らせ（2027年4月）', owner: employees[2],
            body: '｛会社名｝\n｛姓｝ 様\n\nいつもお世話になっております。株式会社サンプル工業の田中です。\n\n原材料費の上昇を受け、2027年4月1日のご注文分より、一部製品の価格を改定させていただきます。対象の製品と新しい価格は、添付の一覧をご覧ください。\n\nご負担をおかけしますが、何とぞご理解のほどお願い申し上げます。\nご不明な点は、担当までお問い合わせください。',
            pdfs: [{ ...pdfs[1], delivery: 'attachment', days: '90' }],
        }),
        emptyMail('year-end', 'rich', {
            subject: '【ご案内】年末年始の営業日と新カタログのお届け',
            blocks: yearEndBlocks, pdfs: [{ ...pdfs[0], delivery: 'link', days: '90' }],
            status: 'scheduled', scheduled: '2026-12-10T10:00',
        }),
        ...sent.map(([id, subject, sentAt, sentCount, bounced, opened, clicked, pdf, stopped], i) =>
            emptyMail(id, pdf ? 'rich' : 'text', {
                subject, sentAt, status: id === 'summer' ? 'cancelled' : 'sent',
                result: { sent: sentCount, bounced, opened, clicked, pdf, stopped },
                owner: employees[i % 2 ? 2 : 0],
            })),
    ];
}

export function seed() {
    return {
        started: Date.now(), contacts: seedContacts(), mails: seedMails(), role: '', selectedMail: '',
        fields: [
            { id: 'product', name: '関心のある製品', type: '選択肢', options: 'SK-100／SK-200／その他' },
            { id: 'industry', name: '業種', type: '文字', options: '' },
            { id: 'next', name: '次回連絡日', type: '日付', options: '' },
        ],
        tags: [customer, expo, '代理店', '2025春 展示会', '資料請求'],
        fallback: ['', 'ご担当者'], audiences: [], importDraft: null, importBatch: null, unsubscribe: null,
        sender: {
            company: '株式会社サンプル工業', zip: '000-0000', address: '東京都〇〇区〇〇 1-2-3',
            phone: '03-0000-0000', email: 'info@sample-kogyo.example',
            purpose: 'このメールは、名刺交換などでご縁のあった方にお送りしています。',
            name: '株式会社サンプル工業 営業部', reply: 'info@sample-kogyo.example', color: '#1B4E7A',
        },
        domain: 'news@sample-kogyo.example', domainChecked: false, replyPending: false,
        employeeRoles: { '田中 直子': '管理者', '佐藤 美咲': '配信担当', '高橋 健': '閲覧のみ' },
        invitations: [], reassigned: '', pdfOpened: false,
    };
}

export function audienceFor(contacts, audience) {
    const conditions = audience.conditions.filter(condition => condition.value);
    const matches = (contact, { field, test, value }) => {
        const source = field === 'tag' ? contact.tags : [contact[field] ?? contact.fields[field]];
        const contains = source.includes(value);
        return test === 'not' ? !contains : contains;
    };
    const matched = audience.mode === 'all' ? contacts : contacts.filter(contact =>
        conditions.length > 0 && (audience.join === 'all'
            ? conditions.every(condition => matches(contact, condition))
            : conditions.some(condition => matches(contact, condition))));
    return {
        matched, recipients: matched.filter(contact => contact.status === 'active'),
        stopped: matched.filter(contact => contact.status === 'stopped').length,
        bounced: matched.filter(contact => contact.status === 'bounced').length,
        other: matched.filter(contact => ['pending', 'complaint'].includes(contact.status)).length,
        duplicates: matched.filter(contact => conditions.filter(condition => matches(contact, condition)).length > 1).length,
    };
}
