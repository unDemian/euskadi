import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Settings } from "@shared/types";

export type ExtractionEngine = "native" | "gdocai" | "tesseract";

export interface ExtractionAttempt {
  engine: ExtractionEngine;
  status: "success" | "failed";
  durationMs: number;
  text: string;
  error: string | null;
}

export interface ExtractionOutcome {
  text: string;
  attempts: ExtractionAttempt[];
}

const OCR_IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp", ".gif"]);
const OCR_DOC_EXTS = new Set([".pdf", ".doc", ".docx"]);

function nowMs(): number {
  return Date.now();
}

type PdfParseResult = { text: string };
type PdfParseFn = (buffer: Buffer, options?: unknown) => Promise<PdfParseResult>;

let xlsxModulePromise: Promise<typeof import("xlsx")> | null = null;
let pdfParseFnPromise: Promise<PdfParseFn> | null = null;
let mammothModulePromise: Promise<typeof import("mammoth")> | null = null;
let documentAiModulePromise: Promise<typeof import("@google-cloud/documentai")> | null = null;

async function loadXlsxModule(): Promise<typeof import("xlsx")> {
  xlsxModulePromise ??= import("xlsx");
  return xlsxModulePromise;
}

async function loadPdfParseFn(): Promise<PdfParseFn> {
  pdfParseFnPromise ??= import("pdf-parse").then((module) => {
    const candidate = (module as { default?: unknown }).default ?? module;
    if (typeof candidate !== "function") {
      throw new Error("pdf-parse did not export a callable default");
    }
    return candidate as PdfParseFn;
  });
  return pdfParseFnPromise;
}

async function loadMammothModule(): Promise<typeof import("mammoth")> {
  mammothModulePromise ??= import("mammoth");
  return mammothModulePromise;
}

async function loadDocumentAiModule(): Promise<typeof import("@google-cloud/documentai")> {
  documentAiModulePromise ??= import("@google-cloud/documentai");
  return documentAiModulePromise;
}

export class ExtractionService {
  async extract(
    filePath: string,
    mimeType: string,
    cloudOcrEnabled: boolean,
    settings: Settings
  ): Promise<ExtractionOutcome> {
    const attempts: ExtractionAttempt[] = [];
    const nativeAttempt = await this.runAttempt("native", () => this.extractNative(filePath));
    attempts.push(nativeAttempt);

    if (nativeAttempt.status === "success" && nativeAttempt.text.trim().length >= 40) {
      return { text: nativeAttempt.text, attempts };
    }

    const ext = path.extname(filePath).toLowerCase();
    const ocrEligible = OCR_IMAGE_EXTS.has(ext) || OCR_DOC_EXTS.has(ext) || mimeType.startsWith("image/");

    if (cloudOcrEnabled && ocrEligible) {
      const cloudAttempt = await this.runAttempt("gdocai", () => this.extractGoogleDocumentAI(filePath, mimeType, settings));
      attempts.push(cloudAttempt);
      if (cloudAttempt.status === "success" && cloudAttempt.text.trim().length > 0) {
        return { text: cloudAttempt.text, attempts };
      }
    }

    if (ocrEligible) {
      const localAttempt = await this.runAttempt("tesseract", () => this.extractWithTesseract(filePath));
      attempts.push(localAttempt);
      if (localAttempt.status === "success") {
        return { text: localAttempt.text, attempts };
      }
    }

    return { text: nativeAttempt.text, attempts };
  }

  private async runAttempt(engine: ExtractionEngine, worker: () => Promise<string>): Promise<ExtractionAttempt> {
    const started = nowMs();
    try {
      const text = await worker();
      return {
        engine,
        status: "success",
        durationMs: nowMs() - started,
        text,
        error: null
      };
    } catch (error) {
      return {
        engine,
        status: "failed",
        durationMs: nowMs() - started,
        text: "",
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  private async extractNative(filePath: string): Promise<string> {
    const ext = path.extname(filePath).toLowerCase();

    if (ext === ".txt" || ext === ".csv" || ext === ".json") {
      return fs.readFile(filePath, "utf8");
    }

    if (ext === ".xls" || ext === ".xlsx") {
      const xlsx = await loadXlsxModule();
      const workbook = xlsx.readFile(filePath, { cellDates: true });
      const output: string[] = [];
      for (const sheetName of workbook.SheetNames) {
        const ws = workbook.Sheets[sheetName];
        if (!ws) {
          continue;
        }
        const rows = xlsx.utils.sheet_to_json<Record<string, unknown>>(ws, { raw: false });
        for (const row of rows) {
          output.push(Object.values(row).map((value) => String(value ?? "")).join(" | "));
        }
      }
      return output.join("\n");
    }

    if (ext === ".pdf") {
      const pdfParse = await loadPdfParseFn();
      const buffer = await fs.readFile(filePath);
      const parsed = await pdfParse(buffer);
      return parsed.text;
    }

    if (ext === ".docx") {
      const mammoth = await loadMammothModule();
      const result = await mammoth.extractRawText({ path: filePath });
      return result.value;
    }

    return "";
  }

  private async extractGoogleDocumentAI(filePath: string, mimeType: string, settings: Settings): Promise<string> {
    if (!settings.gcpServiceAccountPath || !settings.gcpProjectId || !settings.gcpLocation || !settings.gcpProcessorId) {
      throw new Error("Cloud OCR settings are incomplete");
    }

    const { DocumentProcessorServiceClient } = await loadDocumentAiModule();
    const client = new DocumentProcessorServiceClient({
      keyFilename: settings.gcpServiceAccountPath
    });

    const processorName = `projects/${settings.gcpProjectId}/locations/${settings.gcpLocation}/processors/${settings.gcpProcessorId}`;
    const buffer = await fs.readFile(filePath);

    const [result] = await client.processDocument({
      name: processorName,
      rawDocument: {
        content: buffer.toString("base64"),
        mimeType
      }
    });

    return result.document?.text ?? "";
  }

  private async extractWithTesseract(filePath: string): Promise<string> {
    const tesseractPath = this.resolveTesseractPath();

    return new Promise((resolve, reject) => {
      const child = spawn(tesseractPath, [filePath, "stdout", "-l", "eng"]);

      let stdout = "";
      let stderr = "";

      child.stdout.on("data", (chunk) => {
        stdout += String(chunk);
      });

      child.stderr.on("data", (chunk) => {
        stderr += String(chunk);
      });

      child.on("error", reject);
      child.on("close", (code) => {
        if (code === 0) {
          resolve(stdout);
          return;
        }
        reject(new Error(stderr || `tesseract exited with ${code}`));
      });
    });
  }

  private resolveTesseractPath(): string {
    if (process.env.TESSERACT_PATH) {
      return process.env.TESSERACT_PATH;
    }

    if (process.platform === "win32") {
      return path.join(process.resourcesPath, "tesseract", "tesseract.exe");
    }

    return "tesseract";
  }
}
