// Local browser regression; no production network, credentials or user records.
// Set DEVFIT_PLAYWRIGHT_MODULE and DEVFIT_CHROME when Playwright is provided externally.
const assert=require('node:assert/strict');
const { readFileSync }=require('node:fs');
const { join, basename }=require('node:path');
const playwright=require(process.env.DEVFIT_PLAYWRIGHT_MODULE||'playwright');

const origin='http://127.0.0.1:47106';
const root=join(__dirname,'..');
const types={html:'text/html',js:'application/javascript',css:'text/css',png:'image/png',json:'application/json',svg:'image/svg+xml'};
const readData=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('progressLog2')||'null'));
async function screen(page,selector){ await page.locator(selector).waitFor({state:'visible'}); }

(async()=>{
  const engine=process.env.DEVFIT_BROWSER||'chromium';
  const browser=await playwright[engine].launch({headless:true,executablePath:process.env.DEVFIT_BROWSER_EXE||
    (engine==='chromium'?process.env.DEVFIT_CHROME:undefined)});
  async function fixture(options={}){
    const context=await browser.newContext({viewport:options.viewport||{width:390,height:844},
      timezoneId:'Asia/Kuala_Lumpur',deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce'});
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.fulfill({status:200,body:''});
      if(url.pathname==='/api/data')return route.fulfill({json:options.coachRoles||{trainer:false,client:false}});
      const file=basename(url.pathname)||'index.html';
      if(file==='devfit-auth.js')return route.fulfill({contentType:types.js,body:
        'window.DevFitAuth={gate:cb=>cb?.(),getUserTier:()=>'+JSON.stringify(options.pro?'pro':'free')+
        ',getToken:()=>'+JSON.stringify(options.coachRoles?'mock-token':'')+
        ',getUser:()=>({email:"fixture@example.test"})'+
        ',logout:async()=>{localStorage.removeItem("devfit_user");return true}'+
        ',requirePro:async()=>{window.proChecks=(window.proChecks||0)+1;return '+(!!options.pro&&!options.denyPro)+'}};'});
      if(file==='devfit-db.js')return route.fulfill({contentType:types.js,body:
        'window.DevFitDB={forceSyncAll(){},cloudSync(){},cloudSave(){window.saves=(window.saves||0)+1},restoreAccount:async()=>('+
        JSON.stringify(options.restore||{ok:true,hasData:false})+')};'});
      try{return await route.fulfill({contentType:types[file.split('.').pop()]||'text/plain',body:readFileSync(join(root,file))});}
      catch{return route.fulfill({status:404,body:''});}
    });
    await context.addInitScript(({theme,returning})=>{
      sessionStorage.setItem('devfit_splash_shown','1');
      if(sessionStorage.getItem('home-qa-fixture'))return;
      sessionStorage.setItem('home-qa-fixture','1');
      localStorage.setItem('devfit_user',JSON.stringify({email:'fixture@example.test',name:'Alex Tan'}));
      localStorage.setItem('devfit_theme',theme);
      if(!returning)return;
      const now=new Date();
      const day=(now.getDay()+6)%7;
      now.setDate(now.getDate()-day);
      const start=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
      const weights=Array(7).fill('');weights[day]='72.5';
      localStorage.setItem('progressLog2',JSON.stringify({startWeight:'71',goal:'75',goalType:'gain',programStart:start,targetSteps:'10000',bw:[weights],steps:[Array(7).fill('')]}));
      localStorage.setItem('devfit_welcomed_fixture@example.test','1');
    },{theme:options.theme||'dark',returning:!!options.returning});
    const page=await context.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(5000);
    await page.goto(origin+'/index.html'+(options.hash||''));
    return {context,page,errors};
  }
  try{
    for(const [theme,viewport] of [['dark',{width:390,height:844}],['light',{width:1280,height:900}]]){
      const {page,context,errors}=await fixture({returning:true,theme,viewport,pro:theme==='light'});
      await screen(page,'#home-title');
      assert.equal(await page.title(),'DevFit — Home');
      const initial=await readData(page);
      assert.equal(await page.locator('#home-checklist-count').textContent(),'1 of 3 logged');
      // Seed food and training to check the dashboard summaries.
      await page.evaluate(()=>{
        const day=DevFitDaily.localDay();
        localStorage.setItem('devfitNutritionV2',JSON.stringify({targets:{cal:2000,p:150},days:{[day]:{meals:[{items:[{cal:700,p:40}]}]}}}));
        localStorage.setItem('devfitTrainingV1',JSON.stringify({plan:{workouts:[{id:'a',name:'Push',exercises:[{}]},{id:'b',name:'Pull',exercises:[{},{}]}]},
          sessions:[{workoutId:'a',date:'2020-01-01',logs:[]}]}));
        renderTodayOverview();
      });
      assert.equal(await page.locator('#home-cal-value').textContent(),'1,300');
      assert.equal(await page.locator('#home-cal-unit').textContent(),'kcal left');
      assert.equal(await page.locator('[data-home-macro=p] dd').textContent(),'40 / 150 g');
      assert.equal(await page.locator('#home-training-name').textContent(),'Pull');
      assert.equal(await page.locator('#home-training-link').textContent(),'Start workout');
      assert.equal(await page.locator('#week-tabs').isVisible(),false);
      const dock=page.locator('.devfit-bottomnav');
      const tabs=['Home','Daily Log','Nutrition','Training','Profile'];
      assert.deepEqual(await dock.locator('a:visible').allTextContents(),tabs);
      assert.equal(await page.locator('#home-title').textContent(),'Hello, Alex');
      assert.equal(await page.locator('#home-ring-value').textContent(),'38%');
      const homeDockBounds=await dock.boundingBox();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1),true,'Home fits without scrolling');
      if(process.env.DEVFIT_QA_SCREENSHOTS)await page.screenshot({path:join(process.env.DEVFIT_QA_SCREENSHOTS,'devfit-home-'+theme+'.png')});
      await page.locator('[data-home-metric=steps]').click();
      await screen(page,'#daily-editor[open]');
      await page.locator('#daily-steps').fill('4000');
      await page.locator('#daily-editor button[type=submit]').click();
      assert.equal(await page.locator('[data-home-metric=steps]').getAttribute('data-below'),'','Missed step goal is marked');
      assert.equal(await page.locator('.header').isVisible(),true,'Home keeps the DevFit banner');
      await page.locator('[data-home-metric=steps]').click();
      await screen(page,'#daily-editor[open]');
      assert.equal(await page.locator('#daily-steps').evaluate(e=>e===document.activeElement),true);
      await page.locator('#daily-steps').fill('16000');
      await page.locator('#daily-editor button[type=submit]').click();
      assert.equal(await page.locator('[data-home-metric=steps] [data-home-value]').textContent(),'16,000');
      assert.equal(await page.locator('[data-home-metric=steps]').getAttribute('data-met'),'','Reached step goal is marked');
      assert.equal(await page.locator('[data-home-metric=steps]').evaluate(e=>e===document.activeElement),true);
      const edited=await readData(page);
      const active=edited.programs.find(p=>p.id===edited.activeProgramId);
      assert.ok(edited.bw[0].includes('72.5'));
      assert.ok(active.steps[0].includes('16000')||active.steps[0].includes(16000));
      assert.equal(edited.programStart,initial.programStart);
      await dock.getByRole('link',{name:'Daily Log'}).click();
      await screen(page,'#daily-log-title');
      assert.equal(await page.locator('.header').isVisible(),false);
      assert.equal(await dock.locator('[aria-current=page]').textContent(),'Daily Log');
      if(process.env.DEVFIT_QA_SCREENSHOTS&&theme==='dark')
        await page.screenshot({path:join(process.env.DEVFIT_QA_SCREENSHOTS,'devfit-log-dark.png')});
      assert.equal(await page.locator('#home-title').isVisible(),false);
      await page.locator('.history-destinations a[href="#progress"]').click();
      await screen(page,theme==='light'?'#sec-weekly.active':'#progress-intro');
      assert.equal(await dock.locator('[aria-current=page]').textContent(),'Daily Log');
      assert.equal(await page.locator('#daily-log-title').isVisible(),false);
      if(theme==='light')assert.equal(await page.evaluate(()=>window.proChecks),1);
      await page.goBack();
      await screen(page,'#daily-log-title');
      await page.reload();
      await screen(page,'#daily-log-title');
      assert.deepEqual(await readData(page),edited,'Navigation and reload do not rewrite the log');
      await dock.getByRole('link',{name:'Profile'}).click();
      await screen(page,'#program-settings-title');
      assert.equal(await page.title(),'DevFit — Profile');
      assert.deepEqual(await dock.locator('a:visible').allTextContents(),tabs);
      assert.deepEqual(await dock.boundingBox(),homeDockBounds);
      await page.locator('#program-settings-title[aria-expanded="false"]').waitFor();
      assert.equal(await page.locator('#profile-title').textContent(),'Alex Tan');
      assert.equal(await page.locator('#member-card').getAttribute('data-tier'),theme==='light'?'pro':'free');
      if(process.env.DEVFIT_QA_SCREENSHOTS&&theme==='dark')
        await page.screenshot({path:join(process.env.DEVFIT_QA_SCREENSHOTS,'devfit-profile-dark.png')});
      await page.locator('#program-settings-title').click();
      await page.getByRole('link',{name:'Goals & plan',exact:true}).click();
      await screen(page,'#program-goals-title');
      assert.equal(await dock.locator('[aria-current=page]').textContent(),'Profile');
      assert.equal(await page.locator('#home-title').isVisible(),false);
      assert.deepEqual(await readData(page),edited,'Opening Program settings does not rewrite logs');
      await page.locator('#targetSteps').fill('9000');
      assert.deepEqual(await readData(page),edited,'A draft is not saved until it is applied');
      await dock.getByRole('link',{name:'Home'}).click();
      await screen(page,'#home-title');
      assert.equal(await dock.count(),1);
      assert.deepEqual(await dock.boundingBox(),homeDockBounds);
      assert.deepEqual(errors,[]);
      await context.close();
    }
    const signout=await fixture({returning:true});
    await signout.page.goto(origin+'/settings.html');
    const leave=signout.page.getByRole('button',{name:/Log out/});
    assert.equal(await leave.isVisible(),true);
    assert.equal(await leave.locator('xpath=ancestor::section[1]').getAttribute('id'),'profile-sign-out');
    assert.equal(await leave.evaluate(el=>Boolean(el.closest('.settings-group-body'))),false);
    await signout.page.getByRole('button',{name:'Account',exact:true}).click();
    assert.equal(await signout.page.locator('#profile-email').textContent(),'Signed-in email hidden');
    await signout.page.getByRole('button',{name:'Show sign-in email'}).click();
    assert.equal(await signout.page.locator('#profile-email').textContent(),'fixture@example.test');
    await signout.page.getByRole('button',{name:'Hide sign-in email'}).click();
    assert.equal(await signout.page.locator('#profile-email').textContent(),'Signed-in email hidden');
    signout.page.once('dialog',dialog=>dialog.accept());
    await leave.click();
    await signout.page.waitForURL(origin+'/login.html?auth=signed_out');
    assert.deepEqual(signout.errors,[]);
    await signout.context.close();

    const fresh=await fixture();
    await screen(fresh.page,'#onb-name-title');
    await fresh.page.locator('#onb-name').fill('Maya');
    await fresh.page.getByRole('button',{name:'Continue',exact:true}).click();
    await screen(fresh.page,'#onb-welcome-h');
    await fresh.page.getByRole('button',{name:'Explore first'}).click();
    assert.equal(await readData(fresh.page),null,'Exploring writes no program');
    await fresh.page.reload();
    assert.equal(await fresh.page.locator('#onb-overlay').isVisible(),false);
    assert.equal(await fresh.page.locator('#home-title').textContent(),'Hello, Maya');
    assert.deepEqual(fresh.errors,[]);
    await fresh.context.close();

    const denied=await fixture({returning:true,pro:true,denyPro:true,hash:'#progress',viewport:{width:320,height:568}});
    await screen(denied.page,'#progress-intro');
    await denied.page.waitForFunction(()=>window.proChecks===1);
    assert.equal(await denied.page.locator('#sec-weekly').isVisible(),false);
    assert.equal(await denied.page.locator('#sec-analytics').isVisible(),false);
    assert.equal(await denied.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.deepEqual(denied.errors,[]);
    await denied.context.close();

    const coaching=await fixture({returning:true,coachRoles:{trainer:true,client:true}});
    await coaching.page.locator('.devfit-bottomnav a[href="settings.html"]').click();
    await screen(coaching.page,'#profile-coaching');
    assert.deepEqual(await coaching.page.locator('#profile-coaching a:visible').allTextContents(),['My trainer']);
    assert.equal(await coaching.page.locator('.devfit-bottomnav a:visible').count(),6);
    assert.equal(await coaching.page.locator('.devfit-bottomnav [data-coach-tab]').isVisible(),true);
    assert.deepEqual(coaching.errors,[]);
    await coaching.context.close();

    // A client gets the same Coaching tab as soon as they are connected.
    const member=await fixture({returning:true,coachRoles:{trainer:false,client:true,news:'1|2026-12-30T01:00:00Z',
      connection:{id:'c3c5014a-de80-48c4-8809-333f3accd6ae',team:'Team',revision:1,reviews:[{day:'2026-12-30',note:'Good week',created_at:'2026-12-30T01:00:00Z'}]}}});
    await screen(member.page,'.devfit-bottomnav [data-coach-tab]');
    assert.equal(await member.page.locator('.devfit-bottomnav [data-coach-tab][data-news]').count(),1);
    await screen(member.page,'#home-coach');
    assert.equal(await member.page.locator('#home-coach-note').textContent(),'Good week');
    assert.deepEqual(member.errors,[]);
    await member.context.close();

    const guided=await fixture();
    await guided.page.locator('#onb-name').fill('Maya');
    await guided.page.getByRole('button',{name:'Continue',exact:true}).click();
    await guided.page.getByRole('button',{name:/Build muscle/}).click();
    await guided.page.getByRole('button',{name:'Continue',exact:true}).click();
    await guided.page.getByRole('button',{name:'Start tracking',exact:true}).click();
    assert.match(await guided.page.locator('#onb-w-err').textContent(),/current weight/);
    await guided.page.locator('#onb-startw').fill('72.5');
    await guided.page.getByRole('button',{name:'Start tracking',exact:true}).click();
    assert.equal(await guided.page.locator('#onb-overlay').isVisible(),false);
    assert.equal((await readData(guided.page)).goalType,'gain');
    assert.equal(await guided.page.evaluate(()=>localStorage.getItem('devfitTrainingV1')),null);
    assert.equal(await guided.page.evaluate(()=>localStorage.getItem('devfitNutritionV2')),null);
    assert.equal(await guided.page.locator('[data-home-metric=weight] [data-home-value]').textContent(),'72.5 kg');
    assert.equal(await guided.page.evaluate(()=>window.saves),1);
    assert.deepEqual(guided.errors,[]);
    await guided.context.close();

    const starter=await fixture();
    await starter.page.locator('#onb-name').fill('Maya');
    await starter.page.getByRole('button',{name:'Continue',exact:true}).click();
    await starter.page.getByRole('button',{name:/Build muscle/}).click();
    await starter.page.getByRole('button',{name:'Continue',exact:true}).click();
    await starter.page.locator('#onb-startw').fill('72.5');
    await starter.page.locator('#onb-goalw').fill('75');
    await starter.page.locator('#onb-training').selectOption('3');
    await starter.page.locator('#onb-nutrition').selectOption('starter');
    if(process.env.DEVFIT_QA_SCREENSHOTS)await starter.page.screenshot({path:join(process.env.DEVFIT_QA_SCREENSHOTS,'devfit-guided-setup.png')});
    await starter.page.getByRole('button',{name:'Start tracking',exact:true}).click();
    await starter.page.waitForURL(/nutrition\.html\?starter=1/);
    await screen(starter.page,'#c-age');
    assert.equal(await starter.page.locator('#c-wt').inputValue(),'72.5');
    assert.equal(await starter.page.locator('#c-goal .chip.active').getAttribute('data-v'),'gain');
    assert.equal(await starter.page.locator('#c-days .chip.active').getAttribute('data-v'),'3');
    assert.equal(await starter.page.evaluate(()=>JSON.parse(localStorage.getItem('devfitTrainingV1')).plan.workouts.length),3);
    await starter.page.locator('#c-age').fill('28');
    await starter.page.locator('#c-ht').fill('172');
    await starter.page.locator('#c-sex [data-v="m"]').click();
    await starter.page.locator('#c-job [data-v="1.40"]').click();
    await starter.page.locator('#c-int [data-v="0.35"]').click();
    await starter.page.locator('#calc-go').click();
    await starter.page.locator('#cr-apply').click();
    await screen(starter.page,'#starter-meals');
    if(process.env.DEVFIT_QA_SCREENSHOTS){
      await starter.page.locator('#starter-meals').scrollIntoViewIfNeeded();
      await starter.page.screenshot({path:join(process.env.DEVFIT_QA_SCREENSHOTS,'devfit-starter-meals.png')});
    }
    assert.equal(await starter.page.locator('#starter-meal-list > div').count(),4);
    assert.equal(await starter.page.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('devfitNutritionV2')).days)
      .flatMap(d=>d.meals||[]).flatMap(m=>m.items||[]).length),0);
    await starter.page.locator('.devfit-bottomnav a[href="workouts.html"]').click();
    await starter.page.locator('[data-mode="plan"]').click();
    const reps=starter.page.locator('input[data-f="repRange"]').first();
    assert.equal(await reps.inputValue(),'8–12');
    await reps.fill('10-14');
    const exercise=await starter.page.evaluate(()=>JSON.parse(localStorage.getItem('devfitTrainingV1')).plan.workouts[0].exercises[0]);
    assert.equal(exercise.tReps,10);
    assert.equal(exercise.tRepsMax,14);
    assert.deepEqual(starter.errors,[]);
    await starter.context.close();

    const offline=await fixture({restore:{ok:false}});
    await screen(offline.page,'#restore-retry');
    assert.equal(await offline.page.locator('#onb-overlay').isVisible(),false);
    assert.equal(await readData(offline.page),null);
    assert.deepEqual(offline.errors,[]);
    await offline.context.close();
    console.log('PASS: Home, log and Progress, reload, entitlement, optional/short setup, failed restore, mobile dark and desktop light');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
