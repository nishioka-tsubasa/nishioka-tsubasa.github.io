(() => {
  "use strict";
  const { partMap } = window.WEB_BOOTH_DATA;
  const width = 820;
  const height = 488;
  const originX = 366;
  const originY = 151;
  const halfW = 51;
  const halfH = 25.5;
  const columns = 7;
  const rows = 5;
  const ink = "#25433e";
  const steel = ["#eff4f2", "#9eaeaa", "#c3d0cc"];
  const dark = ["#365553", "#203a3b", "#284748"];
  const green = ["var(--scene-accent, #408a77)", "var(--scene-shade, #226456)", "#367165"];
  const timber = ["#d7b38c", "#a47c59", "#be936e"];
  const paper = ["#fffdf6", "#a8b7b2", "#d5e0dc"];

  function node(name, attrs = {}) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", name);
    Object.entries(attrs).forEach(([key, value]) => element.setAttribute(key, value));
    return element;
  }

  function point(x, y, z = 0) {
    return { x: originX + (x - y) * halfW, y: originY + (x + y) * halfH - z };
  }

  function polygon(points, fill, stroke = ink, strokeWidth = 1.45) {
    return node("polygon", { points: points.map(p => `${p.x},${p.y}`).join(" "),
      fill, stroke, "stroke-width": strokeWidth, "stroke-linejoin": "round" });
  }

  function size(item) {
    const { w, h } = partMap[item.partId];
    return item.rotation % 180 ? { w: h, h: w } : { w, h };
  }

  function ordered(items) {
    return items.filter(item => partMap[item.partId]).slice().sort((a, b) =>
      (a.col + a.row + size(a).w + size(a).h) - (b.col + b.row + size(b).w + size(b).h));
  }

  function footprint(item, fill, stroke = ink) {
    const { w, h } = size(item);
    const { col, row } = item;
    return polygon([point(col,row),point(col+w,row),point(col+w,row+h),point(col,row+h)], fill, stroke);
  }

  // A consistently lit projection. Turn the model in floor coordinates before
  // projecting it, so the details and the occupied cells turn together.
  function model(group, item) {
    const { w, h } = partMap[item.partId];
    function project(x, y, z = 0) {
      const turns = [[x,y], [h-y,x], [w-x,h-y], [y,w-x]];
      const [u, v] = turns[item.rotation / 90 % 4] || turns[0];
      return point(item.col + u, item.row + v, z);
    }
    function box(x, y, dx, dy, z, dz, colors = steel) {
      const local = [[x,y], [x+dx,y], [x+dx,y+dy], [x,y+dy]];
      const low = local.map(([u,v]) => project(u,v,z));
      const high = local.map(([u,v]) => project(u,v,z+dz));
      const front = low.reduce((a, p, i) => p.y > low[a].y ? i : a, 0);
      const left = (front + 1) % 4;
      const right = (front + 3) % 4;
      group.append(polygon([low[left], low[front], high[front], high[left]], colors[2]),
        polygon([low[right], low[front], high[front], high[right]], colors[1]), polygon(high, colors[0]));
    }
    function face(vertices, fill, stroke = ink) {
      group.append(polygon(vertices.map(args => project(...args)), fill, stroke, 1));
    }
    function ellipse(x, y, z, rx, ry, fill, stroke = ink) {
      const p = project(x,y,z);
      group.append(node("ellipse", { cx:p.x, cy:p.y, rx, ry, fill, stroke, "stroke-width":1.3 }));
    }
    return { box, face, ellipse };
  }

  function bench({box}, w = 1.8, h = .65, z = 32) {
    for (const x of [.17, w]) for (const y of [.21, h]) box(x,y,.08,.09,0,z,dark);
    box(.1,.13,w,h,z,8,steel);
  }

  function monitor(m, w, h) {
    const { box, face } = m;
    box(.18,.29,w-.36,.42,0,5,dark);
    box(w/2-.065,.48,.13,.14,4,h-15,steel);
    box(.12,.36,w-.24,.15,h-40,47,dark);
    face([[.18,.514,h-36],[w-.18,.514,h-36],[w-.18,.514,h+2],[.18,.514,h+2]], "#507775");
    face([[w/2-.10,.516,h-27],[w/2+.13,.516,h-17],[w/2-.10,.516,h-7]], "#fffdf6", "none");
  }

  function panel({ box, face }, w, base, rise) {
    box(.12,.25,w-.24,.54,0,base,steel);
    box(.09,.34,w-.18,.11,base,rise,paper);
    const faceY = .452;
    face([[.17,faceY,base+rise-17],[w-.17,faceY,base+rise-17],[w-.17,faceY,base+rise-7],[.17,faceY,base+rise-7]], "#438b7b", "none");
    for (const offset of [23,30,37]) {
      face([[.17,faceY,base+rise-offset],[w-.22,faceY,base+rise-offset],[w-.22,faceY,base+rise-offset-2],[.17,faceY,base+rise-offset-2]], "#8ea8a0", "none");
    }
  }

  function person({ box, ellipse }, uniform) {
    box(.30,.45,.13,.22,0,7,dark);
    box(.53,.45,.13,.22,0,7,dark);
    box(.31,.44,.12,.16,6,18,dark);
    box(.53,.44,.12,.16,6,18,dark);
    box(.28,.35,.39,.29,22,21,uniform);
    box(.20,.39,.11,.12,22,18,uniform);
    box(.65,.39,.11,.12,22,18,uniform);
    ellipse(.48,.46,52,9,10,"#d9a686");
    ellipse(.48,.43,57,9,5,"#2b3937");
    box(.56,.65,.075,.018,34,6,paper);
  }

  const art = {
    conveyor(m) {
      bench(m);
      m.box(.11,.22,1.78,.5,39,10,green);
      m.box(.16,.26,1.68,.42,48,3,dark);
      for (const x of [.29,.67,1.05,1.43]) m.box(x,.31,.24,.29,50,2,steel);
      m.box(1.45,.72,.28,.16,19,17,steel);
    },
    inspection({box}) {
      box(.10,.12,.79,.76,0,11,steel);
      box(.15,.16,.70,.66,11,14,green);
      box(.16,.21,.12,.54,25,39,steel);
      box(.70,.21,.12,.54,25,39,steel);
      box(.26,.21,.45,.49,23,7,dark);
      box(.13,.21,.72,.55,63,12,steel);
      box(.38,.35,.21,.22,51,12,dark);
      box(.56,.75,.23,.11,48,10,dark);
    },
    demo(m) {
      bench(m);
      m.box(.26,.27,1.28,.38,40,4,dark);
      for (const x of [.38,.83,1.28]) m.box(x,.34,.22,.21,43,9,timber);
      m.box(1.59,.26,.22,.38,40,12,green);
    },
    pedestal({box}) {
      box(.17,.16,.65,.65,0,35,steel);
      box(.11,.10,.77,.77,35,5,green);
      box(.27,.22,.43,.52,40,13,dark);
      box(.35,.26,.26,.39,53,5,steel);
    },
    wallMonitor(m) { monitor(m,2,88); },
    standMonitor(m) { monitor(m,1,72); },
    largePanel(m) { panel(m,2,3,88); },
    tablePanel(m) { panel(m,1,19,44); },
    eventSign(m) {
      panel(m,1,4,81);
      m.face([[.31,.454,49],[.55,.454,49],[.55,.454,64],[.31,.454,64]], "#438b7b");
      m.face([[.46,.454,44],[.70,.454,44],[.70,.454,59],[.46,.454,59]], "#fffdf6");
    },
    catalog({box}) {
      box(.15,.23,.67,.53,0,6,dark);
      box(.17,.23,.08,.48,6,52,steel);
      box(.73,.23,.08,.48,6,52,steel);
      for (const z of [12,27,42]) {
        box(.23,.32,.50,.40,z,4,steel);
        box(.28,.45,.41,.22,z+4,10,paper);
        box(.28,.65,.41,.08,z+5,4,green);
      }
    },
    download({box,face}) {
      box(.23,.26,.53,.50,0,5,dark);
      box(.33,.36,.33,.27,5,42,steel);
      box(.22,.24,.56,.5,47,6,dark);
      face([[.28,.30,53.1],[.72,.30,53.1],[.72,.65,53.1],[.28,.65,53.1]], "#89b8aa");
    },
    reception({box}) {
      box(.13,.13,1.72,.68,0,36,green);
      box(.10,.08,1.79,.76,36,7,paper);
      box(.52,.38,.42,.29,43,2,steel);
      box(1.28,.23,.32,.28,43,9,dark);
    },
    engineer(m) { person(m,green); },
    guide(m) { person(m,["#d29c77","#96684e","#ae7e62"]); },
    table({box}) {
      box(.78,.38,.18,.24,0,34,dark);
      box(.25,.12,1.38,.75,33,6,timber);
      box(.62,.29,.34,.28,39,2,paper);
    },
    chair({box}) {
      for (const x of [.25,.62]) for (const y of [.23,.61]) box(x,y,.07,.07,0,20,dark);
      box(.21,.19,.52,.54,20,5,green);
      box(.22,.15,.50,.09,25,20,green);
    },
    plant({box,ellipse}) {
      box(.32,.32,.36,.36,0,16,timber);
      ellipse(.50,.50,18,13,7,"#776959");
      ellipse(.38,.47,34,10,19,"#5c9571");
      ellipse(.63,.49,35,11,18,"#4a815e");
      ellipse(.51,.49,44,10,19,"#78a781");
      ellipse(.55,.60,27,12,12,"#377157");
    },
    light({box,ellipse}) {
      box(.32,.33,.37,.38,0,7,dark);
      box(.44,.42,.10,.14,7,21,steel);
      ellipse(.51,.48,31,13,12,"#f5daa2");
    }
  };

  function part(item) {
    const group = node("g", { "data-sprite": item.partId, "data-rotation": item.rotation });
    const shadow = footprint(item, "#27483d", "none");
    shadow.setAttribute("opacity",".14");
    shadow.setAttribute("transform","translate(5 7)");
    group.append(shadow);
    art[item.partId](model(group,item));
    return group;
  }

  function floor() {
    const group = node("g", { "aria-hidden":"true" });
    const corners = [point(0,0), point(columns,0), point(columns,rows), point(0,rows)];
    const lowered = corners.map(p => ({x:p.x, y:p.y+13}));
    const shadow = polygon(lowered,"#22463d","none");
    shadow.setAttribute("transform","translate(12 12)");
    shadow.setAttribute("opacity",".14");
    group.append(shadow, polygon([corners[2],corners[3],lowered[3],lowered[2]],"#c4d2cb"),
      polygon([corners[1],corners[2],lowered[2],lowered[1]],"#a5b9b0"),polygon(corners,"#f6f8f4"));
    group.append(polygon([point(0,0),point(columns,0),point(columns,0,98),point(0,0,98)],"#cbdcd5"),
      polygon([point(0,0),point(0,rows),point(0,rows,98),point(0,0,98)],"#e0eae4"),
      polygon([point(0,0,98),point(columns,0,98),point(columns,-.12,98),point(-.12,-.12,98)],"#f7faf7"),
      polygon([point(0,0,98),point(0,rows,98),point(-.12,rows,98),point(-.12,-.12,98)],"#f7faf7"),
      polygon([point(0,4.52,57),point(0,1.32,57),point(0,1.32,80),point(0,4.52,80)],"var(--scene-shade, #226456)"),
      polygon([point(2.7,2.9,.12),point(4.7,2.9,.12),point(4.7,4.7,.12),point(2.7,4.7,.12)],"var(--scene-rug, #dcebe4)","none"));
    const sign = point(0,4.26,64);
    const title = node("text",{ x:sign.x, y:sign.y, transform:"skewY(-26.565)", fill:"#fff",
      "font-size":"15","font-weight":"700" });
    title.setAttribute("y", sign.y + sign.x * .5);
    title.textContent = "朝凪搬送技研";
    group.append(title);
    return group;
  }

  function scene(items) {
    const svg = node("svg", { class:"shared-scene", viewBox:`0 0 ${width} ${height}`, "aria-hidden":"true" });
    svg.append(floor(), ...ordered(items).map(part));
    return svg;
  }

  function thumbnail(partId) {
    const svg = node("svg", { class:"part-art", "aria-hidden":"true" });
    const sprite = part({partId, col:0, row:0, rotation:0});
    svg.append(sprite);
    const { w, h } = partMap[partId];
    svg.setAttribute("viewBox", `${originX - h*halfW - 9} 48 ${(w+h)*halfW + 22} ${originY+(w+h)*halfH-28}`);
    return svg;
  }

  window.BOOTH_SCENE = { width, height, originX, originY, halfW, halfH, columns, rows,
    point, node, polygon, size, footprint, ordered, part, floor, scene, thumbnail };
})();
