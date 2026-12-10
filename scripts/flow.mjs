import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'], headless: 'new' });
const p = await b.newPage();
await p.setViewport({ width: 420, height: 1500 });
p.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
p.on('dialog', async (d) => { console.log('DIALOG:', d.message().slice(0, 400)); await d.accept(); });
await p.goto('http://localhost:8081/', { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 6000));
await p.evaluate(() => [...document.querySelectorAll('div')].find((d) => d.textContent === 'SPYx')?.click());
await new Promise((r) => setTimeout(r, 7000));
await p.screenshot({ path: process.env.HOME + '/shots/order.png' });
// click place order (connects the web debug wallet, then runs full flow to Jupiter)
await p.evaluate(() => [...document.querySelectorAll('div')].find((d) => /place order/i.test(d.textContent) && d.children.length <= 1)?.click());
await new Promise((r) => setTimeout(r, 15000));
await p.screenshot({ path: process.env.HOME + '/shots/order2.png' });
await b.close();
