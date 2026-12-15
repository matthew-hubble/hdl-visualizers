/* The bit layout as a picture, for the two visualizer pages.
   Plain script, no modules, so the pages also work when opened from disk.

   copyImage(btn, diagram, meta, name) paints the rows drawn inside `diagram`
   and the summary line under them in `meta`, puts the PNG on the clipboard, and
   says so on `btn`. A browser that will not take a picture is handed a file
   named after `name` instead.

   The picture is painted from the geometry the browser already worked out, so
   it is the diagram on screen rather than a second guess at it. */
"use strict";
var DiagramImage = (function(){

  const SCALE = 3;        // canvas pixels per CSS pixel
  const PAD = 16;         // white margin around the diagram, in CSS pixels

  const cs = el => window.getComputedStyle(el);
  const fontOf = s =>
    (s.fontStyle==="italic" ? "italic " : "") + (s.fontWeight||"400") + " " + s.fontSize + " " + s.fontFamily;

  // show `label` on a button for a second, ignoring anything asked meanwhile
  function flash(btn,label){
    if(!btn || btn._was) return;
    btn._was = btn.textContent;
    btn.textContent = label;
    setTimeout(() => { btn.textContent = btn._was; btn._was = null; }, 1000);
  }

  function paint(diagram,meta,name){
    const rows = diagram.querySelectorAll(".drow");
    if(!rows.length) return null;
    const cv = document.createElement("canvas");
    const g = cv.getContext && cv.getContext("2d");
    if(!g) return null;                                  // no canvas, no picture

    const box = diagram.getBoundingClientRect();
    const mbox = meta.getBoundingClientRect();
    const top = box.top, bottom = Math.max(box.bottom, mbox.bottom);
    const W = box.width + PAD*2, H = (bottom - top) + PAD*2;
    cv.width = Math.round(W * SCALE);
    cv.height = Math.round(H * SCALE);
    g.scale(SCALE, SCALE);
    g.fillStyle = "#FFFFFF";
    g.fillRect(0, 0, W, H);

    const ox = box.left - PAD, oy = top - PAD;
    const rect = el => {
      const r = el.getBoundingClientRect();
      return {x:r.left-ox, y:r.top-oy, w:r.width, h:r.height};
    };
    const line = (x,y,w,h,fill) => { g.fillStyle = fill; g.fillRect(x,y,w,h); };

    function fit(t,max){
      if(max <= 0 || g.measureText(t).width <= max) return t;
      let s = t;
      while(s.length > 1 && g.measureText(s+"…").width > max) s = s.slice(0,-1);
      return s + "…";
    }
    // canvas draws the text as written, so the transforms CSS applies come too
    function shown(t,s){
      if(s.textTransform === "uppercase") return t.toUpperCase();
      if(s.textTransform === "lowercase") return t.toLowerCase();
      if(s.textTransform === "capitalize")
        return t.replace(/\b\w/g, c => c.toUpperCase());
      return t;
    }
    // set the font and colour of `s`, ready to draw on the middle of a line
    function pen(s,align,spacing){
      g.font = fontOf(s);
      if("letterSpacing" in g) g.letterSpacing = spacing;
      g.fillStyle = s.color;
      g.textBaseline = "middle";
      g.textAlign = align;
    }
    /* The text of one element, on the middle of the line it sits on: the box
       less its own padding, which is what pushes a row label down to its row. */
    function text(el,align,inset){
      const s = cs(el);
      if(s.display === "none" || s.visibility === "hidden") return;
      const t = shown((el.textContent||"").trim(), s);
      if(!t) return;
      const r = rect(el);
      if(!r.w && !r.h) return;                           // an ancestor is hidden
      pen(s, align, s.letterSpacing==="normal" ? "0px" : s.letterSpacing);
      const edge = inset || 0;
      const x = align==="center" ? r.x + r.w/2 : align==="right" ? r.x + r.w - edge : r.x + edge;
      const y = r.y + (parseFloat(s.paddingTop) + r.h - parseFloat(s.paddingBottom)) / 2;
      g.fillText(align==="center" ? fit(t, r.w - edge*2) : t, x, y);
    }
    // the dashed edge a split field carries, and the hatch on pad
    function dotted(x,r,colour){
      g.save();
      g.strokeStyle = colour; g.globalAlpha = .65;
      g.lineWidth = 2; g.setLineDash([2,2]);
      g.beginPath(); g.moveTo(x, r.y); g.lineTo(x, r.y + r.h); g.stroke();
      g.restore();
    }
    function hatch(r){
      g.save();
      g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip();
      g.strokeStyle = "rgba(138,154,168,.45)"; g.lineWidth = 1;
      for(let k = -r.h; k < r.w; k += 5){
        g.beginPath();
        g.moveTo(r.x + k, r.y + r.h);
        g.lineTo(r.x + k + r.h, r.y);
        g.stroke();
      }
      g.restore();
    }

    // the caption over a variant: its name, then what kind of thing it is
    diagram.querySelectorAll(".dcap").forEach(cap => {
      const b = cap.querySelector("b");
      if(!b){ text(cap,"left"); return; }
      text(b,"left");
      const tail = cap.lastChild.nodeType === 3 ? cap.lastChild.textContent : "";
      if(!tail) return;
      const r = rect(cap), br = rect(b);
      pen(cs(cap), "left", "0px");
      g.fillText(tail, br.x + br.w, r.y + r.h/2);
    });

    rows.forEach(row => {
      const track = row.querySelector(".track");
      const ts = cs(track), tr = rect(track);
      line(tr.x, tr.y, tr.w, tr.h, ts.backgroundColor);
      row.querySelectorAll(".fseg").forEach(seg => {
        const s = cs(seg), r = rect(seg);
        line(r.x, r.y, r.w, r.h, s.backgroundColor);
        if(seg.classList.contains("pad")) hatch(r);
        if(parseFloat(s.borderLeftWidth) > 0) line(r.x, r.y, 1, r.h, s.borderLeftColor);
        if(seg.classList.contains("cl")) dotted(r.x + 1, r, s.color);
        if(seg.classList.contains("cr")) dotted(r.x + r.w - 1, r, s.color);
        seg.querySelectorAll(".ixs i").forEach(i => text(i,"left"));
        // its name, and under that the value it holds where the page shows one
        seg.querySelectorAll(".nm, .vl").forEach(label => text(label,"center",3));
      });
      g.strokeStyle = ts.borderTopColor;
      g.lineWidth = 1;
      g.strokeRect(tr.x + .5, tr.y + .5, tr.w - 1, tr.h - 1);

      row.querySelectorAll(".ticks i").forEach(t => {
        const s = cs(t), r = rect(t);
        if(!r.h) return;
        line(r.x, r.y, 1, r.h, s.borderLeftColor);
        if(parseFloat(s.borderRightWidth) > 0)
          line(r.x + r.w - 1, r.y, 1, r.h, s.borderRightColor);
      });
      // which bits the row is in front of it, and what they hold after it
      text(row.querySelector(".rlab"), "right");
      const held = row.querySelector(".rval");
      if(held) text(held,"left");
    });

    const keys = meta.querySelectorAll(".fkey");
    if(keys.length){
      const r = rect(keys[0]);
      pen(cs(keys[0]), "left", "0px");
      g.fillText([name].concat(Array.from(keys, k => k.textContent)).join("  ·  "),
                 r.x, r.y + r.h/2);
    }
    return cv;
  }

  const toBlob = cv => new Promise(res => cv.toBlob(res, "image/png"));

  async function copyImage(btn,diagram,meta,name){
    const cv = paint(diagram,meta,name);
    if(!cv){ flash(btn,"nothing to copy"); return; }
    if(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write){
      // a promise keeps the write inside the click, which some browsers insist on
      try{
        await navigator.clipboard.write([new ClipboardItem({"image/png": toBlob(cv)})]);
        flash(btn,"copied"); return;
      }catch(_){}
      try{
        await navigator.clipboard.write([new ClipboardItem({"image/png": await toBlob(cv)})]);
        flash(btn,"copied"); return;
      }catch(_){}
    }
    const a = document.createElement("a");                // hand over a file instead
    a.download = name.replace(/\W+/g,"_") + "-bits.png";
    a.href = cv.toDataURL("image/png");
    a.click();
    flash(btn,"saved png");
  }

  return {flash, copyImage};
})();
