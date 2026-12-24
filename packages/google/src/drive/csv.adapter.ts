import { Readable } from 'node:stream';
import { google } from 'googleapis';
import { createGoogleOAuthClient } from '../auth/oauth.client.js';
import type { CandidateCsvRow, DriveCsvConfig, GoogleOAuthConfig } from '../types.js';

const CSV_HEADER = 'Name,Phone,Email,Location,YearsOfExperience,CapturedAt';
const LEGACY_HEADER_PREFIX = 'name,phone,email,capturedat';

export class DriveCsvAdapter {
  private readonly oauthConfig: GoogleOAuthConfig;
  private readonly csvConfig: DriveCsvConfig;

  constructor(oauthConfig: GoogleOAuthConfig, csvConfig: DriveCsvConfig) {
    this.oauthConfig = oauthConfig;
    this.csvConfig = csvConfig;
  }

  async appendCandidateRow(
    row: CandidateCsvRow
  ): Promise<{ success: boolean; fileId?: string; skippedDuplicate?: boolean; error?: string }> {
    const auth = createGoogleOAuthClient(this.oauthConfig);
    if (!auth) {
      return { success: false, error: 'Google OAuth token not configured or missing' };
    }

    const drive = google.drive({ version: 'v3', auth });

    try {
      const folderId = await this.findOrCreateFolder(drive, this.csvConfig.folderName);
      const existingFileId = await this.findCsvFile(drive, this.csvConfig.fileName, folderId);

      if (!existingFileId) {
        const initialContent = `${CSV_HEADER}\n${formatCsvRow(row)}\n`;
        const created = await drive.files.create({
          requestBody: {
            name: this.csvConfig.fileName,
            parents: [folderId],
            mimeType: 'text/csv'
          },
          media: {
            mimeType: 'text/csv',
            body: Readable.from([initialContent])
          },
          fields: 'id'
        });

        return { success: true, fileId: created.data.id ?? undefined };
      }

      const existingRes = await drive.files.get(
        { fileId: existingFileId, alt: 'media' },
        { responseType: 'text' }
      );

      const currentCsv = typeof existingRes.data === 'string' ? existingRes.data : CSV_HEADER;
      const lines = normalizeExistingCsvLines(currentCsv);

      if (hasDuplicateRow(lines, row)) {
        return { success: true, fileId: existingFileId, skippedDuplicate: true };
      }

      lines.push(formatCsvRow(row));
      const updatedCsv = `${lines.join('\n')}\n`;

      await drive.files.update({
        fileId: existingFileId,
        media: {
          mimeType: 'text/csv',
          body: Readable.from([updatedCsv])
        }
      });

      return { success: true, fileId: existingFileId };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Google Drive CSV update failed'
      };
    }
  }

  /**
   * Deletes only the configured CSV file inside the configured Drive folder, leaving folders and other files untouched.
   */
  async deleteCsvFile(): Promise<{
    success: boolean;
    deletedFileIds: string[];
    error?: string;
  }> {
    const auth = createGoogleOAuthClient(this.oauthConfig);
    if (!auth) {
      return {
        success: false,
        deletedFileIds: [],
        error: 'Google OAuth token not configured or missing'
      };
    }

    const drive = google.drive({ version: 'v3', auth });

    try {
      const folderId = await this.findFolderId(drive, this.csvConfig.folderName);
      if (!folderId) {
        return { success: true, deletedFileIds: [] };
      }

      const escaped = escapeDriveQueryValue(this.csvConfig.fileName);
      const listRes = await drive.files.list({
        q: `name='${escaped}' and '${folderId}' in parents and trashed=false`,
        fields: 'files(id, name)',
        spaces: 'drive',
        pageSize: 20
      });

      const deletedFileIds: string[] = [];
      for (const file of listRes.data.files ?? []) {
        if (!file.id) continue;
        await drive.files.delete({ fileId: file.id });
        deletedFileIds.push(file.id);
      }

      return { success: true, deletedFileIds };
    } catch (err) {
      return {
        success: false,
        deletedFileIds: [],
        error: err instanceof Error ? err.message : 'Google Drive CSV deletion failed'
      };
    }
  }

  private async findFolderId(
    drive: ReturnType<typeof google.drive>,
    folderName: string
  ): Promise<string | null> {
    const escaped = escapeDriveQueryValue(folderName);
    const listRes = await drive.files.list({
      q: `name='${escaped}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
      fields: 'files(id, name)',
      spaces: 'drive',
      pageSize: 5
    });

    return listRes.data.files?.[0]?.id ?? null;
  }

  private async findOrCreateFolder(
    drive: ReturnType<typeof google.drive>,
    folderName: string
  ): Promise<string> {
    const existingId = await this.findFolderId(drive, folderName);
    if (existingId) return existingId;

    const created = await drive.files.create({
      requestBody: {
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder'
      },
      fields: 'id'
    });

    if (!created.data.id) {
      throw new Error(`Failed to create Drive folder: ${folderName}`);
    }
    return created.data.id;
  }

  private async findCsvFile(
    drive: ReturnType<typeof google.drive>,
    fileName: string,
    folderId: string
  ): Promise<string | null> {
    const escaped = escapeDriveQueryValue(fileName);
    const listRes = await drive.files.list({
      q: `name='${escaped}' and '${folderId}' in parents and trashed=false`,
      fields: 'files(id, name)',
      spaces: 'drive',
      pageSize: 5
    });

    return listRes.data.files?.[0]?.id ?? null;
  }
}

export function normalizeExistingCsvLines(rawCsv: string): string[] {
  const rawLines = rawCsv
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);

  if (rawLines.length === 0) {
    return [CSV_HEADER];
  }

  const headerCols = parseCsvLine(rawLines[0] ?? '').map((c) => c.trim().toLowerCase());
  const isLegacyFourCol = headerCols.join(',') === LEGACY_HEADER_PREFIX;
  if (!isLegacyFourCol) {
    return [CSV_HEADER, ...rawLines.slice(1)];
  }

  // Migrate legacy 4-column rows (Name,Phone,Email,CapturedAt) cleanly to the 6-column schema.
  const migrated = [CSV_HEADER];
  for (let i = 1; i < rawLines.length; i++) {
    const cols = parseCsvLine(rawLines[i] ?? '');
    migrated.push(
      [
        escapeCsvCell(cols[0] ?? ''),
        escapeCsvCell(cols[1] ?? ''),
        escapeCsvCell(cols[2] ?? ''),
        '',
        '',
        escapeCsvCell(cols[3] ?? '')
      ].join(',')
    );
  }
  return migrated;
}

function formatCsvRow(row: CandidateCsvRow): string {
  const yearsText = Number.isFinite(row.yearsExperience) ? String(row.yearsExperience) : '0';
  return [
    escapeCsvCell(row.name),
    escapeCsvCell(row.phone ?? ''),
    escapeCsvCell(row.email ?? ''),
    escapeCsvCell(row.location ?? ''),
    escapeCsvCell(yearsText),
    escapeCsvCell(row.capturedAt)
  ].join(',');
}

function escapeCsvCell(value: string): string {
  const normalized = value.replace(/\r?\n/g, ' ').trim();
  if (/[",]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/'/g, "\\'");
}

function hasDuplicateRow(lines: string[], row: CandidateCsvRow): boolean {
  const targetEmail = (row.email ?? '').trim().toLowerCase();
  const targetName = row.name.trim().toLowerCase();
  const targetPhone = (row.phone ?? '').replace(/\D/g, '');

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = parseCsvLine(line);
    const existingName = (cols[0] ?? '').trim().toLowerCase();
    const existingPhone = (cols[1] ?? '').replace(/\D/g, '');
    const existingEmail = (cols[2] ?? '').trim().toLowerCase();

    if (targetEmail && existingEmail === targetEmail) return true;
    if (targetPhone && existingPhone === targetPhone && existingName === targetName) return true;
  }
  return false;
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const next = line[i + 1];

    if (ch === '"' && inQuotes && next === '"') {
      current += '"';
      i++;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === ',' && !inQuotes) {
      cells.push(current);
      current = '';
      continue;
    }
    current += ch ?? '';
  }

  cells.push(current);
  return cells;
}
