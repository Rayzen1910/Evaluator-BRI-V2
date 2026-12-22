import * as pdfjsLib from "pdfjs-dist";
import pdfjsWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import mammoth from "mammoth";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

function extensionOf(file: File): string {
  const name = file.name.toLowerCase();
  const dot = name.lastIndexOf(".");
  if (dot >= 0) return name.slice(dot);
  if (file.type === "application/pdf") return ".pdf";
  if (
    file.type ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  )
    return ".docx";
  if (file.type === "text/plain") return ".txt";
  if (file.type === "text/markdown") return ".md";
  return "";
}

function cleanText(text: string): string {
  return text
    .replace(/[ \t]+/g, " ")
    .replace(/ +\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function extractPdfText(file: File): Promise<string> {
  let pdf: Awaited<ReturnType<typeof pdfjsLib.getDocument>["promise"]>;
  let loadingTask: ReturnType<typeof pdfjsLib.getDocument>;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    loadingTask = pdfjsLib.getDocument({ data });
    pdf = await loadingTask.promise;
  } catch {
    throw new Error(
      "File PDF ini rusak atau tidak dapat dibaca. Coba unggah file lain."
    );
  }

  try {
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      let pageText = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        pageText += item.str;
        pageText += item.hasEOL ? "\n" : " ";
      }
      pages.push(pageText);
      page.cleanup();
    }
    const text = cleanText(pages.join("\n\n"));
    if (!text) {
      throw new Error("PDF ini hanya berisi gambar atau kosong.");
    }
    return text;
  } catch (err) {
    if (
      err instanceof Error &&
      err.message === "PDF ini hanya berisi gambar atau kosong."
    ) {
      throw err;
    }
    throw new Error(
      "File PDF ini rusak atau tidak dapat dibaca. Coba unggah file lain."
    );
  } finally {
    await loadingTask.destroy().catch(() => undefined);
  }
}

async function extractDocxText(file: File): Promise<string> {
  let text: string;
  try {
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer });
    text = cleanText(result.value || "");
  } catch {
    throw new Error(
      "File Word ini rusak atau tidak dapat dibaca. Coba unggah file lain."
    );
  }
  if (!text) {
    throw new Error("Tidak ada teks yang bisa dibaca dari file Word ini.");
  }
  return text;
}

export async function extractScriptText(file: File): Promise<string> {
  const ext = extensionOf(file);

  if (ext === ".txt" || ext === ".md") {
    const text = (await file.text()).replace(/\r\n/g, "\n").trim();
    if (!text) {
      throw new Error("File ini kosong, jadi belum ada isi yang bisa dibaca.");
    }
    return text;
  }

  if (ext === ".docx") {
    return extractDocxText(file);
  }

  if (ext === ".pdf") {
    return extractPdfText(file);
  }

  throw new Error(
    "Jenis file ini belum didukung. Gunakan file PDF, Word (.docx), atau teks (.txt/.md)."
  );
}
