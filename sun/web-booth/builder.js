(() => {
  "use strict";
  const { parts, partMap, contents, makeItems, mapLabel, exhibitGroups, itemsFromSaved,
    draftKey: STORAGE_KEY, publishedKey } = WEB_BOOTH_DATA;
  const scene = BOOTH_SCENE;
  const { columns: COLS, rows: ROWS, halfW: HALF_W, halfH: HALF_H,
    originX: ORIGIN_X, originY: ORIGIN_Y, point, node: svgNode, size: partSize } = scene;
  const categories = [
    ["all", "すべて"], ["display", "展示"], ["video", "動画"], ["explain", "説明"], ["document", "資料"], ["people", "人"], ["decor", "装飾"]
  ];
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = { items:[], selected:null, pending:null, category:"all", search:"", zoom:1, template:"product", dirty:false };
  let historyStack = [];
  let futureStack = [];
  let autosaveTimer = 0;
  let toastTimer = 0;

  const el = {
    board:$("[data-board]"), grid:$("[data-grid-layer]"), items:$("[data-item-layer]"), status:$("[data-board-status]"),
    list:$("[data-part-list]"), categories:$("[data-categories]"), search:$("[data-part-search]"),
    inspectorEmpty:$("[data-inspector-empty]"), inspector:$("[data-inspector-form]"), selectedName:$("[data-selected-name]"), selectedPosition:$("[data-selected-position]"),
    role:$("[data-role]"), content:$("[data-content]"), label:$("[data-label]"), alt:$("[data-alt]"), warning:$("[data-part-warning]"),
    undo:$("[data-undo]"), redo:$("[data-redo]"), saveState:$("[data-save-state]"), toast:$("[data-toast]"), name:$("#boothName")
  };

  function uid() { return `wb-${Date.now()}-${Math.random().toString(36).slice(2,7)}`; }
  function poly(points) { return points.map((p)=>`${p.x},${p.y}`).join(" "); }
  function snapshot() { return JSON.stringify({items:state.items,template:state.template,name:el.name.value,labelVersion:1}); }
  function restore(serialized) { const saved=JSON.parse(serialized); state.items=saved.items||[]; state.template=saved.template||"product"; el.name.value=saved.name||el.name.value; state.selected=null; state.pending=null; renderAll(); markDirty(); }
  function pushHistory() { historyStack.push(snapshot()); if(historyStack.length>60) historyStack.shift(); futureStack=[]; updateHistory(); }
  function updateHistory() { el.undo.disabled=!historyStack.length; el.redo.disabled=!futureStack.length; }
  function undo() { if(!historyStack.length)return; futureStack.push(snapshot()); restore(historyStack.pop()); showToast("直前の操作を元に戻しました。"); }
  function redo() { if(!futureStack.length)return; historyStack.push(snapshot()); restore(futureStack.pop()); showToast("操作をやり直しました。"); }
  function markDirty() { state.dirty=true; el.saveState.textContent="保存中"; el.saveState.classList.add("is-saving"); clearTimeout(autosaveTimer); autosaveTimer=setTimeout(save,800); }
  function save() { try{localStorage.setItem(STORAGE_KEY,snapshot());state.dirty=false;el.saveState.textContent="保存済み";el.saveState.classList.remove("is-saving");}catch(error){el.saveState.textContent="保存できません";} }
  function showToast(message) { clearTimeout(toastTimer); el.toast.textContent=message; el.toast.classList.add("is-visible"); toastTimer=setTimeout(()=>el.toast.classList.remove("is-visible"),2600); }

  function canPlace(candidate,row,col,rotation=candidate.rotation,ignoreId=candidate.id) {
    const test={...candidate,row,col,rotation}; const size=partSize(test);
    if(row<0||col<0||row+size.h>ROWS||col+size.w>COLS)return false;
    return !state.items.some((item)=>{if(item.id===ignoreId)return false;const other=partSize(item);return !(col+size.w<=item.col||item.col+other.w<=col||row+size.h<=item.row||item.row+other.h<=row);});
  }

  function renderGrid() {
    el.grid.replaceChildren();
    for(let row=0;row<ROWS;row+=1){for(let col=0;col<COLS;col+=1){
      const a=point(col,row),b=point(col+1,row),c=point(col+1,row+1),d=point(col,row+1);
      const cell=svgNode("polygon",{points:poly([a,b,c,d]),class:"grid-cell",tabindex:"0",role:"button","aria-label":`列${col+1}、行${row+1}`});
      cell.dataset.row=row;cell.dataset.col=col;
      cell.addEventListener("click",()=>{if(state.pending)placePart(state.pending,row,col);else clearSelection();});
      cell.addEventListener("keydown",(event)=>{if((event.key==="Enter"||event.key===" ")&&state.pending){event.preventDefault();placePart(state.pending,row,col);}});
      el.grid.append(cell);
    }}
  }

  function renderItems() {
    const focusedId = document.activeElement?.dataset.itemId;
    el.items.replaceChildren();
    scene.ordered(state.items).forEach((item)=>{
      const group=svgNode("g",{class:`item-group${state.selected===item.id?" is-selected":""}`,tabindex:"0",role:"button","aria-label":`${item.label}、列${item.col+1}、行${item.row+1}`});
      group.dataset.itemId=item.id;
      if (state.selected===item.id) group.append(scene.footprint(item,"#fce4cf","#bc570d"));
      group.append(scene.part(item));
      group.addEventListener("click",(event)=>{event.stopPropagation();selectItem(item.id);});
      group.addEventListener("keydown",(event)=>{
        if (event.ctrlKey || event.metaKey) return;
        event.stopPropagation();
        if (event.key==="Enter" || event.key===" ") {
          event.preventDefault();
          selectItem(item.id);
        } else handleItemKey(event,item.id);
      });
      group.addEventListener("pointerdown",(event)=>startPointerDrag(event,item.id));
      el.items.append(group);
      if (focusedId===item.id) group.focus({preventScroll:true});
    });
  }

  function renderCategories() {
    el.categories.replaceChildren(); categories.forEach(([id,name])=>{const button=document.createElement("button");button.type="button";button.textContent=name;button.setAttribute("role","tab");button.setAttribute("aria-selected",String(state.category===id));button.addEventListener("click",()=>{state.category=id;renderCategories();renderLibrary();});el.categories.append(button);});
  }
  function renderLibrary() {
    const query=state.search.trim().toLowerCase();el.list.replaceChildren();
    parts.filter((part)=>(state.category==="all"||part.category===state.category)&&(!query||part.name.toLowerCase().includes(query))).forEach((part)=>{
      const button=document.createElement("button");button.type="button";button.className="part-card";button.draggable=true;button.dataset.category=part.category;button.setAttribute("aria-pressed",String(state.pending===part.id));button.innerHTML=`<span class="part-thumb" aria-hidden="true"></span><span><strong>${part.name}</strong><small>${part.w}×${part.h}マス／${part.role==="decor"?"装飾":"内容を設定"}</small></span>`;
      button.addEventListener("click",()=>{state.pending=state.pending===part.id?null:part.id;state.selected=null;renderAll();setStatus(state.pending?`${part.name}を置くマスを選んでください。`:"パーツの選択を解除しました。");});
      button.addEventListener("dragstart",(event)=>{state.pending=part.id;event.dataTransfer.setData("text/plain",JSON.stringify({type:"part",partId:part.id}));event.dataTransfer.effectAllowed="copy";});
      $(".part-thumb",button).append(scene.thumbnail(part.id));
      el.list.append(button);
    });
  }

  function renderInspector() {
    const item=state.items.find((entry)=>entry.id===state.selected); if(!item){el.inspector.hidden=true;el.inspectorEmpty.hidden=false;return;}
    const part=partMap[item.partId];el.inspector.hidden=false;el.inspectorEmpty.hidden=true;el.selectedName.textContent=part.name;el.selectedPosition.textContent=`列${item.col+1}・行${item.row+1}・${item.rotation}度`;el.role.value=item.role||"";el.content.value=item.content||"";el.label.value=item.label||part.name;el.alt.value=item.alt||"";el.warning.hidden=item.role==="decor"||Boolean(item.role&&item.content);
    $(".part-thumb",el.inspector).replaceChildren(scene.thumbnail(item.partId));
    el.label.value = item.label ?? "";
  }
  function renderAll() { renderCategories();renderLibrary();renderGrid();renderItems();renderInspector();updateHistory(); }
  function setStatus(message,error=false){el.status.textContent=message;el.status.classList.toggle("is-error",error);}
  function selectItem(id){state.selected=id;state.pending=null;renderAll();const item=state.items.find((entry)=>entry.id===id);if(item)setStatus(`${item.label}を選択中です。右側で内容と位置を編集できます。`);}
  function clearSelection(){state.selected=null;state.pending=null;renderAll();setStatus("パーツを選ぶか、配置済みのパーツを選択してください。");}

  function placePart(partId,row,col){const part=partMap[partId];const candidate={id:uid(),partId,row,col,rotation:0,role:part.role,content:part.content,label:mapLabel({partId,content:part.content}),alt:part.alt};if(!canPlace(candidate,row,col,0,null)){setStatus(`${part.name}はその位置に置けません。重なりまたは盤面の範囲を確認してください。`,true);showInvalid(row,col);return;}pushHistory();state.items.push(candidate);state.selected=candidate.id;state.pending=null;renderAll();markDirty();setStatus(`${part.name}を配置しました。`);}
  function moveSelected(dr,dc){const item=state.items.find((entry)=>entry.id===state.selected);if(!item)return;const row=item.row+dr,col=item.col+dc;if(!canPlace(item,row,col)){setStatus(`${item.label}はその位置へ移動できません。空いているマスへ移動してください。`,true);showInvalid(row,col);return;}pushHistory();item.row=row;item.col=col;renderAll();markDirty();setStatus(`${item.label}を移動しました。`);}
  function moveItemTo(id,row,col){const item=state.items.find((entry)=>entry.id===id);if(!item||!canPlace(item,row,col)){setStatus("移動先に別のパーツがあるか、盤面の範囲外です。",true);showInvalid(row,col);return;}if(item.row===row&&item.col===col)return;pushHistory();item.row=row;item.col=col;state.selected=id;renderAll();markDirty();setStatus(`${item.label}を移動しました。`);}
  function rotateSelected(){const item=state.items.find((entry)=>entry.id===state.selected);if(!item)return;const next=(item.rotation+90)%360;if(!canPlace(item,item.row,item.col,next)){setStatus("向きを変えると他のパーツまたは盤面の範囲と重なります。",true);return;}pushHistory();item.rotation=next;renderAll();markDirty();setStatus(`${item.label}の向きを${next}度に変更しました。`);}
  function duplicateSelected(){const source=state.items.find((entry)=>entry.id===state.selected);if(!source)return;const candidates=[[source.row,source.col+1],[source.row+1,source.col],[source.row,source.col-1],[source.row-1,source.col]];const spot=candidates.find(([r,c])=>canPlace({...source,id:null},r,c,source.rotation,null));if(!spot){setStatus("複製したパーツを置ける空きがありません。",true);return;}pushHistory();const item={...source,id:uid(),row:spot[0],col:spot[1]};state.items.push(item);state.selected=item.id;renderAll();markDirty();setStatus(`${source.label}を複製しました。`);}
  function deleteSelected(){const index=state.items.findIndex((entry)=>entry.id===state.selected);if(index<0)return;pushHistory();const [removed]=state.items.splice(index,1);state.selected=null;renderAll();markDirty();setStatus(`${removed.label}を削除しました。`);}
  function showInvalid(row,col){const cell=el.grid.querySelector(`[data-row="${Math.max(0,Math.min(ROWS-1,row))}"][data-col="${Math.max(0,Math.min(COLS-1,col))}"]`);if(cell){cell.classList.add("is-invalid");setTimeout(()=>cell.classList.remove("is-invalid"),900);}}
  function handleItemKey(event,id){if(state.selected!==id)state.selected=id;if(event.key==="ArrowUp"){event.preventDefault();moveSelected(-1,0);}if(event.key==="ArrowDown"){event.preventDefault();moveSelected(1,0);}if(event.key==="ArrowLeft"){event.preventDefault();moveSelected(0,-1);}if(event.key==="ArrowRight"){event.preventDefault();moveSelected(0,1);}if(event.key.toLowerCase()==="r"){event.preventDefault();rotateSelected();}if(event.key==="Delete"||event.key==="Backspace"){event.preventDefault();deleteSelected();}}

  function svgPointFromEvent(event){const pointObj=el.board.createSVGPoint();pointObj.x=event.clientX;pointObj.y=event.clientY;return pointObj.matrixTransform(el.board.getScreenCTM().inverse());}
  function cellFromPoint(p){const dx=p.x-ORIGIN_X,dy=p.y-ORIGIN_Y;return{col:Math.floor((dx/HALF_W+dy/HALF_H)/2),row:Math.floor((dy/HALF_H-dx/HALF_W)/2)};}
  function startPointerDrag(event,id) {
    if (event.button!==0) return;
    const target = event.currentTarget;
    const start = svgPointFromEvent(event);
    const item = state.items.find(entry => entry.id === id);
    let destination;
    target.setPointerCapture(event.pointerId);
    function move(e) {
      const p = svgPointFromEvent(e);
      if (Math.hypot(p.x-start.x,p.y-start.y)<5 && !destination) return;
      const origin = point(item.col+.5,item.row+.5);
      destination = cellFromPoint({x:origin.x+p.x-start.x,y:origin.y+p.y-start.y});
      const {row,col} = destination;
      const valid = canPlace(item,row,col);
      paintTarget(row,col,valid);
      setStatus(valid ? `列${col+1}・行${row+1}へ移動` : "この場所には移動できません。", !valid);
    }
    function end(e) {
      target.removeEventListener("pointermove",move);
      target.removeEventListener("pointerup",end);
      target.removeEventListener("pointercancel",end);
      paintTarget();
      if (e.type==="pointercancel") return;
      if (destination) moveItemTo(id,destination.row,destination.col);
      else selectItem(id);
    }
    target.addEventListener("pointermove",move);
    target.addEventListener("pointerup",end);
    target.addEventListener("pointercancel",end);
  }

  function paintTarget(row,col,valid) {
    $$(".grid-cell.is-target,.grid-cell.is-invalid",el.grid).forEach(cell => cell.classList.remove("is-target","is-invalid"));
    el.grid.querySelector(`[data-row="${row}"][data-col="${col}"]`)?.classList.add(valid ? "is-target" : "is-invalid");
  }

  function applyTemplate(key){pushHistory();state.template=key;state.items=makeItems(key);state.selected=state.items[0]?.id||null;state.pending=null;renderAll();markDirty();$("[data-template-dialog]").close();showToast("ひな形を読み込みました。配置と内容を変更できます。");}
  function runChecks() {
    const contentItems = state.items.filter(item=>item.role!=="decor");
    const destinations = { product:["lm120","vi40"], video:["video"], case:["case"],
      document:["document"], contact:["contact"], event:["event"] };
    const checks = [
      ["操作パーツの役割と公開内容",contentItems.find(item=>!destinations[item.role]?.includes(item.content))],
      ["マップ上の名称",state.items.find(item=>!item.label?.trim())],
      ["画像を使えないときの説明",state.items.find(item=>!item.alt?.trim())]
    ];
    const issues = checks.map(([label,target])=>({
      label,target,ok:!target,
      detail:target ? `${partMap[target.partId].name}の設定を確認してください。` : "設定済みです。"
    }));
    const distinct = new Set(contentItems.map(item=>item.content).filter(key=>Object.hasOwn(contents,key)));
    const groups = exhibitGroups(state.items);
    const numbers = new Set();
    const repeated = groups.find(({key})=>{
      const number = contents[key].number;
      if (numbers.has(number)) return true;
      numbers.add(number);
      return false;
    });
    const shared = groups.filter(group=>group.parts.length>1).length;
    issues.push({ok:!repeated,target:repeated?.representative,label:"同じ番号の札が2つないか",
      detail:repeated ? `番号${contents[repeated.key].number}が別の展示と重複しています。`
        : shared ? `${shared}件の展示で複数のパーツが1枚の札を共有します。` : "展示ごとに札は1枚です。"});
    const furniture = new Set(parts.map(part=>part.name));
    const remaining = groups.flatMap(group=>group.parts).find(item=>furniture.has(item.label?.trim()));
    issues.push({ok:!remaining,target:remaining,label:"札が家具の名前のままになっていないか",
      detail:remaining ? `「${remaining.label}」を「${mapLabel(remaining)}」など展示内容が分かる名前に変更してください。`
        : "家具の初期名が残っている公開パーツはありません。"});
    issues.push({ok:distinct.size>0,label:"マップと内容一覧",detail:`一覧に表示する公開内容は${distinct.size}件です。`});
    issues.push({ok:distinct.has("contact"),label:"問い合わせへの引継ぎ",
      detail:distinct.has("contact") ? "相談の入口があります。" : "問い合わせパーツを追加してください。"});
    return issues;
  }

  function openChecks() {
    const dialog = $("[data-check-dialog]");
    const list = $("[data-check-list]",dialog);
    const issues = runChecks();
    list.replaceChildren();
    for (const issue of issues) {
      const row = document.createElement("li");
      row.classList.toggle("is-error",!issue.ok);
      const icon = document.createElement("span");
      icon.className = "check-icon";
      icon.textContent = issue.ok ? "✓" : "!";
      const copy = document.createElement("span");
      const label = document.createElement("strong");
      label.textContent = issue.label;
      copy.append(label,document.createElement("br"),issue.detail);
      row.append(icon,copy);
      if (issue.target) {
        const fix = document.createElement("button");
        fix.type = "button";
        fix.textContent = "修正する";
        fix.addEventListener("click",()=>{
          dialog.close();
          selectItem(issue.target.id);
          el.role.focus();
        });
        row.append(fix);
      }
      list.append(row);
    }
    const errors = issues.filter(issue=>!issue.ok).length;
    $("[data-check-ok]",dialog).textContent = issues.length-errors;
    $("[data-check-errors]",dialog).textContent = errors;
    $("[data-check-count]",dialog).textContent = new Set(state.items.filter(item=>item.role!=="decor" && item.content).map(item=>item.content)).size;
    $("[data-publish]",dialog).disabled = errors>0;
    dialog.showModal();
  }
  function previewUrl(anchor = "") {
    return `index.html?${new URLSearchParams({preview:snapshot()})}${anchor}`;
  }

  function openPreview() {
    $("[data-preview-frame]").src = previewUrl();
    $("[data-preview-dialog]").showModal();
  }

  function setView(mode) {
    const visitor = mode==="visitor";
    const frame = $("[data-live-preview]");
    frame.hidden = !visitor;
    $("[data-board-surface]").hidden = visitor;
    if (visitor) frame.src = previewUrl("#booth-stage");
    for (const button of $$("[data-fit],[data-zoom-in],[data-zoom-out]")) button.disabled = visitor;
    for (const button of $$("[data-view-mode]")) {
      const selected = button.dataset.viewMode===mode;
      button.classList.toggle("is-active",selected);
      button.setAttribute("aria-pressed",String(selected));
    }
  }

  function bind(){
    el.search.addEventListener("input",(event)=>{state.search=event.target.value;renderLibrary();});el.name.addEventListener("input",markDirty);el.undo.addEventListener("click",undo);el.redo.addEventListener("click",redo);
    $$('[data-move]').forEach((button)=>button.addEventListener("click",()=>{const moves={up:[-1,0],down:[1,0],left:[0,-1],right:[0,1]};moveSelected(...moves[button.dataset.move]);}));
    $("[data-rotate]").addEventListener("click",rotateSelected);$("[data-duplicate]").addEventListener("click",duplicateSelected);$("[data-delete]").addEventListener("click",deleteSelected);$("[data-clear]").addEventListener("click",clearSelection);
    const fields = [[el.role,"role"],[el.content,"content"],[el.label,"label"],[el.alt,"alt"]];
    for (const [input,key] of fields) {
      input.addEventListener("change",()=>{
        const item = state.items.find(entry=>entry.id===state.selected);
        if (!item || item[key]===input.value) return;
        pushHistory();
        item[key] = input.value;
        if (item.role==="decor") {
          item.content = "";
          item.label = mapLabel(item);
        }
        if (key==="content") item.label = mapLabel(item);
        renderItems();
        renderInspector();
        markDirty();
        const frame = $("[data-live-preview]");
        if (!frame.hidden) frame.src = previewUrl("#booth-stage");
      });
    }
    $("[data-template-open]").addEventListener("click",()=>$("[data-template-dialog]").showModal());$("[data-template-close]").addEventListener("click",()=>$("[data-template-dialog]").close());$$('[data-template]').forEach((button)=>button.addEventListener("click",()=>applyTemplate(button.dataset.template)));
    $("[data-check]").addEventListener("click",openChecks);
    $("[data-check-close]").addEventListener("click",()=>$("[data-check-dialog]").close());
    $("[data-check-preview]").addEventListener("click",()=>{$("[data-check-dialog]").close();openPreview();});
    $("[data-publish]").addEventListener("click",()=>{
      if (runChecks().some(issue=>!issue.ok)) return;
      try {
        localStorage.setItem(publishedKey,snapshot());
        save();
        $("[data-check-dialog]").close();
        setStatus("このブラウザに公開版を保存しました。");
        showToast("このブラウザに公開版を保存しました。");
      } catch {
        $("[data-check-dialog]").close();
        showToast("公開版を保存できませんでした。プレビューは引き続き使えます。");
      }
    });
    $("[data-preview]").addEventListener("click",openPreview);$("[data-preview-close]").addEventListener("click",()=>$("[data-preview-dialog]").close());$$('[data-preview-size]').forEach((button)=>button.addEventListener("click",()=>{const mobile=button.dataset.previewSize==="mobile";$("[data-preview-frame]").classList.toggle("is-mobile",mobile);$$('[data-preview-size]').forEach((item)=>item.classList.toggle("is-active",item===button));}));
    $$("[data-view-mode]").forEach(button => button.addEventListener("click", () => setView(button.dataset.viewMode)));
    const zoom = (value) => {
      state.zoom = value;
      const w = scene.width/value, h = scene.height/value;
      el.board.setAttribute("viewBox",`${(scene.width-w)/2} ${(scene.height-h)/2} ${w} ${h}`);
    };
    $("[data-fit]").addEventListener("click",()=>zoom(1));
    $("[data-zoom-in]").addEventListener("click",()=>zoom(Math.min(1.45,state.zoom+.15)));
    $("[data-zoom-out]").addEventListener("click",()=>zoom(Math.max(.75,state.zoom-.15)));
    el.board.addEventListener("dragover",(event)=>{
      event.preventDefault();
      const {row,col} = cellFromPoint(svgPointFromEvent(event));
      if (!state.pending) return;
      const valid = canPlace({partId:state.pending,rotation:0},row,col,0,null);
      event.dataTransfer.dropEffect = valid ? "copy" : "none";
      paintTarget(row,col,valid);
      setStatus(valid ? `列${col+1}・行${row+1}へ配置` : "空いているマスを選んでください。", !valid);
    });
    el.board.addEventListener("drop",(event)=>{
      event.preventDefault();
      let payload;
      try { payload=JSON.parse(event.dataTransfer.getData("text/plain")); } catch { return; }
      const {row,col} = cellFromPoint(svgPointFromEvent(event));
      paintTarget();
      if(payload.type==="part" && partMap[payload.partId]) placePart(payload.partId,row,col);
    });
    document.addEventListener("dragend",()=>paintTarget());
    document.addEventListener("keydown",(event)=>{if(event.target.matches("input,textarea,select"))return;const mod=event.ctrlKey||event.metaKey;if(mod&&event.key.toLowerCase()==="z"){event.preventDefault();event.shiftKey?redo():undo();}else if(mod&&event.key.toLowerCase()==="y"){event.preventDefault();redo();}else if(event.key==="Escape")clearSelection();else if(state.selected)handleItemKey(event,state.selected);});
  }

  function init() {
    let loaded = false;
    try {
      const draft = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(draft?.items)) {
        state.items = itemsFromSaved(draft).filter(item => item && Object.hasOwn(partMap,item.partId));
        state.template = draft.template || "product";
        el.name.value = draft.name || el.name.value;
        loaded = true;
      }
    } catch { /* start with a template */ }
    if (!loaded) state.items = makeItems("product");
    state.selected = state.items.find(item=>item.partId==="conveyor")?.id || state.items[0]?.id || null;
    el.board.setAttribute("viewBox",`0 0 ${scene.width} ${scene.height}`);
    $("[data-floor-layer]").append(scene.floor());
    for (const button of $$("[data-template]")) {
      $(".template-preview",button).replaceChildren(scene.scene(makeItems(button.dataset.template)));
    }
    bind();
    renderAll();
    if (!loaded) $("[data-template-dialog]").showModal();
  }
  init();
})();
