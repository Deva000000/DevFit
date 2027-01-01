// Owner panel in a real browser with a pretend server: node tests/admin-browser.cjs
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..'),evil=`<img src=x onerror="window.ran=1">`,calls=[];
const now=new Date().toISOString(),receipt={id:'c3c5014a-de80-48c4-8809-333f3accd6ae',email:'person@example.invalid',payer_name:'Person '+evil,status:'pending',offer_code:'app_pro',expected_amount_cents:1990,detected_amount_cents:900,uploaded_at:now};
const person={email:receipt.email,name:evil,state:'free',last_seen:now,joined_at:now};
const replies={overview:{strongPassword:true,strongSecrets:true,emailReady:true,overview:{members:{total:1,pro:0,ending:0,expired:0,blocked:0,joinedToday:1,joinedWeek:1},active:{today:1,week:1},signInsToday:1,receipts:1,refunds:0,students:0,support:0,security:0,problems:0,monthCents:0,databaseBytes:1e7},activity:[{id:1,at:now,email:receipt.email,kind:'sign_in',detail:'new|iPhone '+evil}]},
  members:{total:1,members:[person]},member:{member:person,trainer:null,coach:null,devices:[],orders:[],receipts:[receipt],activity:[]},payments:{payments:[receipt]},paymentProof:{url:'/app-icon-192.png'},paymentAmount:{ok:true},approvePayment:{ok:true,email:receipt.email,expiry:'2027-02-02'}};
(async()=>{
  const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];let open=false,asked='';
  page.on('pageerror',e=>errors.push(String(e)));page.on('dialog',d=>{asked=d.message();d.accept();});
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());if(url.hostname!=='app.test')return route.fulfill({body:''});
    if(url.pathname==='/owner-admin')return route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(root,'admin.html'))});
    if(url.pathname==='/api/admin'){const body=route.request().postDataJSON();calls.push(body);
      if(body.action==='login'){open=body.password==='right';return route.fulfill({status:open?200:401,json:open?{ok:true}:{error:'bad_password'}});}
      return route.fulfill({status:open?200:401,json:open?replies[body.action]||{ok:true}:{error:'admin_session_required'}});}
    const file=path.join(root,url.pathname);return fs.existsSync(file)?route.fulfill({body:fs.readFileSync(file)}):route.fulfill({status:404,body:''});
  });
  await page.goto('http://app.test/owner-admin');
  await page.fill('#pw','wrong');await page.click('#lock button');await page.getByText('Wrong password.').waitFor();
  await page.fill('#pw','right');await page.click('#lock button');await page.getByText('Needs you').waitFor();
  assert.ok(await page.getByText(receipt.email).first().isVisible());assert.ok(await page.getByText('new device').isVisible());
  await page.locator('#tabs button',{hasText:'Members'}).click();await page.locator('#view .row').first().click();await page.getByRole('heading',{name:'Devices'}).waitFor();await page.click('#sheet-close');
  await page.locator('#tabs button',{hasText:'Payments'}).click();await page.locator('#view .row').first().click();
  await page.getByLabel('Amount on the receipt').fill('9');await page.getByRole('button',{name:/Approve/}).click();await page.getByText('has Pro until 2 Feb 2027').waitFor();
  assert.match(asked,/amount is different/i);assert.equal(calls.filter(c=>c.action==='approvePayment').length,1);assert.ok(!calls.some(c=>c.action==='activate'));
  assert.equal(await page.evaluate(()=>window.ran),undefined,'names, devices and receipts are shown as text only');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
  await browser.close();console.log('PASS: unlock, activity, member, receipt approval, hostile text');
})().catch(e=>{console.error(e);process.exitCode=1;});
