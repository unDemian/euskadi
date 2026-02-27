import { createHash } from "node:crypto";
import { extname } from "node:path";
import { promises as fs } from "node:fs";
import mime from "mime-types";

export interface FileMetadata {
  path: string;
  ext: string;
  sizeBytes: number;
  sha256: string;
  mime: string;
}

export async function getFileMetadata(filePath: string): Promise<FileMetadata> {
  const stat = await fs.stat(filePath);
  const raw = await fs.readFile(filePath);
  const ext = extname(filePath).toLowerCase();
  return {
    path: filePath,
    ext,
    sizeBytes: stat.size,
    sha256: createHash("sha256").update(raw).digest("hex"),
    mime: mime.lookup(filePath) || "application/octet-stream"
  };
}
