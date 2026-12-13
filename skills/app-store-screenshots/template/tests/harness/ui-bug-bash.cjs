// Interaction-focused Chrome bug bash. Uses disposable, mocked project state.
// PLAYWRIGHT_MODULE=/path/to/playwright node scripts/ui-bug-bash.cjs http://localhost:3098
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const baseURL = (process.argv[2] || 'http://localhost:3098').replace(/\/$/, '');
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
const slide = (id, extra={})=>({id,layout:'no-device',label:{en:'LABEL'},headline:{en:id},screenshot:'',...extra});
const rect = {x:100,y:200,width:160,height:90,zIndex:6};
const fixture=(extra={})=>({schemaVersion:2,appName:'UI bug bash',themeId:'clean-light',connectedCanvas:true,device:'watchos',orientation:'portrait',locale:'en',locales:['en','de'],slidesByDevice:{watchos:[slide('First'),slide('Second'),slide('Third')],android:[slide('Android')],iphone:[slide('iPhone')]},...extra});
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const errors=[];let passed=0,failures=0;
  async function open(state=fixture(),viewport={width:1600,height:1000},options={}) {
    const page=await browser.newPage({viewport,...options});let latest=structuredClone(state);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/api/project',async route=>{if(route.request().method()==='POST')latest=route.request().postDataJSON();await route.fulfill({json:{ok:true,state:latest}})});
    await page.goto(baseURL);await page.getByRole('button',{name:'Export bundle',exact:true}).waitFor();
    return {page,latest:()=>latest};
  }
  async function check(name,run) {
    if(process.env.BUG_BASH_FILTER&&!name.includes(process.env.BUG_BASH_FILTER))return;
    try{await run();passed++;console.log('PASS',name)}catch(error){failures++;console.error('FAIL',name,error.message)}
  }
  try {
    await check('Android keeps a tall iPhone capture intact and clear of two-line copy',async()=>{
      const image=await require('sharp')({create:{width:1206,height:2622,channels:3,background:'#2678ed'}}).png().toBuffer();
      const screenshot='data:image/png;base64,'+image.toString('base64');
      const slides=['hero','device-bottom','two-devices','device-top'].map(layout=>slide(layout,{layout,screenshot,headline:{en:'Every mile\ncounts.'}}));
      const {page}=await open(fixture({device:'android',slidesByDevice:{android:slides}}));
      const boxes=await page.locator('main .rnd-editable').evaluateAll(nodes=>nodes.map(node=>{
        const img=node.querySelector('img');
        const rect=(img?node:node.querySelector('[data-placeholder="Headline goes here"]')).getBoundingClientRect();
        return {top:rect.top,bottom:rect.bottom,fit:img&&getComputedStyle(img).objectFit};
      }));
      for(const [frame,caption] of [[0,1],[2,3],[4,6],[5,6],[7,8]]) {
        assert.equal(boxes[frame].fit,'contain');
        assert.ok(boxes[frame].top>boxes[caption].bottom+6 || boxes[frame].bottom+6<boxes[caption].top, JSON.stringify(boxes));
      }
      await page.close();
    });
    await check('Escape cancels a draft text size without changing the canvas',async()=>{
      const {page,latest}=await open(fixture({slidesByDevice:{watchos:[slide('Text',{textElements:[{id:'t',text:{en:'Overlay'},fontSize:26,transform:rect}]})]}}));
      await page.locator('main [contenteditable=plaintext-only]').last().focus();
      const input=page.getByRole('spinbutton',{name:'Text size in pixels',exact:true});
      await input.fill('100');await input.press('Escape');await pause(800);
      assert.equal(latest().slidesByDevice.watchos[0].textElements[0].fontSize,26);
      await page.close();
    });
    await check('exploring layouts keeps the chosen secondary screenshot',async()=>{
      const {page,latest}=await open(fixture({slidesByDevice:{watchos:[slide('Pair',{layout:'two-devices',screenshot:'/front.png',screenshotSecondary:'/back.png'})]}}));
      const layout=page.locator('aside').last().getByRole('combobox').first();
      await layout.click();await page.getByRole('option',{name:'Hero',exact:true}).click();
      await layout.click();await page.getByRole('option',{name:'Two devices',exact:true}).click();await pause(800);
      assert.equal(latest().slidesByDevice.watchos[0].screenshotSecondary,'/back.png');await page.close();
    });
    await check('device removal promotes the back layer, protects text input and undoes one edit at a time',async()=>{
      const pair = slide('Pair',{layout:'two-devices', screenshot:'/front.png', screenshotSecondary:'/back.png',
        transforms:{deviceSecondary:rect},callout:{focusX:.5,focusY:.5,zoom:2,shape:'circle'}});
      const {page,latest}=await open(fixture({slidesByDevice:{watchos:[pair]}}));
      const button=name=>page.getByRole('button',{name,exact:true});
      const state=()=>latest().slidesByDevice.watchos[0];
      await button('Remove front device').click(); await pause(750);
      assert.equal(state().screenshot,'/back.png');
      assert.equal(state().callout,undefined);
      assert.deepEqual(state().transforms.device,rect);
      assert.equal(state().transforms.deviceSecondary,undefined);
      await button('Delete selected element').waitFor({state:'hidden'});
      await page.locator('main .rnd-editable').first().getByRole('button',{name:'Rotate element'}).focus();
      const headline=page.getByRole('textbox',{name:'Headline',exact:true});
      await headline.fill('Edit!');await headline.press('Backspace');
      assert.equal(await headline.inputValue(),'Edit');
      await page.locator('main .rnd-editable').first().getByRole('button',{name:'Rotate element'}).focus();
      await page.keyboard.press('Delete');
      await button('Add device').waitFor();
      await button('Undo').click();
      await button('Remove device').waitFor();
      assert.equal(await headline.inputValue(),'Edit');
      await page.locator('main .rnd-editable').first().getByRole('button',{name:'Rotate element'}).focus();
      await button('Delete selected element').click();
      await button('Add device').click();
      await button('Add second device').click();
      await button('Remove back device').click();
      await button('Remove device').waitFor();
      await page.close();
    });
    await check('Duo removal retains the other display in its own frame',async()=>{
      const device='duo-outer';
      const pair=slide('Pair',{layout:'two-devices', screenshot:'/outer.png', screenshotSecondary:'/inner.png'});
      const {page,latest}=await open(fixture({device,slidesByDevice:{[device]:[pair]}}));
      await page.getByRole('button',{name:'Remove front device'}).click();await pause(750);
      const kept=latest().slidesByDevice[device][0];
      assert.equal(kept.layout,'no-device');
      assert.ok(kept.transforms.deviceSecondary);
      assert.equal(kept.screenshotSecondary,'/inner.png');
      await page.getByRole('button',{name:'Remove back device'}).click();
      await page.getByRole('button',{name:'Add device',exact:true}).waitFor();
      await page.close();
    });
    await check('connected thumbnails center their own headline even with tilted devices',async()=>{
      const slides=['First','Second','Third'].map(id=>slide(id,{layout:'hero'}));
      const {page}=await open(fixture({device:'ipad',scene:{tilt:19},slidesByDevice:{ipad:slides}}));
      for(let i=0;i<slides.length;i++){
        const tile=page.getByRole('button',{name:new RegExp('^Screen '+(i+1))}).locator('div[aria-hidden]').first();
        const offset=await tile.evaluate((node,text)=>{
          const item=[...node.querySelectorAll('[contenteditable]')].find(el=>el.textContent===text);
          const a=node.getBoundingClientRect(),b=item.getBoundingClientRect();
          return Math.abs(a.left+a.width/2-b.left-b.width/2);
        },slides[i].id);
        assert.ok(offset<2,'thumbnail '+i+' offset '+offset);
      }
      await page.close();
    });
    await check('keyboard reordering preserves selection, content, and undo',async()=>{
      const {page,latest}=await open();
      await page.getByRole('button',{name:/^Screen 2/}).click();
      const handle=page.getByRole('button',{name:/^Reorder screen 2/});
      await handle.focus();await page.keyboard.press('Space');await pause(100);
      await page.keyboard.press('ArrowUp');await page.getByRole('status').filter({hasText:'over droppable area First'}).waitFor();
      await page.keyboard.press('Space');await pause(900);
      assert.deepEqual(latest().slidesByDevice.watchos.map(s=>s.id),['Second','First','Third']);
      assert.equal(await page.locator('textarea').first().inputValue(),'Second');
      await page.getByRole('button',{name:'Undo',exact:true}).click();await pause(800);
      assert.deepEqual(latest().slidesByDevice.watchos.map(s=>s.id),['First','Second','Third']);await page.close();
    });
    await check('deleting the final slide exposes a usable empty state and can be undone',async()=>{
      const {page,latest}=await open(fixture({slidesByDevice:{watchos:[slide('Only')]}}));
      await page.getByRole('button',{name:'Delete screen 1',exact:true}).click();
      await page.getByText('No screens yet',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Export bundle',exact:true}).click();await page.getByText('No screens to export',{exact:true}).waitFor();
      assert.equal(await page.locator('[inert]').count(),0);
      await page.getByRole('button',{name:'Undo',exact:true}).first().click();
      assert.equal(await page.locator('textarea').first().inputValue(),'Only');
      await page.getByRole('button',{name:'Delete screen 1',exact:true}).click();await pause(600);
      await page.getByRole('button',{name:'Add screen',exact:true}).click();await pause(800);
      assert.equal(latest().slidesByDevice.watchos.length,1);assert.notEqual(latest().slidesByDevice.watchos[0].id,'Only');await page.close();
    });
    await check('custom background drafts, typography reset, and locale edits stay independent',async()=>{
      const {page,latest}=await open();const inspector=page.locator('aside').last();
      await inspector.getByRole('combobox').nth(1).click();await page.getByRole('option',{name:'Custom color',exact:true}).click();
      const hex=page.getByRole('textbox',{name:'Custom background hex color',exact:true});
      await hex.fill('#123456');await page.locator('textarea').first().click();
      await hex.fill('#12');await page.locator('textarea').first().click();assert.equal(await hex.inputValue(),'#123456');
      const slider=page.getByRole('slider',{name:'Headline size',exact:true});await slider.fill('150');
      await page.getByRole('button',{name:'Reset headline to 100%',exact:true}).click();assert.equal(await slider.inputValue(),'100');
      await page.getByRole('combobox',{name:'Locale',exact:true}).click();await page.getByRole('option',{name:'DE',exact:true}).click();
      await page.locator('textarea').first().fill('Deutsch');await pause(800);
      assert.deepEqual(latest().slidesByDevice.watchos[0].headline,{en:'First',de:'Deutsch'});
      assert.equal(latest().slidesByDevice.watchos[0].backgroundColor,'#123456');
      assert.equal(latest().slidesByDevice.watchos[0].typography,undefined);await page.close();
    });
    await check('canvas drag, resize, rotation, layer controls, delete, and undo persist',async()=>{
      const {page,latest}=await open(fixture({slidesByDevice:{watchos:[slide('Canvas')]}}));
      await page.getByRole('button',{name:'Image',exact:true}).click();await pause(700);
      const selected=page.locator('main .rnd-selected');const before={...latest().slidesByDevice.watchos[0].imageElements[0].transform};
      const box=await selected.boundingBox();const scale=box.width/before.width;
      await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+40,box.y+box.height/2+30,{steps:8});await page.mouse.up();await pause(750);
      const moved=latest().slidesByDevice.watchos[0].imageElements[0].transform;
      assert.ok(Math.abs(moved.x-before.x-40/scale)<2);assert.ok(Math.abs(moved.y-before.y-30/scale)<2);
      const handle=await selected.locator('div[style*="cursor: se-resize"]').boundingBox();
      await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();await page.mouse.move(handle.x+handle.width/2+35,handle.y+handle.height/2+20,{steps:8});await page.mouse.up();await pause(750);
      const resized=latest().slidesByDevice.watchos[0].imageElements[0].transform;
      assert.ok(resized.width>moved.width+10);assert.ok(resized.height>moved.height+5);
      await page.getByRole('slider',{name:'Image rotation',exact:true}).fill('45');
      await page.getByRole('button',{name:'Send to back',exact:true}).click();await pause(750);
      const changed=latest().slidesByDevice.watchos[0];assert.equal(changed.imageElements[0].transform.rotation,45);
      assert.ok(changed.imageElements[0].transform.zIndex<changed.transforms.caption.zIndex);
      await page.getByRole('combobox',{name:'Image fit',exact:true}).click();await page.getByRole('option',{name:'Whole image',exact:true}).click();
      await page.getByRole('combobox',{name:'Edge fade',exact:true}).click();await page.getByRole('option',{name:'From left',exact:true}).click();
      await page.getByRole('slider',{name:'Fade strength',exact:true}).fill('65');await pause(750);
      assert.equal(latest().slidesByDevice.watchos[0].imageElements[0].fit,'contain');assert.deepEqual(latest().slidesByDevice.watchos[0].imageElements[0].fade,{edge:'left',amount:65});
      await page.getByRole('button',{name:'Delete image element',exact:true}).click();await pause(750);
      assert.equal(latest().slidesByDevice.watchos[0].imageElements,undefined);
      await page.getByRole('button',{name:'Undo',exact:true}).click();await pause(750);assert.equal(latest().slidesByDevice.watchos[0].imageElements.length,1);await page.close();
    });
    await check('arrow keys nudge, drags snap to the screen centre, Shift steps rotation, and zoom is not an edit',async()=>{
      const {page,latest}=await open(fixture({slidesByDevice:{watchos:[slide('Canvas')]}}));
      await page.getByRole('button',{name:'Image',exact:true}).click();await pause(700);
      const selected=page.locator('main .rnd-selected');const at=()=>({...latest().slidesByDevice.watchos[0].imageElements[0].transform});
      const before=at();let box=await selected.boundingBox();const scale=box.width/before.width;
      // The Apple Watch canvas is 422 px wide, so one nudge is one canvas pixel.
      const canvasLeft=box.x-before.x*scale,centre=211;
      await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
      await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');await page.keyboard.press('Shift+ArrowDown');await pause(750);
      const nudged=at();assert.equal(nudged.x-before.x,2);assert.equal(nudged.y-before.y,10);
      // Only the primary button drags.
      box=await selected.boundingBox();
      await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down({button:'right'});
      await page.mouse.move(box.x+box.width/2+50,box.y+box.height/2+30,{steps:5});await page.mouse.up({button:'right'});await page.keyboard.press('Escape');await pause(750);
      assert.deepEqual(at(),nudged);await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
      // Alt places freely, even right next to the centre line.
      box=await selected.boundingBox();let cx=box.x+box.width/2,cy=box.y+box.height/2;
      await page.keyboard.down('Alt');await page.mouse.move(cx,cy);await page.mouse.down();
      await page.mouse.move(canvasLeft+centre*scale+4,cy-40,{steps:6});
      assert.equal(await page.locator('[data-snap-guide]').count(),0);
      await page.mouse.up();await page.keyboard.up('Alt');await pause(750);
      const free=at();assert.ok(Math.abs(free.x+free.width/2-centre-4/scale)<1.5,JSON.stringify(free));
      // Without Alt the same drop lands exactly on the centre line, with a guide while dragging.
      box=await selected.boundingBox();cx=box.x+box.width/2;cy=box.y+box.height/2;
      await page.mouse.move(cx,cy);await page.mouse.down();
      await page.mouse.move(cx+60,cy,{steps:5});
      assert.equal(await page.locator('[data-snap-guide="x"]').count(),0);
      await page.mouse.move(canvasLeft+centre*scale+3,cy,{steps:6});await pause(100);
      assert.equal(await page.locator('[data-snap-guide="x"]').count(),1);
      await page.mouse.up();await pause(750);
      const snapped=at();assert.ok(Math.abs(snapped.x+snapped.width/2-centre)<0.01,JSON.stringify(snapped));
      assert.equal(await page.locator('[data-snap-guide]').count(),0);
      // Shift turns in 15 degree steps.
      const handle=await selected.locator('.rnd-rotate-handle').boundingBox();
      await page.keyboard.down('Shift');await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();
      await page.mouse.move(handle.x+handle.width/2+47,handle.y+handle.height/2+61,{steps:7});await page.mouse.up();await page.keyboard.up('Shift');await pause(750);
      const turned=at().rotation;assert.ok(turned!==0&&turned%15===0,String(turned));
      // Zooming changes the view only: no save, no undo step, and the point under the pointer stays put.
      const saved=JSON.stringify(latest());const percent=async()=>Number((await page.locator('main').getByText(/^\d+%$/).textContent()).replace('%',''));
      const fitted=await percent();box=await selected.boundingBox();const px=box.x+box.width/2,py=box.y+box.height/2;
      await page.mouse.move(px,py);await page.keyboard.down('Control');
      for(let i=0;i<3;i++){await page.mouse.wheel(0,-30);await pause(60)}
      await page.keyboard.up('Control');await pause(400);
      assert.ok(await percent()>fitted*1.2,`${fitted} -> ${await percent()}`);
      const zoomed=await selected.boundingBox();
      assert.ok(Math.abs(zoomed.x+zoomed.width/2-px)<3&&Math.abs(zoomed.y+zoomed.height/2-py)<3,JSON.stringify(zoomed));
      await page.getByRole('button',{name:'Fit active screen',exact:true}).click();await pause(800);
      assert.equal(await percent(),fitted);assert.equal(JSON.stringify(latest()),saved);
      await page.close();
    });
    await check('touch selects before it moves, a swipe on an unselected element scrolls, and pinch zooms',async()=>{
      const image='data:image/png;base64,'+(await require('sharp')({create:{width:80,height:45,channels:3,background:'#2678ed'}}).png().toBuffer()).toString('base64');
      const place={x:130,y:400,width:160,height:90,zIndex:6};
      const {page,latest}=await open(fixture({slidesByDevice:{watchos:[slide('Touch',{imageElements:[{id:'i',src:image,transform:place}]}),slide('Next')]}}),{width:390,height:844},{hasTouch:true,isMobile:true,deviceScaleFactor:2});
      await pause(800);
      const cdp=await page.context().newCDPSession(page);
      const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y],id)=>({x,y,id}))});
      const swipe=async(x,y,dx,dy)=>{await touch('touchStart',[[x,y]]);for(let i=1;i<=10;i++){await touch('touchMove',[[x+dx*i/10,y+dy*i/10]]);await pause(20)}await touch('touchEnd',[])};
      const at=()=>latest().slidesByDevice.watchos[0].imageElements[0].transform;
      const element=page.locator('main .rnd-editable').filter({has:page.locator('img')}).first();
      let box=await element.boundingBox();const scale=box.width/place.width;
      // A swipe that starts on an element that is not selected must not move it.
      await swipe(box.x+box.width/2,box.y+box.height/2,-40,0);await pause(750);
      assert.deepEqual(at(),place);assert.equal(await page.locator('main .rnd-selected').count(),0);
      // Tapping canvas copy edits it.
      const headline=await page.locator('main [contenteditable="plaintext-only"]').nth(1).boundingBox();
      await page.touchscreen.tap(headline.x+headline.width/2,headline.y+headline.height/2);await pause(300);
      assert.equal(await page.evaluate(()=>document.activeElement?.isContentEditable),true);
      await page.evaluate(()=>document.activeElement.blur());
      // Tap to select, then the same gesture moves it; the handles are finger-sized.
      box=await element.boundingBox();await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);await pause(400);
      const selected=page.locator('main .rnd-selected');assert.equal(await selected.count(),1);
      const grip=await selected.locator('div[style*="cursor: se-resize"]').boundingBox();assert.ok(grip.width>=24&&grip.height>=24,JSON.stringify(grip));
      box=await selected.boundingBox();await swipe(box.x+box.width/2,box.y+box.height/2,24,-18);await pause(750);
      const moved=at();assert.ok(Math.abs(moved.x-place.x-24/scale)<3&&Math.abs(moved.y-place.y+18/scale)<3,JSON.stringify(moved));
      // Two fingers zoom the canvas instead of the page.
      const percent=async()=>Number((await page.locator('main').getByText(/^\d+%$/).textContent()).replace('%',''));
      const fitted=await percent();const stage=await page.locator('main').boundingBox();const mx=stage.x+stage.width/2,my=stage.y+Math.min(stage.height,500)/2;
      await touch('touchStart',[[mx-40,my]]);await touch('touchStart',[[mx-40,my],[mx+40,my]]);
      for(let i=1;i<=8;i++){await touch('touchMove',[[mx-40-i*8,my],[mx+40+i*8,my]]);await pause(30)}
      await touch('touchEnd',[]);await pause(400);
      assert.ok(await percent()>fitted*1.5,`${fitted} -> ${await percent()}`);
      assert.equal(await page.evaluate(()=>window.visualViewport.scale),1);
      await page.close();
    });
    await check('compact inspector controls take a finger on touch screens without changing size',async()=>{
      const {page,latest}=await open(fixture(),{width:390,height:844},{hasTouch:true,isMobile:true,deviceScaleFactor:2});
      await page.locator('aside[data-sheet]').waitFor();
      const handle=page.getByRole('button',{name:/^Screen settings:/});
      await handle.focus();await page.keyboard.press('ArrowUp');
      await page.waitForFunction(()=>document.querySelector('aside[data-sheet]').dataset.sheet==='full');await pause(350);
      const scale=()=>latest().slidesByDevice.watchos[0].typography?.headlineScale;
      const slider=page.getByRole('slider',{name:'Headline size',exact:true});
      await slider.scrollIntoViewIfNeeded();await pause(200);
      // The strip that responds is 40px tall; the track is drawn where it always was.
      let box=await slider.boundingBox();assert.ok(box.height>=40,JSON.stringify(box));
      await page.touchscreen.tap(box.x+box.width*0.8,box.y+box.height-4);await pause(750);
      assert.ok(scale()>1,`low tap: ${scale()}`);
      await page.touchscreen.tap(box.x+box.width*0.2,box.y+4);await pause(750);
      assert.ok(scale()<1,`high tap: ${scale()}`);
      // The 20px reset button answers a tap that lands just outside it.
      const reset=page.getByRole('button',{name:'Reset headline to 100%',exact:true});
      box=await reset.boundingBox();assert.equal(box.width,20);assert.equal(box.height,20);
      await page.touchscreen.tap(box.x-8,box.y+box.height/2);await pause(750);
      assert.equal(scale()??1,1);
      await page.close();
      // With a mouse nothing is enlarged.
      const desktop=await open(fixture());
      box=await desktop.page.getByRole('slider',{name:'Headline size',exact:true}).boundingBox();
      assert.ok(box.height<24,JSON.stringify(box));
      await desktop.page.close();
    });
    await check('all devices and layouts render and remain editable in both tablet orientations',async()=>{
      const devices=['iphone','ipad','duo-outer','duo-inner','tvos','visionos','watchos','carplay','mac','android','android-7','android-10','feature-graphic','creative-universal'];
      const layouts=['Hero','Device bottom','Device top','Two devices','No device','Split (landscape)'];
      for(const device of devices) {
        const {page,latest}=await open(fixture({device,slidesByDevice:{[device]:[slide('Layout',{layout:device==='feature-graphic'?'feature-graphic':'hero'})]}}));
        // Duo landscape is its own deck: the Orientation menu opens it, so the saved device changes with it.
        for(const orientation of (['android-7','android-10','duo-outer','duo-inner'].includes(device)?['portrait','landscape']:['portrait'])) {
          if(orientation==='landscape'){await page.getByRole('combobox',{name:'Orientation',exact:true}).click();await page.getByRole('option',{name:'Landscape',exact:true}).click();}
          // On iPhone Duo the two-device layout is the folded + open pair.
          for(const layout of (device==='feature-graphic'?['Feature graphic']:layouts.map((l)=>device.startsWith('duo-')&&l==='Two devices'?'Folded + open':l))) {
            await page.getByRole('combobox',{name:'Layout',exact:true}).click();await page.getByRole('option',{name:layout,exact:true}).click();
            const headline=page.getByRole('textbox',{name:device==='feature-graphic'?'Tagline':'Headline',exact:true});
            await headline.fill(`${device} ${orientation} ${layout}`);
            assert.ok((await page.locator('main').innerText()).includes(`${device} ${orientation} ${layout}`),'canvas shows the typed copy');
            await page.getByRole('button',{name:'Zoom in',exact:true}).click();await page.getByRole('button',{name:'Fit active screen',exact:true}).click();
          }
        }
        const duo=device.startsWith('duo-');const saved=duo?`${device}-landscape`:device;
        await pause(700);assert.equal(latest().device,saved);assert.ok(latest().slidesByDevice[saved][0].headline.en.includes(device));
        if(duo)assert.ok(latest().slidesByDevice[device][0].headline.en.includes(`${device} portrait`));
        await page.close();
      }
    });
    await check('Fit active screen recenters a manually panned canvas at default zoom',async()=>{
      const {page}=await open();const scroller=page.locator('main .overflow-auto');await pause(400);
      await scroller.evaluate(el=>el.scrollTo({left:400,behavior:'instant'}));assert.ok(await scroller.evaluate(el=>el.scrollLeft)>100);
      await page.getByRole('button',{name:'Fit active screen',exact:true}).click();await pause(600);
      assert.ok(await scroller.evaluate(el=>el.scrollLeft)<5);await page.close();
    });
    await check('keyboard focus on an image exposes its inspector controls',async()=>{
      const {page}=await open(fixture({slidesByDevice:{watchos:[slide('Image',{imageElements:[{id:'image',src:'',transform:rect}]})]}}));
      await page.locator('main .rnd-editable').last().getByRole('button',{name:'Rotate element',exact:true}).focus();
      assert.equal(await page.getByRole('combobox',{name:'Image fit',exact:true}).count(),1);await page.close();
    });
    await check('responsive widths keep the canvas and inspector usable without page overflow',async()=>{
      const {page,latest}=await open();
      for(const width of [320,390,820,1024,1440]) {
        await page.setViewportSize({width,height:900});await pause(150);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`page overflows at ${width}px`);
        const canvas=page.locator('main');await canvas.scrollIntoViewIfNeeded();
        const box=await canvas.boundingBox();assert.ok(box.width>=280&&box.height>=250,`canvas too small at ${width}px: ${JSON.stringify(box)}`);
        const headline=page.getByRole('textbox',{name:'Headline',exact:true});await headline.fill(`Width ${width}`);
        if(process.env.BUG_BASH_ARTIFACTS)await page.screenshot({path:`${process.env.BUG_BASH_ARTIFACTS}/ui-${width}.png`,fullPage:true});
      }
      await pause(750);assert.equal(latest().slidesByDevice.watchos[0].headline.en,'Width 1440');await page.close();
    });
    await check('compact screens scroll to the selection and reorder horizontally',async()=>{
      const {page,latest}=await open(fixture(),{width:320,height:680},{hasTouch:true});
      assert.ok((await page.locator('main').boundingBox()).y<60);
      const second=page.getByRole('button',{name:/^Screen 2/});
      await second.tap();
      const card=second.locator('..');
      await page.waitForFunction(()=>{
        const bounds=document.querySelector('aside [aria-current=true]')?.parentElement.getBoundingClientRect();
        return bounds && bounds.left>=0 && bounds.right<=innerWidth;
      });
      const handle=card.getByRole('button',{name:/^Reorder screen 2/});
      assert.equal(await handle.evaluate(n=>getComputedStyle(n).touchAction),'none');
      await handle.focus();await page.keyboard.press('Space');await pause(100);
      await page.keyboard.press('ArrowLeft');
      await page.getByRole('status').filter({hasText:'over droppable area First'}).waitFor({timeout:3000});
      await page.keyboard.press('Space');await pause(850);
      assert.deepEqual(latest().slidesByDevice.watchos.map(s=>s.id),['Second','First','Third']);
      await page.getByRole('button',{name:'Undo',exact:true}).tap();await pause(850);
      assert.deepEqual(latest().slidesByDevice.watchos.map(s=>s.id),['First','Second','Third']);
      await page.close();
    });
    await check('retired decks stay out of the editor and survive a save and reload',async()=>{
      const old={'harmony-phone':[slide('Archived')],'harmony-landscape':[]};
      const {page,latest}=await open(fixture({device:'harmony-phone',slidesByDevice:{iphone:[slide('Keep')],...old}}));
      const headline=page.getByRole('textbox',{name:'Headline',exact:true});
      assert.equal(await headline.inputValue(),'Keep');
      await headline.fill('Updated');await pause(900);
      assert.equal(latest().device,'iphone');
      assert.deepEqual(latest().archivedDecks,old);
      for(const key of Object.keys(old))assert.ok(!(key in latest().slidesByDevice));
      await page.reload();await headline.waitFor();
      assert.equal(await headline.inputValue(),'Updated');
      await page.close();
    });
    await check('compact tools keep the canvas in view and switch Duo decks independently',async()=>{
      const {page,latest}=await open(fixture(),{width:390,height:844});
      const tools=page.getByRole('button',{name:'Tools',exact:true});
      const canvas=await page.locator('main').boundingBox();
      assert.ok(canvas.y<100 && canvas.y+canvas.height<844);
      await tools.click();
      assert.deepEqual(await page.getByRole('tab').allTextContents(),['iOS','Mac','Android']);
      await page.getByRole('combobox',{name:'Device',exact:true}).click();
      await page.getByRole('option',{name:'iPhone Duo outer',exact:true}).click();
      const orientation=page.getByRole('combobox',{name:'Orientation',exact:true});
      const headline=page.getByRole('textbox',{name:'Headline',exact:true});
      await headline.fill('Portrait copy');
      await orientation.click();
      await page.getByRole('option',{name:'Landscape',exact:true}).click();
      await headline.fill('Landscape copy');
      await tools.click();await pause(850);
      assert.equal(latest().slidesByDevice['duo-outer'][0].headline.en,'Portrait copy');
      assert.equal(latest().slidesByDevice['duo-outer-landscape'][0].headline.en,'Landscape copy');
      await page.reload();
      await headline.waitFor();
      assert.equal(await headline.inputValue(),'Landscape copy');
      await page.close();
    });
    await check('touch tablets expose slide actions without requiring hover',async()=>{
      const {page,latest}=await open(fixture(),{width:820,height:1180},{hasTouch:true});
      const duplicate=page.getByRole('button',{name:'Duplicate screen 1',exact:true});
      assert.ok(Number(await duplicate.locator('..').evaluate(el=>getComputedStyle(el).opacity))>0,'slide actions are invisible on touch');
      await duplicate.tap();await pause(750);assert.equal(latest().slidesByDevice.watchos.length,4);await page.close();
    });
    await check('theme and font menus apply every built-in option and preserve content',async()=>{
      const {page}=await open();
      for(const label of ['Theme','Screenshot font']) {
        const menu=page.getByRole('combobox',{name:label,exact:true});await menu.click();
        const names=(await page.getByRole('option').allTextContents()).filter(name=>!name.includes('Import font'));
        await page.keyboard.press('Escape');
        for(const name of names) {
          await menu.click();await page.getByRole('option',{name,exact:true}).click();
          assert.ok((await menu.innerText()).includes(name));
          assert.equal(await page.getByRole('textbox',{name:'Headline',exact:true}).inputValue(),'First');
        }
      }
      await page.close();
    });
    assert.deepEqual(errors,[],'Uncaught browser errors');
    assert.ok(passed+failures>0,'No matching checks');
    assert.equal(failures,0,`${failures} UI checks failed`);
    console.log(`${passed} UI interaction groups passed in Google Chrome.`);
  } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
