import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import Database from 'better-sqlite3';

export interface LegacyReport {
  legacyJobId: string;
  status: string;
  questionCount: number;
  pdf: { size: number; sha256: string } | null;
  exclusion: 'ownership_unverified';
}

export async function legacyInventory(databasePath: string, reportDirectory: string): Promise<LegacyReport[]> {
  const db = new Database(databasePath, { readonly: true, fileMustExist: true });
  const root = await realpath(reportDirectory);
  let jobs: { id: string; status: string; question_count: number; pdf_path: string | null }[];
  try {
    jobs = db.prepare(`select id,status,pdf_path,
      case when json_valid(custom_questions_json)=1 then coalesce(json_array_length(custom_questions_json),0)
        else 0 end question_count from report_jobs order by id`).all() as typeof jobs;
  } finally {
    db.close();
  }
  const reports: LegacyReport[] = [];
  for (const job of jobs) {
    let pdf: LegacyReport['pdf'] = null;
    if (job.pdf_path) {
      let path: string | undefined;
      try {
        path = await realpath(resolve(root, job.pdf_path));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      if (path) {
        const within = relative(root, path);
        if (within && within !== '..' && !within.startsWith('../') && !within.startsWith('..\\') && !isAbsolute(within)) {
          const metadata = await stat(path);
          if (metadata.isFile()) {
            const hash = createHash('sha256');
            for await (const chunk of createReadStream(path)) hash.update(chunk);
            pdf = { size: metadata.size, sha256: hash.digest('hex') };
          }
        }
      }
    }
    reports.push({
      legacyJobId: job.id, status: job.status, questionCount: job.question_count, pdf, exclusion: 'ownership_unverified',
    });
  }
  return reports;
}
