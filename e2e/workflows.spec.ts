import { test, type Page } from '@playwright/test';
import { workflows } from './workflows.mjs';
import { teamWorkflows } from './team.mjs';

function driver(page:Page) {
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  return {
    errors,
    install:(fn:()=>void)=>page.addInitScript(fn),
    open:(url:string)=>page.goto(url),
    evaluate:(fn:Function,...args:unknown[])=>page.evaluate('('+fn.toString()+')(...'+JSON.stringify(args)+')'),
  };
}

test('site records survive reload and remain isolated',async ({page,baseURL},testInfo)=>{
  await workflows(driver(page),baseURL,testInfo.project.name==='mobile');
});

test('two supervisors share a site and keep personal records separate',async({page,browser,baseURL},testInfo)=>{
  test.skip(testInfo.project.name!=='desktop','The two-session scenario uses desktop navigation.');
  const other=await browser.newContext();
  try {await teamWorkflows(driver(page),driver(await other.newPage()),baseURL);}
  finally {await other.close();}
});
