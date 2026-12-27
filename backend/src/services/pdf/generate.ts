// Real Puppeteer PDF generation (Phase 4). Per the approved architecture
// (docs decisions "Backend owns PDF generation and email, not n8n" +
// declarative-questing-kahn.md's PDF section): fresh launch()/close() per
// job, never a long-lived idle browser instance -- this app only ever
// generates one report at a time (single-active-job rule), so there is no
// benefit to pooling and a real cost (idle Chromium holding ~100s of MB).
//
// Phase 5 security review: `--no-sandbox` was carried forward from the
// architecture doc's "acceptable for a trusted single-user local machine"
// note without ever actually being tested against the alternative. Tested
// live on this machine: `puppeteer.launch({ headless: true })` with no
// special args launches and renders a real PDF successfully -- Chromium's
// sandbox is not actually blocked here (this process runs as a normal user,
// not root/a restrictive container, which is the usual reason --no-sandbox
// gets reached for). Since all HTML rendered here is our own
// escapeHtml()-sanitized template (confirmed live: fresh XSS payloads
// produce zero live <script> tags and `pdfinfo` reports "JavaScript: no"),
// the sandbox has little to defend against today -- but keeping it costs
// nothing and is real defense-in-depth against a future Chromium renderer
// bug or a future regression in the escaping path. Flag removed.

import puppeteer from 'puppeteer';

export interface GeneratePdfOptions {
  /** Optional page-number footer. Off by default to keep the common case simple. */
  headerFooter?: boolean;
  offline?: boolean;
}

export async function generatePdfFromHtml(html: string, options: GeneratePdfOptions = {}): Promise<Buffer> {
  const browser = await puppeteer.launch({
    headless: true,
  });
  try {
    const page = await browser.newPage();
    if (options.offline) {
      await page.setOfflineMode(true);
      await page.setJavaScriptEnabled(false);
    }
    await page.setContent(html, { waitUntil: 'load' });
    const pdfUint8 = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '18mm', bottom: '16mm', left: '14mm', right: '14mm' },
      displayHeaderFooter: !!options.headerFooter,
      headerTemplate: '<span></span>',
      footerTemplate: options.headerFooter
        ? '<div style="font-size:8px;width:100%;text-align:center;color:#888;">' +
          '<span class="pageNumber"></span> / <span class="totalPages"></span></div>'
        : '<span></span>',
    });
    return Buffer.from(pdfUint8);
  } finally {
    await browser.close();
  }
}
