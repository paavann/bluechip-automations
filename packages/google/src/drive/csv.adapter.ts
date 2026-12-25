import { Readable } from 'node:stream';
import { google } from 'googleapis';
import { createGoogleOAuthClient } from '../auth/oauth.client.js';
import type { CandidateCsvRow, DriveCsvConfig, GoogleOAuthConfig } from '../types.js';

const CSV_HEADER = 'Name,Phone,Email,Location,YearsOfExperience,CapturedAt';
const LEGACY_HEADER_PREFIX = 'name,phone,email,capturedat';

export class DriveCsvAdapter {
  private readonly oauthConfig: GoogleOAuthConfig;
  private readonly csvConfig: DriveCsvConfig;
  private cachedFolderId: string | null = null;
  private cachedFileId: string | null = null;
  private cachedLines: string[] | null = null;

  constructor(oauthConfig: GoogleOAuthConfig, csvConfig: DriveCsvConfig) {
    this.oauthConfig = oauthConfig;
    this.csvConfig = csvConfig;
  }

  invalidateCache(): void {
    this.cachedFolderId = null;
    this.cachedFileId = null;
    this.cachedLines = null;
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
      return await this.appendCandidateRowWithDrive(drive, row, true);
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Google Drive CSV update failed'
      };
    }
  }

  private async appendCandidateRowWithDrive(
    drive: ReturnType<typeof google.drive>,
    row: CandidateCsvRow,
    allowCacheRetry: boolean
  ): Promise<{ success: boolean; fileId?: string; skippedDuplicate?: boolean; error?: string }> {
    const folderId =
      this.cachedFolderId ?? (await this.findOrCreateFolder(drive, this.csvConfig.folderName));
    this.cachedFolderId = folderId;

    const existingFileId =
      this.cachedFileId ?? (await this.findCsvFile(drive, this.csvConfig.fileName, folderId));
    this.cachedFileId = existingFileId;

    if (!existingFileId) {
      const initialLines = [CSV_HEADER, formatCsvRow(row)];
      const initialContent = `${initialLines.join('\n')}\n`;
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

      this.cachedFileId = created.data.id ?? null;
      this.cachedLines = initialLines;
      return { success: true, fileId: created.data.id ?? undefined };
    }

    let lines = this.cachedLines;
    if (!lines) {
      try {
        const existingRes = await drive.files.get(
          { fileId: existingFileId, alt: 'media' },
          { responseType: 'text' }
        );
        const currentCsv = typeof existingRes.data === 'string' ? existingRes.data : CSV_HEADER;
        lines = normalizeExistingCsvLines(currentCsv);
        this.cachedLines = lines;
      } catch (err) {
        if (allowCacheRetry && isDriveNotFoundError(err)) {
          this.invalidateCache();
          return await this.appendCandidateRowWithDrive(drive, row, false);
        }
        throw err;
      }
    }

    if (hasDuplicateRow(lines, row)) {
      return { success: true, fileId: existingFileId, skippedDuplicate: true };
    }

    const updatedLines = [...lines, formatCsvRow(row)];
    const updatedCsv = `${updatedLines.join('\n')}\n`;

    try {
      await drive.files.update({
        fileId: existingFileId,
        media: {
          mimeType: 'text/csv',
          body: Readable.from([updatedCsv])
        }
      });
    } catch (err) {
      if (allowCacheRetry && isDriveNotFoundError(err)) {
        this.invalidateCache();
        return await this.appendCandidateRowWithDrive(drive, row, false);
      }
      throw err;
    }

    this.cachedLines = updatedLines;
    return { success: true, fileId: existingFileId };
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

      this.invalidateCache();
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

function isDriveNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { code?: unknown; status?: unknown; response?: { status?: unknown } };
  return record.code === 404 || record.status === 404 || record.response?.status === 404;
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
