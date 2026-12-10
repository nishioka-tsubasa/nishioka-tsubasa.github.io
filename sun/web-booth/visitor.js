(() => {
  "use strict";
  const data = window.WEB_BOOTH_DATA;
  const params = new URLSearchParams(location.search);
  if (!data) return;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const toast = $("[data-toast]");
  let toastTimer = 0;
  let lastTrigger = null;
  let layout;
  let eventState;
  let arrangeMarkers = () => {};
  let openDetailFrom;
  const compact = matchMedia("(max-width: 680px)");

  function setMedia(figure, key) {
    if (!figure) return;
    const [src, alt] = data.media[key];
    const img = $("img",figure);
    img.src = `assets/${src}`;
    img.alt = alt;
    figure.dataset.mediaType = key;
    $("figcaption",figure).textContent = {
      lm120:"外観検査工程に接続した LM-120",
      vi40:"カメラと照明を一体にした VI-40",
      document:"小型ライン改善の検討資料（PDF・8ページ）",
      video:"1:30・字幕あり",
      case:"操作盤と検査品のトレーを同じ作業台に配置",
      contact:"技術担当 佐伯",
      event:"搬送と撮影のデモを行うブース"
    }[key];
  }

  function fillOverview() {
    const overview = $("[data-detail-empty]");
    if (!overview || !layout) return;
    const visible = $$("[data-content-item]:not([hidden])");
    const feature = visible.find(row => data.contents[row.dataset.contentItem].type==="製品") || visible[0];
    if (!feature) return;
    const key = feature.dataset.contentItem;
    const link = document.createElement("a");
    link.className = "featured-exhibit";
    link.dataset.contentLink = key;
    link.href = `content.html?item=${key}`;
    const image = $("img",feature).cloneNode();
    image.removeAttribute("loading");
    const title = document.createElement("strong");
    title.textContent = data.contents[key].title;
    const caption = document.createElement("p");
    caption.textContent = data.contents[key].summary;
    const action = document.createElement("span");
    action.textContent = "展示の詳細を見る";
    const heading = document.createElement("p");
    heading.className = "eyebrow";
    heading.textContent = "このブースで見られるもの";
    link.append(image,title,caption,action);
    overview.replaceChildren(heading,link);
    const quickLinks = document.createElement("ul");
    quickLinks.className = "booth-quick-links";
    for (const target of ["video","document","contact"]) {
      if (target===key || !visible.some(row=>row.dataset.contentItem===target)) continue;
      const row = document.createElement("li");
      const next = document.createElement("a");
      next.href = `content.html?item=${target}`;
      next.dataset.contentLink = target;
      next.textContent = {video:"搬送と検査の90秒デモ",document:"小型ライン改善の検討資料",contact:"技術担当への相談"}[target];
      row.append(next);
      quickLinks.append(row);
    }
    if (quickLinks.children.length) overview.append(quickLinks);
  }

  function loadLayout() {
    const template = params.get("template");
    if (Object.hasOwn(data.templates, template)) return { items:data.makeItems(template) };
    try {
      const saved = params.get("preview") || localStorage.getItem(data.publishedKey);
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed?.items)) {
        parsed.items = data.itemsFromSaved(parsed).filter(item => item && Object.hasOwn(data.partMap,item.partId) &&
          Number.isInteger(item.col) && Number.isInteger(item.row) && [0,90,180,270].includes(item.rotation));
        return parsed;
      }
    } catch { /* use the shipped example when browser storage is unavailable */ }
    return { items:data.makeItems("product") };
  }

  function showToast(message) {
    if (!toast) return;
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add("is-visible");
    toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2600);
  }

  function setupTheme() {
    $$('[data-theme-button]').forEach((button) => button.addEventListener("click", () => {
      const theme = button.dataset.themeButton;
      document.documentElement.dataset.theme = theme;
      $$('[data-theme-button]').forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
      showToast(`サイト色を${theme === "blue" ? "青" : "緑"}に切り替えました。`);
    }));
  }

  function setupMobileMenu() {
    const button = $(".mobile-menu");
    const nav = $("#site-nav");
    if (!button || !nav) return;
    button.addEventListener("click", () => {
      const open = !nav.classList.contains("is-open");
      nav.classList.toggle("is-open", open);
      button.setAttribute("aria-expanded", String(open));
      button.textContent = open ? "閉じる" : "メニュー";
    });
    $$('a', nav).forEach((link) => link.addEventListener("click", () => {
      nav.classList.remove("is-open");
      button.setAttribute("aria-expanded", "false");
      button.textContent = "メニュー";
    }));
  }

  function setEventState(stateKey) {
    eventState = stateKey;
    const state = data.eventStates[stateKey] || data.eventStates.before;
    const strip = $("[data-event-strip]");
    if (strip) {
      strip.dataset.state = stateKey;
      strip.hidden = stateKey === "none" ||
        Boolean(layout && !layout.items.some(item=>item.role==="event" && item.content==="event"));
      if (!strip.hidden) {
        $("[data-event-label]", strip).textContent = state.label;
        $("[data-event-title]", strip).textContent = state.title;
        $("[data-event-text]", strip).textContent = state.text;
        $("[data-event-action]", strip).textContent = state.action;
      }
      const stage = $(".booth-stage");
      if (!compact.matches) stage.before(strip);
      else if (stateKey==="before" || stateKey==="during") stage.after(strip);
      else $(".content-index").after(strip);
    }
    $$('[data-event-state]').forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.eventState === stateKey)));
    for (const element of $$('[data-content-item="event"], .hotspot[data-content-link="event"]')) {
      element.hidden = stateKey === "none";
    }
    for (const sprite of $$('[data-sprite][data-exhibit="event"]')) {
      sprite.classList.toggle("has-content",stateKey!=="none");
      if (sprite.classList.contains("secondary-exhibit")) {
        sprite.setAttribute("tabindex",stateKey==="none" ? "-1" : "0");
        sprite.setAttribute("aria-hidden",String(stateKey==="none"));
      }
    }
    for (const outline of $$('.exhibit-outline[data-exhibit="event"]')) {
      outline.classList.toggle("is-unavailable",stateKey==="none");
    }
    if ($('.hotspot[data-content-link="event"].is-selected')) {
      if (stateKey==="none") {
        if (history.state?.webBooth) history.back();
        else history.replaceState(null,"",location.pathname+location.search);
        clearDetail();
      } else showDetail("event");
    }
    if (layout && stateKey !== "none") {
      const row = $('[data-content-item="event"]');
      if (row) row.hidden = !$('.hotspot[data-content-link="event"]');
    }
    arrangeMarkers();
  }

  function setupEventState() {
    const selected = $('[data-event-state][aria-pressed="true"]')?.dataset.eventState || "before";
    setEventState(selected);
    compact.addEventListener("change",()=>setEventState(eventState));
    $$('[data-event-state]').forEach((button) => button.addEventListener("click", () => {
      setEventState(button.dataset.eventState);
    }));
  }

  function setupMap() {
    const frame = $("[data-map-frame]");
    const viewport = $("[data-map-viewport]");
    if (!frame || !viewport || !window.BOOTH_SCENE) return;
    const scene = window.BOOTH_SCENE;
    layout = loadLayout();
    if (layout.name) $("#booth-title").textContent = layout.name;
    const svg = scene.scene(layout.items);
    svg.removeAttribute("aria-hidden");
    const markers = [];
    viewport.append(svg);
    const sprites = $$("[data-sprite]",svg);
    sprites.forEach(sprite=>sprite.setAttribute("aria-hidden","true"));
    const spriteByItem = new Map(scene.ordered(layout.items).map((item,index)=>[item,sprites[index]]));
    for (const {key,parts,representative:item} of data.exhibitGroups(layout.items)) {
      const content = data.contents[key];
      const name = item.label?.trim() || data.shortNames[key];
      const marker = document.createElement("a");
      marker.className = "hotspot";
      marker.href = `content.html?item=${item.content}`;
      marker.dataset.contentLink = item.content;
      marker.dataset.partId = item.id;
      marker.setAttribute("aria-label", `${content.number} ${content.title}`);
      marker.title = name;
      const number = document.createElement("span");
      number.textContent = content.number;
      const label = document.createElement("small");
      label.textContent = name;
      marker.append(number,label);
      const {w,h} = scene.size(item);
      const anchor = scene.point(item.col+w/2,item.row+h/2,28);
      markers.push({marker,anchor});
      marker.hidden = item.content === "event" && eventState === "none";
      viewport.append(marker);
      for (const part of parts) {
        const sprite = spriteByItem.get(part);
        sprite.dataset.exhibit = key;
        sprite.classList.add("has-content");
        const selection = scene.footprint(part,"none","currentColor");
        selection.classList.add("exhibit-outline");
        selection.setAttribute("aria-hidden","true");
        svg.insertBefore(selection,sprites[0]);
        selection.dataset.exhibit = key;
        const secondary = part!==item;
        const trigger = secondary ? sprite : marker;
        if (secondary) {
          selection.classList.add("shared-exhibit-outline");
          const hint = scene.node("title");
          hint.textContent = `${content.number} ${content.title}`;
          sprite.prepend(hint);
          sprite.classList.add("secondary-exhibit");
          sprite.removeAttribute("aria-hidden");
          sprite.setAttribute("role","button");
          sprite.setAttribute("tabindex","0");
          sprite.setAttribute("aria-label",content.title);
          sprite.addEventListener("keydown",event=>{
            if (marker.hidden || !["Enter"," "].includes(event.key)) return;
            event.preventDefault();
            openDetailFrom(key,trigger);
          });
        }
        sprite.addEventListener("click",()=>{ if (!marker.hidden && !suppressClick) openDetailFrom(key,trigger); });
      }
    }
    for (const row of $$("[data-content-item]")) {
      row.hidden = !markers.some(({marker}) => marker.dataset.contentLink === row.dataset.contentItem && !marker.hidden);
    }
    arrangeMarkers = () => {
      const {clientWidth:width, clientHeight:height} = viewport;
      const ratio = Math.min(width/scene.width,height/scene.height);
      const offsetX = (width-scene.width*ratio)/2;
      const offsetY = (height-scene.height*ratio)/2;
      const placed = [];
      for (const {marker,anchor} of markers) {
        if (marker.hidden || !ratio) continue;
        const x = offsetX+anchor.x*ratio;
        const y = offsetY+anchor.y*ratio;
        marker.classList.remove("number-only");
        const collides = (left, top, w, h) => placed.some(r =>
          left < r.left+r.w+5 && left+w+5 > r.left && top < r.top+r.h+4 && top+h+4 > r.top);
        const choose = (w,h) => {
          const positions = [[0,0],[0,-38],[0,38],[-38,0],[38,0],[-38,-38],[38,38],
            [0,-76],[0,76],[-76,0],[76,0]];
          for (const [dx,dy] of positions) {
            const left = Math.max(3,Math.min(width-w-3,x+dx-w/2));
            const top = Math.max(3,Math.min(height-h-47,y+dy-h/2));
            if (!collides(left,top,w,h)) return {left,top,w,h};
          }
          return null;
        };
        let position = choose(marker.offsetWidth,marker.offsetHeight);
        if (!position) {
          marker.classList.add("number-only");
          position = choose(marker.offsetWidth,marker.offsetHeight);
        }
        if (!position) {
          const w = marker.offsetWidth, h = marker.offsetHeight;
          for (let top=3;!position && top+h<height-46;top+=h+5) {
            for (let left=3;left+w<width-3;left+=w+6) {
              if (!collides(left,top,w,h)) { position = {left,top,w,h}; break; }
            }
          }
          position ||= {left:x-w/2,top:y-h/2,w,h};
        }
        marker.style.left = `${position.left+position.w/2}px`;
        marker.style.top = `${position.top+position.h/2}px`;
        placed.push(position);
      }
    };
    frame.classList.remove("is-failed");
    setEventState(eventState);
    new ResizeObserver(arrangeMarkers).observe(viewport);
    arrangeMarkers();
    let scale = 1;
    let x = 0;
    let y = 0;
    let drag = null;
    let suppressClick = false;
    const render = () => { viewport.style.transform = `translate(${x}px, ${y}px) scale(${scale})`; };
    const fit = () => { scale = 1; x = 0; y = 0; render(); };
    $$('[data-map-action]').forEach((button) => button.addEventListener("click", () => {
      const action = button.dataset.mapAction;
      if (action === "fit") fit();
      if (action === "in") { scale = Math.min(1.6, +(scale + .2).toFixed(2)); render(); }
      if (action === "out") { scale = Math.max(.8, +(scale - .2).toFixed(2)); render(); }
    }));
    frame.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "touch" || event.target.closest("a,button")) return;
      suppressClick = false;
      drag = { startX: event.clientX, startY: event.clientY, x, y };
    });
    frame.addEventListener("pointermove", (event) => {
      if (!drag) return;
      if (!suppressClick && Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)<5) return;
      suppressClick = true;
      frame.setPointerCapture(event.pointerId);
      x = drag.x + event.clientX - drag.startX;
      y = drag.y + event.clientY - drag.startY;
      render();
    });
    const end = () => { drag = null; };
    frame.addEventListener("pointerup", end);
    frame.addEventListener("pointercancel", end);
  }

  function clearDetail({ restoreFocus = false } = {}) {
    const panel = $("[data-detail-content]");
    const empty = $("[data-detail-empty]");
    if (!panel || !empty) return;
    panel.hidden = true;
    empty.hidden = false;
    $$('[data-content-link]').forEach((item) => item.classList.remove("is-selected"));
    $$('[data-content-item]').forEach((item) => item.classList.remove("is-selected"));
    $$('[data-exhibit]').forEach(item=>item.classList.remove("is-selected"));
    if (restoreFocus && lastTrigger?.isConnected) lastTrigger.focus();
  }

  function showDetail(key, { push = false, trigger = null } = {}) {
    const item = data.contents[key];
    const panel = $("[data-detail-content]");
    const empty = $("[data-detail-empty]");
    if (!item || !panel || !empty) return;
    if (trigger) lastTrigger = trigger;
    empty.hidden = true;
    panel.hidden = false;
    $("[data-detail-type]", panel).textContent = `${item.number}　${item.type}`;
    $("[data-detail-title]", panel).textContent = item.title;
    $("[data-detail-summary]", panel).textContent = item.summary;
    $("[data-detail-description]", panel).textContent = key === "event" ? data.eventStates[eventState].text : item.detail;
    const meta = $("[data-detail-meta]",panel);
    meta.hidden = !item.meta;
    meta.textContent = item.meta;
    const media = $("[data-detail-media]", panel);
    setMedia(media,key);
    const action = $("[data-detail-action]", panel);
    action.textContent = key === "event" ? "出展について問い合わせる" : item.action;
    action.href = `content.html?item=contact&from=${key}&source=${document.body.dataset.view}`;
    const pageLink = $("[data-detail-page-link]", panel);
    pageLink.href = `content.html?item=${key}&source=${document.body.dataset.view}${key==="event" ? "&event="+eventState : ""}`;
    $$('[data-content-link]').forEach((link) => link.classList.toggle("is-selected", link.dataset.contentLink === key));
    $$('[data-content-item]').forEach((row) => row.classList.toggle("is-selected", row.dataset.contentItem === key));
    $$('[data-exhibit]').forEach(part=>part.classList.toggle("is-selected",part.dataset.exhibit===key));
    if (push) {
      const method = history.state?.webBooth ? "replaceState" : "pushState";
      history[method]({ webBooth: true, key }, "", `#${data.instanceId}:${key}`);
    }
  }

  function setupEmbeddedDetails() {
    if (!$("[data-detail-content]")) return;
    openDetailFrom = (key,link) => {
      showDetail(key, { push: true, trigger: link });
      const close = $("[data-detail-close]");
      close.focus({preventScroll:true});
      const bounds = close.getBoundingClientRect();
      if (bounds.top < 0 || bounds.bottom > innerHeight) {
        $("[data-detail-content]").scrollIntoView({behavior:"instant",block:"start"});
      }
    };
    $$('[data-content-link]').forEach(link=>link.addEventListener("click",event=>{
      const key = link.dataset.contentLink;
      if (!Object.hasOwn(data.contents,key) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openDetailFrom(key,link);
    }));
    $("[data-detail-close]")?.addEventListener("click", () => {
      if (history.state?.webBooth) history.back();
      else {
        history.replaceState(null,"",location.pathname+location.search);
        clearDetail({ restoreFocus: true });
      }
    });
    window.addEventListener("popstate", (event) => {
      if (event.state?.webBooth && data.contents[event.state.key]) showDetail(event.state.key);
      else clearDetail({ restoreFocus: true });
    });
    const direct = location.hash.match(new RegExp(`^#${data.instanceId}:([a-z0-9-]+)$`));
    if (direct && Object.hasOwn(data.contents,direct[1]) && !$(`[data-content-item="${direct[1]}"]`)?.hidden) {
      showDetail(direct[1],{trigger:$(`.hotspot[data-content-link="${direct[1]}"]`)});
    }
  }

  function renderContentPage(key, { updateHistory = false } = {}) {
    if (!Object.hasOwn(data.contents,key)) key = "lm120";
    const item = data.contents[key] || data.contents.lm120;
    const root = $("[data-content-page]");
    if (!root) return;
    $("[data-page-type]", root).textContent = `${item.number}　${item.type}`;
    $("[data-page-title]", root).textContent = item.title;
    $("[data-page-summary]", root).textContent = item.summary;
    $("[data-page-description]", root).textContent = item.detail;
    $("[data-page-meta]", root).textContent = item.meta;
    const action = $("[data-page-action]", root);
    action.textContent = key === "event" ? "出展について問い合わせる" : item.action;
    action.href = `?item=contact&from=${key}&source=${params.get("source")==="standalone" ? "standalone" : "embedded"}`;
    $$('[data-page-item]').forEach((link) => {
      const active = link.dataset.pageItem === key;
      link.classList.toggle("is-active", active);
      if (active) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
    });
    const contact = $("[data-contact-handoff]", root);
    const instant = $("[data-instant-answer]", root);
    const video = $("[data-video-info]", root);
    const documentInfo = $("[data-document-info]", root);
    const eventInfo = $("[data-event-info]", root);
    contact.hidden = key !== "contact";
    instant.hidden = key !== "lm120";
    video.hidden = key !== "video";
    documentInfo.hidden = key !== "document";
    eventInfo.hidden = key !== "event";
    if (key === "event") {
      const state = params.get("event")==="none" ? data.eventStates.before
        : data.eventStates[params.get("event")] || data.eventStates.before;
      $("[data-page-description]", root).textContent = state.text;
      $("h3",eventInfo).textContent = state.title;
      $("p",eventInfo).textContent = "2027年2月18日〜19日／みなと産業交流館／ブースB-12";
    }
    setMedia($("[data-page-visual]",root),key);
    $("[data-case-info]",root).hidden = key!=="case";
    const facts = $("[data-page-facts]",root);
    facts.hidden = !item.specs;
    if (item.specs) {
      const rows = item.specs.map(([label,value])=>{
        const row = document.createElement("tr");
        const heading = document.createElement("th");
        heading.scope = "row";
        heading.textContent = label;
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(heading,cell);
        return row;
      });
      $("tbody",facts).replaceChildren(...rows);
    }
    $("[data-page-meta]", root).hidden = !item.meta || !!item.specs || key === "contact";
    $("[data-page-action]", root).hidden = key === "contact";
    const sourceKey = new URLSearchParams(location.search).get("from");
    const source = Object.hasOwn(data.contents,sourceKey) ? data.contents[sourceKey] : null;
    const sourceLabel = params.get("source")==="standalone" ? "単独ページ" : "企業サイト内ブース";
    $(".handoff-context",root).textContent = `引き継ぐ展示：${source?.title || data.contents.contact.title} ／ 流入元：${sourceLabel}`;
    if (updateHistory) history.pushState({ contentPage: true, key }, "", `?item=${key}`);
    document.title = `${item.title}｜朝凪搬送技研（架空）`;
  }

  function setupContentPage() {
    if (!$("[data-content-page]")) return;
    const initial = new URLSearchParams(location.search).get("item") || "lm120";
    renderContentPage(initial);
    $$('[data-page-item]').forEach((link) => link.addEventListener("click", (event) => {
      event.preventDefault();
      renderContentPage(link.dataset.pageItem, { updateHistory: true });
      $("[data-content-page]").focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    }));
    $("[data-handoff-form]")?.addEventListener("submit", event=>{
      event.preventDefault();
      $("[data-handoff-status]").textContent = "フォームへの引き継ぎ内容を確認しました。送信は行われません。";
    });
    window.addEventListener("popstate", () => renderContentPage(new URLSearchParams(location.search).get("item") || "lm120"));
  }

  setupTheme();
  setupMobileMenu();
  setupEventState();
  setupMap();
  fillOverview();
  setupEmbeddedDetails();
  setupContentPage();
})();
