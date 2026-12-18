const { chromium } = require('C:/Users/shazb/plaxzy-creator/node_modules/playwright-core');
// node check-room.cjs <app url> mock <kid id> <video id...>: opens the video room on the mock app and plays the situation videos, wide and phone
const out='C:/workspace/aba/game-assets/videos/_cast/', B=process.argv[2];
(async()=>{ const b=await chromium.launch({channel:'msedge'}); const bad=[];
 const kid=process.argv[4];
 for (const [n,vp,m] of [['wide',{width:1280,height:900},false],['phone',{width:390,height:844},true]]){
  const c=await b.newContext({viewport:vp,isMobile:m,hasTouch:m}); await c.addInitScript(()=>localStorage.setItem('admin_key','9999'));
  const p=await c.newPage(); p.on('pageerror',e=>bad.push(String(e))); p.on('console',x=>x.type()==='error'&&bad.push(x.text()));
  await p.goto(B+`/kid/${kid}/videos`); await p.waitForSelector('.gr-card'); await p.waitForTimeout(1500);
  await p.screenshot({path:out+`ui-${n}.png`,fullPage:true});
  console.log(n,'cards',await p.locator('.gr-card').count(),'broken covers',await p.$$eval('.vr-poster',a=>a.filter(i=>!i.naturalWidth).length),'on',await p.locator('.gr-card.is-on').count());
  for (const id of process.argv.slice(5)){
   await p.goto(B+`/kid/${kid}/video/${id}`); await p.waitForSelector('video');
   const r=await p.evaluate(async()=>{const v=document.querySelector('video'); v.muted=true; await v.play(); await new Promise(r=>setTimeout(r,1500)); return [v.currentSrc.split('/').pop(),v.videoWidth+'x'+v.videoHeight,v.duration,v.currentTime>0.5,v.error&&v.error.code]}); console.log(' ',n,id,...r);
   if(id===process.argv[5]){ await p.evaluate(()=>{const v=document.querySelector('video'); v.pause(); v.currentTime=12}); await p.waitForTimeout(700); await p.screenshot({path:out+`ui-play-${n}.png`}); }
  } await c.close(); }
 console.log('errors',bad.slice(0,5)); await b.close(); })();
