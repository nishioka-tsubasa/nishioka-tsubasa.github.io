(() => {
  const parts = [
    { id:"conveyor", name:"小型搬送ユニット", category:"display", w:2, h:1, role:"product", content:"lm120", alt:"小型搬送ユニットを斜め上から見た図" },
    { id:"inspection", name:"外観検査ユニット", category:"display", w:1, h:1, role:"product", content:"vi40", alt:"卓上の外観検査ユニット" },
    { id:"demo", name:"実演台", category:"display", w:2, h:1, role:"case", content:"case", alt:"実演用の作業台" },
    { id:"pedestal", name:"商品展示台", category:"display", w:1, h:1, role:"product", content:"lm120", alt:"製品を置く展示台" },
    { id:"wallMonitor", name:"壁面モニター", category:"video", w:2, h:1, role:"video", content:"video", alt:"実演動画を映す壁面モニター" },
    { id:"standMonitor", name:"スタンドモニター", category:"video", w:1, h:1, role:"video", content:"video", alt:"スタンド付きの動画モニター" },
    { id:"largePanel", name:"大型説明パネル", category:"explain", w:2, h:1, role:"case", content:"case", alt:"工程改善を説明する大型パネル" },
    { id:"tablePanel", name:"卓上説明パネル", category:"explain", w:1, h:1, role:"product", content:"vi40", alt:"製品仕様を説明する卓上パネル" },
    { id:"eventSign", name:"出展案内サイン", category:"explain", w:1, h:1, role:"event", content:"event", alt:"実展示会の出展案内サイン" },
    { id:"catalog", name:"カタログ棚", category:"document", w:1, h:1, role:"document", content:"document", alt:"検討資料を並べたカタログ棚" },
    { id:"download", name:"資料ダウンロード台", category:"document", w:1, h:1, role:"document", content:"document", alt:"資料を案内する小型の台" },
    { id:"reception", name:"受付カウンター", category:"people", w:2, h:1, role:"contact", content:"contact", alt:"技術相談を案内する受付カウンター" },
    { id:"engineer", name:"技術担当者", category:"people", w:1, h:1, role:"contact", content:"contact", alt:"来訪者の相談を受ける技術担当者" },
    { id:"guide", name:"案内担当者", category:"people", w:1, h:1, role:"contact", content:"contact", alt:"展示内容を案内する担当者" },
    { id:"table", name:"相談テーブル", category:"decor", w:2, h:1, role:"decor", content:"", alt:"相談用のテーブル" },
    { id:"chair", name:"椅子", category:"decor", w:1, h:1, role:"decor", content:"", alt:"相談用の椅子" },
    { id:"plant", name:"植栽", category:"decor", w:1, h:1, role:"decor", content:"", alt:"ブース内の植栽" },
    { id:"light", name:"床置き照明", category:"decor", w:1, h:1, role:"decor", content:"", alt:"展示物を照らす床置き照明" }
  ];
  const partMap = Object.fromEntries(parts.map((part) => [part.id, part]));
  const shortNames = {
    lm120:"搬送ユニット LM-120", vi40:"外観検査 VI-40", video:"90秒デモ",
    case:"検査工程の事例", document:"検討資料", contact:"技術相談", event:"出展案内"
  };

  function mapLabel(item) {
    return shortNames[item.content] || partMap[item.partId].name;
  }

  function itemsFromSaved(saved) {
    return saved.items.map(item => {
      if (!item || !Object.hasOwn(partMap,item.partId) || saved.labelVersion===1) return item;
      return item.label===partMap[item.partId].name ? {...item,label:mapLabel(item)} : item;
    });
  }

  function exhibitGroups(items) {
    const groups = new Map();
    for (const item of items) {
      if (!item.role || item.role==="decor" || !Object.hasOwn(shortNames,item.content)) continue;
      const group = groups.get(item.content) || [];
      group.push(item);
      groups.set(item.content,group);
    }
    return [...groups].map(([key,parts]) => ({
      key, parts,
      representative: parts.find(item=>partMap[item.partId].content===key) || parts[0]
    }));
  }
  const templates = {
    product: [
      ["largePanel",0,0],["eventSign",0,3],["wallMonitor",0,5],["conveyor",2,1],["inspection",2,4],["catalog",3,0],["engineer",3,5],["reception",4,2],["plant",4,0],["plant",4,6]
    ],
    video: [["wallMonitor",0,2],["standMonitor",1,5],["demo",2,1],["conveyor",2,3],["catalog",4,0],["engineer",4,5],["plant",4,6]],
    document: [["largePanel",0,1],["catalog",1,0],["download",2,2],["pedestal",2,4],["reception",4,2],["engineer",3,5],["plant",4,6]],
    consult: [["largePanel",0,0],["conveyor",1,2],["inspection",1,5],["table",3,2],["chair",4,1],["engineer",3,5],["reception",4,4]],
    event: [["eventSign",0,3],["wallMonitor",0,5],["conveyor",2,1],["demo",2,3],["catalog",3,0],["guide",3,6],["reception",4,2]],
    small: [["conveyor",1,2],["catalog",3,1],["engineer",3,4]]
  };

  function makeItems(template) {
    return (templates[template] || templates.product).map(([partId, row, col], index) => {
      const part = partMap[partId];
      return { id: `part-${index + 1}`, partId, row, col, rotation: 0,
        role: part.role, content: part.content, label: mapLabel({partId,content:part.content}), alt: part.alt };
    });
  }

window.WEB_BOOTH_DATA = {
  parts, partMap, templates, makeItems, mapLabel, exhibitGroups, itemsFromSaved, shortNames,
  draftKey: "sun-web-booth-mock-v2",
  publishedKey: "sun-web-booth-mock-published",
  media: {
    lm120: ["fictional-conveyor-inspection.png","検査工程に接続した小型搬送ユニット","仕様"],
    vi40: ["inspection.jpg","開口部にカメラと照明を備えた外観検査ユニット","仕様"],
    video: ["video.jpg","部品が検査カメラの下を通る実演の様子","動画"],
    case: ["case-workstation.jpg","検査画面を見る作業者の横顔と、操作盤や検査品に添えた手元","事例"],
    document: ["document-cover.svg","小型ライン改善の検討資料の表紙","資料"],
    contact: ["contact.jpg","技術担当の佐伯（架空）","相談"],
    event: ["event.jpg","小型搬送ラインを展示した架空の会場","案内"]
  },
  instanceId: "wb-demo-01",
  company: "朝凪搬送技研",
  boothTitle: "小さな生産ラインの搬送・検査技術ブース",
  contents: {
    lm120: {
      number: "1", type: "製品", title: "小型搬送ユニット LM-120",
      summary: "既存ラインへ後付けしやすい、幅120mmの小型搬送ユニットです。",
      detail: "速度を手元で調整でき、検査工程や手作業工程の間をつなぎます。",
      specs: [["ベルト幅","120 mm"],["使用電源","単相100 V"],["速度調整","操作盤のつまみで調整"]],
      meta: "参考仕様：幅120mm・単相100V", action: "この製品を相談する"
    },
    vi40: {
      number: "2", type: "製品", title: "外観検査ユニット VI-40",
      summary: "照明とカメラを一体化し、検査条件の再現を助ける卓上ユニットです。",
      detail: "撮影位置と照明条件を登録しておくと、担当者が変わっても同じ条件で確認できます。",
      specs: [["検査幅","40〜160 mm"],["設置方式","卓上"],["撮影・照明","カメラと照明を一体化。撮影位置と照明条件を登録可能"]],
      meta: "参考仕様：検査幅40〜160mm", action: "検査条件を相談する"
    },
    video: {
      number: "3", type: "動画", title: "搬送から検査までの90秒デモ",
      summary: "金属部品を搬送し、停止位置で撮影して、検査結果を表示します。",
      detail: "搬送から判定までの動きを、場面ごとに紹介します。",
      meta: "再生時間 1分30秒・字幕あり", action: "デモの内容を相談する"
    },
    case: {
      number: "4", type: "事例", title: "二人で行っていた検査を一人で確認",
      summary: "搬送と撮影のタイミングをそろえ、確認待ちを減らした想定事例です。",
      detail: "対象は、切削した金属部品の外観を出荷前に確認する工程です。",
      meta: "", action: "似た工程を相談する"
    },
    document: {
      number: "5", type: "資料", title: "小型ライン改善の検討資料",
      summary: "導入前に確認したい設置条件、電源、ワーク寸法をまとめた資料です。",
      detail: "設置スペース、電源、対象部品の寸法を整理するチェック項目と、相談時に用意していただきたい情報をまとめています。",
      meta: "PDF・8ページ・1.4MB", action: "資料について質問する"
    },
    contact: {
      number: "6", type: "相談", title: "技術担当へ質問を引き継ぐ",
      summary: "その場で答えられない内容は、見ていた製品と質問を既存フォームへ引き継ぎます。",
      detail: "技術担当の佐伯が、対象部品や既存設備の条件を伺います。",
      meta: "返答方法と時期はフォームの案内に従います", action: "質問を引き継ぐ"
    },
    event: {
      number: "7", type: "実展示会", title: "地域ものづくり技術展 2027",
      summary: "小型搬送ユニットと外観検査ユニットを組み合わせた工程をご紹介します。",
      detail: "2027年2月18日〜19日、みなと産業交流館のブースB-12で展示します。",
      meta: "", action: "出展案内を見る"
    }
  },
  eventStates: {
    before: { label: "出展予定", title: "地域ものづくり技術展 2027に出展予定", text: "2月18日〜19日／みなと産業交流館／ブースB-12。搬送から検査までを実演予定です。", action: "出展内容を見る" },
    during: { label: "会期中", title: "本日、ブースB-12で実演しています", text: "現地QRから開いた方は、展示資料と担当者への質問をこのページで確認できます。", action: "当日の展示を見る" },
    after: { label: "会期後", title: "出展報告と当日の資料を公開しました", text: "会場で紹介した搬送デモ、検討資料、よくあった質問をまとめています。", action: "出展報告を見る" },
    none: { label: "連動なし", title: "", text: "", action: "" }
  }
};
})();
