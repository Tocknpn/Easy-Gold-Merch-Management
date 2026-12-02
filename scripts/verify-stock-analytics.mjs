import { chromium } from 'playwright-core';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const page = await browser.newPage({viewport:{width:1440,height:1000}});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
// Local preview only: disable the connected backend and use the app's shipped demo dataset.
await page.route('**/src/lib/supabase.ts',route=>route.fulfill({contentType:'application/javascript',body:'export const supabase=null; export const isSupabaseConfigured=()=>false; export const getSupabase=()=>null; export const SUPABASE_URL=""; export const SUPABASE_ANON_KEY="";'}));
await page.addInitScript(()=>localStorage.setItem('sf_user',JSON.stringify({id:'preview',email:'preview@example.test',fullName:'Analytics preview',role:'admin',department:'MKT',status:'Active'})));
fs.mkdirSync('.impeccable/review',{recursive:true});
try {
  await page.goto('http://localhost:8091/stock-analytics');
  await page.getByRole('heading',{name:'Stock & request analytics'}).waitFor();
  await page.getByLabel('Date from',{exact:true}).fill('2026-08-01');
  await page.getByLabel('Date to',{exact:true}).fill('2026-09-30');
  await page.getByRole('heading',{name:'Item request heatmap'}).waitFor();
  await page.screenshot({path:'.impeccable/review/desktop.png',fullPage:true});
  assert.equal(await page.locator('h2').count(),6);
  assert.equal(await page.getByText('Attention queue',{exact:true}).count(),0);
  await page.getByLabel('Team contribution metric').selectOption('value');
  await page.getByLabel('Stock warehouse').selectOption('cs');
  await page.getByLabel('Search heatmap items').fill('NOT-A-REAL-ITEM');
  await page.getByText('No matching requests. Try a wider date range.').first().waitFor();
  await page.getByLabel('Search heatmap items').fill('');
  await page.getByLabel('Stock warehouse').selectOption('all');
  await page.getByLabel('Team contribution metric').selectOption('requests');
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:'.impeccable/review/mobile.png',fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Page must not overflow horizontally');
  await page.getByLabel('Date from',{exact:true}).fill('2020-01-01');
  await page.getByLabel('Date to',{exact:true}).fill('2020-01-02');
  await page.screenshot({path:'.impeccable/review/empty.png',fullPage:true});
  await page.getByLabel('Date from',{exact:true}).fill('2026-12-01');
  await page.getByRole('alert').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Six charts, selectors, heatmap search, mobile overflow, empty and invalid periods passed. Demo data only.');
} finally {await browser.close();}
