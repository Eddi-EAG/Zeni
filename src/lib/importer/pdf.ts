import type { PdfPage } from './tradeRepublic'

/** Extrait le texte positionné de chaque page. pdf.js n'est chargé qu'au moment d'importer. */
export async function readPdf(data: ArrayBuffer): Promise<PdfPage[]> {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise
  const pages: PdfPage[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent()
    pages.push(
      tc.items
        .filter((i): i is typeof i & { str: string; transform: number[] } => 'str' in i && !!i.str.trim())
        .map((i) => ({ x: i.transform[4], y: i.transform[5], str: i.str })),
    )
  }
  await doc.cleanup()
  return pages
}
