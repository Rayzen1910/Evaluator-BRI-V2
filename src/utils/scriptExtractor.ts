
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
  if (file.type === "text/csv") return ".csv";
  if (
    file.type ===
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  )
    return ".xlsx";
  if (
    file.type === "application/vnd.ms-excel" ||
    file.type === "application/vnd.ms-excel.sheet.binary.macroEnabled.12"
  )
    return ".xls";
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
  const [pdfjsLib, pdfjsWorkerModule] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerModule.default;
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
  const mammothModule = await import("mammoth");
  const mammoth = mammothModule.default ?? mammothModule;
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

const MAX_SPREADSHEET_BYTES = 15 * 1024 * 1024;

async function extractSpreadsheetText(file: File, ext: string): Promise<string> {
  const label = ext === ".csv" ? "CSV" : "Excel";
  if (file.size > MAX_SPREADSHEET_BYTES) {
    throw new Error(
      `Ukuran file ${label} terlalu besar (maksimal 15 MB). Coba kecilkan atau bagi file terlebih dahulu.`
    );
  }
  const XLSX = await import("xlsx");
  let workbook: ReturnType<typeof XLSX.read>;
  try {
    const arrayBuffer = await file.arrayBuffer();
    workbook = XLSX.read(arrayBuffer, { type: "array" });
  } catch {
    throw new Error(
      `File ${label} ini rusak atau tidak dapat dibaca. Coba unggah file lain.`
    );
  }

  const sections: string[] = [];
  for (const sheetName of workbook.SheetNames) {
    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) continue;
    const rows = XLSX.utils.sheet_to_json(worksheet, {
      header: 1,
      defval: "",
      raw: true,
    }) as unknown[][];

    const lines: string[] = [];
    for (const row of rows) {
      const cells = row.map((cell) =>
        String(cell ?? "")
          .replace(/\r\n/g, "\n")
          .replace(/\n/g, " ")
          .replace(/\|/g, "\\|")
          .trim()
      );
      while (cells.length > 0 && cells[cells.length - 1] === "") {
        cells.pop();
      }
      if (cells.every((cell) => cell === "")) continue;
      lines.push(`| ${cells.join(" | ")} |`);
    }

    if (lines.length === 0) continue;
    sections.push(`## Sheet: ${sheetName}\n\n${lines.join("\n")}`);
  }

  const text = cleanText(sections.join("\n\n"));
  if (!text) {
    throw new Error(
      `Tidak ada teks yang bisa dibaca dari file ${label} ini.`
    );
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

  if (ext === ".xlsx" || ext === ".xls" || ext === ".csv") {
    return extractSpreadsheetText(file, ext);
  }

  throw new Error(
    "Jenis file ini belum didukung. Gunakan file PDF, Word (.docx), Excel (.xlsx/.xls), CSV (.csv), atau teks (.txt/.md)."
  );
}
