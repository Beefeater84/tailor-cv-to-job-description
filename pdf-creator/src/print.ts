// Prints HTML to PDF with headless Chromium, without JavaScript and without network, and sets the metadata of the file.
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { chromium } from "playwright";
import { PdfCreatorError } from "./errors.ts";

export async function printHtml(html: string): Promise<Uint8Array> {
  const browser = await chromium.launch({ headless: true }).catch((error: unknown) => {
    throw new PdfCreatorError(
      `Chromium does not start. Run "npm run setup" in pdf-creator/ to install it.\n${error instanceof Error ? error.message : String(error)}`,
    );
  });
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true, serviceWorkers: "block" });
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load" });
    return await page.pdf({ preferCSSPageSize: true, printBackground: false, tagged: true });
  } finally {
    await browser.close().catch(() => {});
  }
}

/** Title and author only: the names of the browser and the PDF library are removed. */
export async function setMetadata(pdf: Uint8Array, { title, author }: { title: string; author: string }): Promise<Uint8Array> {
  const document = await PDFDocument.load(pdf, { updateMetadata: false });
  document.setTitle(title, { showInWindowTitleBar: true });
  document.setAuthor(author);
  const info = document.context.lookup(document.context.trailerInfo.Info);
  if (info instanceof PDFDict) for (const key of ["Creator", "Producer"]) info.delete(PDFName.of(key));
  return document.save({ updateFieldAppearances: false });
}
