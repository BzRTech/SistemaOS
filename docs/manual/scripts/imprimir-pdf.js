// Imprime os HTMLs gerados por gerar-pdfs.py em PDF (A4) com o Chromium do Playwright.
// Cada documento sai em duas partes — capa (sem rodapé) e corpo (com rodapé e
// numeração) — que o gerar-pdfs.py junta depois.
const { chromium } = require('playwright');

const lista = JSON.parse(process.argv[2]);
const rodape = txt => `
  <div style="width:100%;font-family:Inter,sans-serif;font-size:8px;color:#6b7280;padding:0 16mm;display:flex;justify-content:space-between">
    <span>${txt}</span>
    <span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span>
  </div>`;

(async () => {
  const br = await chromium.launch();
  const page = await br.newPage();
  for (const it of lista) {
    await page.goto('file://' + it.html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.emulateMedia({ media: 'print' });
    // capa
    await page.evaluate(() => document.body.classList.add('so-capa'));
    await page.pdf({ path: it.pdf + '.capa', format: 'A4', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
    // corpo
    await page.evaluate(() => { document.body.classList.remove('so-capa'); document.body.classList.add('sem-capa'); });
    await page.pdf({
      path: it.pdf + '.corpo', format: 'A4', printBackground: true,
      displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: rodape(it.rodape),
      margin: { top: '16mm', bottom: '18mm', left: '16mm', right: '16mm' },
    });
    console.log('ok', it.pdf);
  }
  await br.close();
})().catch(e => { console.error(e); process.exit(1); });
