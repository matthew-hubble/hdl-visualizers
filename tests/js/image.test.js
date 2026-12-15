/* Click the copy-image button on each visualizer, read the PNG back off the
   clipboard, and check it is a real picture of the diagram. */
const {chromium} = require("playwright");
const fs = require("fs");

const {PAGE_URL, RDL_PAGE_URL, reporter, OUT} = require("./support/harness");
const path = require("path");

const shotPath = name => path.join(OUT, "image", name + ".png");
require("fs").mkdirSync(path.join(OUT, "image"), {recursive:true});
const report = reporter("image");
const ok = report.ok;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({viewport:{width:1320,height:1400}, deviceScaleFactor:2});
  await ctx.grantPermissions(["clipboard-read","clipboard-write"]);
  const errs=[];
  async function open(url){
    const page = await ctx.newPage();
    page.on("pageerror",e=>errs.push(e.message));
    /* a web font that did not arrive is logged as an error too, and no check here turns
       on whether the font service was reachable */
    page.on("console", m => {
      if(m.type()==="error" && !/^Failed to load resource/.test(m.text()))
        errs.push("console: " + m.text());
    });
    await page.goto(url);
    await page.waitForTimeout(1200);
    return page;
  }

  // what the button should be capturing
  const geometry = page => page.evaluate(() => {
    const d = document.getElementById("diagram").getBoundingClientRect();
    const m = document.getElementById("dmeta").getBoundingClientRect();
    return {w: d.width + 32, h: (Math.max(d.bottom, m.bottom) - d.top) + 32,
            rows: document.querySelectorAll(".drow").length};
  });

  /* `probes` are selectors of things drawn in the diagram. Each comes back as the share of
     the picture, inside the box the first such element has on screen, that is not the
     ground colour there: the ink of whatever was painted in it. */
  async function grab(p,name,probes){
    // leave a marker, so the picture the last grab left cannot be read as this one
    await p.evaluate(() => navigator.clipboard.writeText("no picture yet"));
    await p.click("#copyimg");
    const shot = await p.evaluate(async probes => {
      /* copyImage paints, encodes and writes without saying when it is done, and how long
         that takes goes with the size of the diagram and the load on the machine. Wait for
         the picture to arrive rather than guessing at it. */
      const deadline = Date.now() + 10000;
      let items, types;
      for(;;){
        items = await navigator.clipboard.read();
        types = [].concat.apply([], items.map(i => i.types));
        if(types.indexOf("image/png") >= 0 || Date.now() > deadline) break;
        await new Promise(r => setTimeout(r,50));
      }
      if(types.indexOf("image/png") < 0) return {types};
      const blob = await items[0].getType("image/png");
      const url = URL.createObjectURL(blob);
      const img = new Image();
      await new Promise((res,rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const cv = document.createElement("canvas");
      cv.width = img.naturalWidth; cv.height = img.naturalHeight;
      const g = cv.getContext("2d");
      g.drawImage(img,0,0);
      const px = g.getImageData(0,0,cv.width,cv.height).data;
      let nonWhite = 0;
      const colours = {};
      for(let i=0;i<px.length;i+=4){
        const k = px[i]+","+px[i+1]+","+px[i+2];
        if(k !== "255,255,255") nonWhite++;
        colours[k] = (colours[k]||0) + 1;
      }
      const top = Object.keys(colours).sort((a,b)=>colours[b]-colours[a]).slice(0,12);
      URL.revokeObjectURL(url);
      const from = document.getElementById("diagram").getBoundingClientRect();
      const inked = probes.map(sel => {
        const r = document.querySelector("#diagram " + sel).getBoundingClientRect();
        const x0 = Math.round((r.left - from.left + 16) * 3), x1 = Math.round((r.right - from.left + 16) * 3);
        const y0 = Math.round((r.top - from.top + 16) * 3), y1 = Math.round((r.bottom - from.top + 16) * 3);
        const seen = {};
        for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++){
          const i = (y*cv.width + x) * 4;
          const k = px[i]+","+px[i+1]+","+px[i+2];
          seen[k] = (seen[k]||0) + 1;
        }
        const area = (x1-x0) * (y1-y0);
        return area ? 1 - Math.max.apply(null, Object.values(seen)) / area : 0;
      });
      return {types, w:img.naturalWidth, h:img.naturalHeight, bytes:blob.size,
              ink:nonWhite/(px.length/4), palette:top, inked,
              data: cv.toDataURL("image/png").slice(0,40)};
    }, probes || []);
    if(shot.w){
      const raw = await p.evaluate(async () => {
        const items = await navigator.clipboard.read();
        const blob = await items[0].getType("image/png");
        const buf = new Uint8Array(await blob.arrayBuffer());
        return Array.from(buf);
      });
      shot.raw = Buffer.from(raw);
      fs.writeFileSync(shotPath(name), shot.raw);
    }
    return shot;
  }

  const p = await open(PAGE_URL);
  const geom = await geometry(p);

  console.log("== the button copies a png of the diagram");
  let s = await grab(p,"copied-desc",[".rlab"]);
  ok(s.types && s.types.indexOf("image/png") >= 0, "clipboard holds image/png",
     JSON.stringify(s.types));
  ok(s.bytes > 3000, "and it is not an empty file", s.bytes + " bytes");
  ok(Math.abs(s.w - geom.w*3) <= 3, "three times the diagram width",
     s.w + " for " + Math.round(geom.w*3));
  ok(Math.abs(s.h - geom.h*3) <= 3, "and its height", s.h + " for " + Math.round(geom.h*3));
  ok(s.ink > 0.05 && s.ink < 0.95, "the picture has ink on a white ground",
     (s.ink*100).toFixed(1) + "% non-white");
  ok(s.palette[0] === "255,255,255", "mostly white", s.palette[0]);
  const wanted = ["237,233,252","229,237,248","224,240,239","248,240,223"];
  const hits = wanted.filter(c => s.palette.indexOf(c) >= 0);
  ok(hits.length >= 3, "the field tints are in it", hits.join(" "));
  ok(s.inked[0] > 0.02, "and the label of the row", s.inked.join(" "));
  ok(await p.textContent("#copyimg") === "copied" ||
     (await p.waitForTimeout(1200), await p.textContent("#copyimg")) === "copy image",
     "the button says so and settles back");

  console.log("== it follows what is on screen");
  await p.click('#presets button:text-is("IPv4 header")');
  await p.waitForTimeout(300);
  const g5 = await geometry(p);
  s = await grab(p,"copied-ipv4");
  ok(g5.rows === 5, "five rows on screen", g5.rows);
  ok(Math.abs(s.h - g5.h*3) <= 3, "five rows in the picture", s.h + " for " + Math.round(g5.h*3));
  ok(s.bytes > 6000, "a bigger file than the two row one", s.bytes + " bytes");

  await p.click("#w64");
  await p.waitForTimeout(300);
  const g3 = await geometry(p);
  s = await grab(p,"copied-ipv4-64");
  ok(g3.rows === 3, "64-bit rows leave three", g3.rows);
  ok(Math.abs(s.h - g3.h*3) <= 3, "and the picture shrinks with them",
     s.h + " for " + Math.round(g3.h*3));
  await p.click("#w64");

  console.log("== pad hatching and held back names come along");
  await p.click('#presets button:text-is("byte aligned")');
  await p.waitForTimeout(300);
  s = await grab(p,"copied-bytealigned");
  ok(s.bytes > 3000, "byte aligned copies", s.bytes + " bytes");
  ok(s.palette.indexOf("241,245,248") >= 0, "the pad ground is in it", s.palette.join(" "));

  console.log("== nothing to copy when the layout fails");
  await p.fill("#src", "typedef struct packed { missing_t x; } oops_t;");
  await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.getElementById("dpanel").classList.contains("faded")),
     "the panel fades out");
  ok(await p.evaluate(() =>
       getComputedStyle(document.getElementById("copyimg")).pointerEvents === "none"),
     "so the button cannot be pressed");
  /* flash() holds the label it is showing until it puts the old one back a second later, and
     ignores anything asked of it meanwhile, so let the last "copied" settle before looking. */
  await p.waitForFunction(() => document.getElementById("copyimg").textContent === "copy image");
  // the guard still holds if it is reached some other way
  const said = await p.evaluate(async () => {
    document.getElementById("copyimg").dispatchEvent(new MouseEvent("click",{bubbles:true}));
    await new Promise(r => setTimeout(r,100));
    return document.getElementById("copyimg").textContent;
  });
  ok(said === "nothing to copy", "and it says nothing to copy if asked anyway", said);
  await p.close();

  console.log("== the register page copies its diagram the same way");
  const r = await open(RDL_PAGE_URL);
  const rg = await geometry(r);
  s = await grab(r,"copied-rdl",[".rlab",".rval",".fseg.c2 .vl",".fseg.bit .vl"]);
  ok(s.types && s.types.indexOf("image/png") >= 0, "clipboard holds image/png",
     JSON.stringify(s.types));
  ok(Math.abs(s.w - rg.w*3) <= 3 && Math.abs(s.h - rg.h*3) <= 3,
     "three times the size of the diagram",
     s.w + "x" + s.h + " for " + Math.round(rg.w*3) + "x" + Math.round(rg.h*3));
  ok(wanted.filter(c => s.palette.indexOf(c) >= 0).length >= 3, "the field tints are in it",
     s.palette.join(" "));
  ok(s.palette.indexOf("241,245,248") >= 0, "and the ground of the reserved bits",
     s.palette.join(" "));
  ok(s.inked[0] > 0.02, "the label of a row is in it", s.inked[0]);
  ok(s.inked[1] > 0.02, "and the word that row holds", s.inked[1]);
  ok(s.inked[2] > 0.02, "and the value inside a field", s.inked[2]);
  /* A field of one bit is narrower than a field has to be to show a hex value, but not too
     narrow for the single digit it is drawn as. */
  const bits = await r.evaluate(() =>
    Array.from(document.querySelectorAll("#diagram .fseg.bit .vl"), vl => ({
      text: getComputedStyle(vl).display === "none" ? "" : vl.textContent,
      fits: vl.scrollWidth <= vl.clientWidth,
      narrow: vl.parentElement.getBoundingClientRect().width <= 56
    })));
  ok(bits.length === 2 && bits.every(b => b.text === "1" && b.fits && b.narrow),
     "a single bit shows as a bare digit, in a field too narrow for hex", JSON.stringify(bits));
  ok(s.inked[3] > 0.02, "and that digit is in the picture", s.inked[3]);
  ok(await r.textContent("#copyimg") === "copied" ||
     (await r.waitForTimeout(1200), await r.textContent("#copyimg")) === "copy image",
     "the button says so and settles back");

  console.log("== and its picture follows the values and the word width");
  await r.click('#fill [data-v="zeros"]');
  const zeros = await grab(r,"copied-rdl-zeros");
  ok(zeros.w === s.w && zeros.h === s.h, "new values leave the picture the size it was",
     zeros.w + "x" + zeros.h);
  ok(!zeros.raw.equals(s.raw), "but not the picture it was");
  await r.click('#wbits [data-v="16"]');
  await r.waitForTimeout(300);
  const r16 = await geometry(r);
  s = await grab(r,"copied-rdl-16");
  ok(r16.rows === rg.rows * 2, "words of 16 double the rows", r16.rows + " from " + rg.rows);
  ok(Math.abs(s.h - r16.h*3) <= 3, "and the picture grows with them",
     s.h + " for " + Math.round(r16.h*3));

  console.log("== nothing to copy from a source with no layout");
  await r.fill("#src", "addrmap empty { };");
  await r.waitForTimeout(300);
  ok(await r.evaluate(() =>
       document.getElementById("dpanel").classList.contains("faded") &&
       getComputedStyle(document.getElementById("copyimg")).pointerEvents === "none"),
     "the panel fades out, so the button cannot be pressed");
  await r.waitForFunction(() => document.getElementById("copyimg").textContent === "copy image");
  const told = await r.evaluate(async () => {
    document.getElementById("copyimg").dispatchEvent(new MouseEvent("click",{bubbles:true}));
    await new Promise(done => setTimeout(done,100));
    return document.getElementById("copyimg").textContent;
  });
  ok(told === "nothing to copy", "and it says nothing to copy if asked anyway", told);

  ok(errs.length === 0, "the page reported no script errors", errs.join(" | "));
  await browser.close();
  report.done();
})();
