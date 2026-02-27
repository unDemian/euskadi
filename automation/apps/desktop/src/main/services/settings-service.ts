import { promises as fs } from "node:fs";
import type { AppDatabase } from "@main/db/client";
import type { Settings, SettingsInput } from "@shared/types";

interface ServiceAccountShape {
  client_email?: string;
  private_key?: string;
  project_id?: string;
}

export class SettingsService {
  constructor(private readonly db: AppDatabase) {}

  async getSettings(): Promise<Settings> {
    return this.db.getSettings();
  }

  async setSettings(input: SettingsInput): Promise<void> {
    await this.validateServiceAccount(input.gcpServiceAccountPath);

    await this.db.setSetting("gcpServiceAccountPath", input.gcpServiceAccountPath);
    await this.db.setSetting("gcpProjectId", input.gcpProjectId);
    await this.db.setSetting("gcpLocation", input.gcpLocation);
    await this.db.setSetting("gcpProcessorId", input.gcpProcessorId);
    await this.db.setSetting("credentialsValidatedAt", new Date().toISOString());
  }

  private async validateServiceAccount(filePath: string): Promise<void> {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as ServiceAccountShape;

    if (!parsed.client_email || !parsed.private_key || !parsed.project_id) {
      throw new Error("Invalid GCP service account file: required fields missing");
    }
  }
}
