// CS17 by hand: med station (too far, then near), syringe on a friend, ammunition, turning. Prints values, judges nothing. 40 s.
import { boot, create, join, start, sleep, look, me, out } from './lib.mjs';
const q=await boot({seed:7}),a=await q.page('P'),b=await q.page('R');await join(b,await create(a));await a.click('[data-qa=mode-redline]');await start([a,b]);
const dev=(p,k)=>p.evaluate(k=>window.__game.net.send({type:'DevAction',kind:k}),k),red=()=>a.evaluate(()=>window.__game.snap.match.redline),ids=[(await me(a)).id,(await me(b)).id];
const sq=async i=>(await red()).squad.find(s=>s.id===ids[i]);
const dist=(p,k)=>p.evaluate(k=>{const g=window.__game,t=g.world.interacts.find(t=>t.key===k).p,f=g.fps.feet;return +Math.hypot(t[0]-f.x,t[2]-f.z).toFixed(2)},k);
const face=(p,k)=>p.evaluate(k=>{const g=window.__game,t=g.world.interacts.find(t=>t.key===k).p,c=g.camera.position;g.input.yaw=Math.atan2(t[0]-c.x,t[2]-c.z);g.input.pitch=Math.atan2(t[1]-c.y,Math.hypot(t[0]-c.x,t[2]-c.z))},k);
const walk=async(p,k,near)=>{await p.keyboard.down('KeyW');for(let i=0;i<120&&await dist(p,k)>near;i++){await face(p,k);await sleep(40)}await p.keyboard.up('KeyW');await face(p,k);await sleep(300)};
const say=p=>p.evaluate(()=>[...document.querySelectorAll('[class*=prompt]')].filter(e=>e.offsetParent).map(e=>e.innerText).join('|'));
await dev(a,'calm');await dev(a,'clear_enemies');for(const p of [a,b]){await dev(p,'rl_visit_1');await p.mouse.click(640,360)}await sleep(600);
// far med station
await dev(a,'rl_infect_40');await sleep(300);await face(a,'med_1');await sleep(200);console.log('med far',await dist(a,'med_1'),await say(a));await a.keyboard.down('KeyF');await sleep(3500);await a.keyboard.up('KeyF');console.log(' infected',(await sq(0)).infected);
await walk(a,'med_1',1.6);console.log('med near',await dist(a,'med_1'),await say(a));await a.keyboard.down('KeyF');await sleep(3500);await a.keyboard.up('KeyF');console.log(' infected',(await sq(0)).infected,'hp',(await me(a)).hp);
// syringe
await dev(a,'rl_visit_1');await dev(b,'rl_visit_1');await sleep(300);await b.keyboard.down('KeyS');await sleep(350);await b.keyboard.up('KeyS');await dev(b,'rl_infect_40');await sleep(400);await look(a,0,0);await sleep(200);
console.log('friend',await sq(1),await sq(0),'mg near:',await dist(a,'mg_1'),await say(a));await a.keyboard.down('KeyF');for(let i=0;i<9;i++){await sleep(500);console.log(' ',(await sq(1)).infected.toFixed?.(1),(await sq(0)).syringe,(await sq(0)).hold,(await red()).mgs[0].operator,(await me(b)).dead)}await a.keyboard.up('KeyF');
// ammo
await dev(a,'rl_visit_1');await sleep(400);await look(a,0,0.3);await a.keyboard.press('Digit1',{delay:40});await sleep(500);await a.mouse.down();await sleep(900);await a.mouse.up();await sleep(300);const m=await me(a);console.log('ammo',m.ammo,m.jammed,await a.evaluate(()=>window.__game.input.locked));
await walk(a,'ammo_1',1.5);console.log(await dist(a,'ammo_1'),await say(a));await a.keyboard.down('KeyF');await sleep(3000);await a.keyboard.up('KeyF');console.log('ammo',(await me(a)).ammo,(await sq(0)).ammo_cd);
// turning
await dev(b,'rl_infect_3');await sleep(4200);console.log('turned',(await red()).turned,(await me(b)).dead,(await me(a)).dead);for(const [p,n] of [[a,'9_friend'],[b,'9_turned']])await p.screenshot({path:`${out}/cs17_${n}.jpg`,type:'jpeg'});
console.log(q.errors);await q.close();process.exit(0)
