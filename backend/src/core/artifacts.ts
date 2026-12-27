import { PutObjectCommand, S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
import { uuid } from './contracts.js';

export function pdfObjectKey(orgId: string, versionId: string, digest: string): string {
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error('Invalid artifact digest.');
  return `organisations/${uuid.parse(orgId)}/reports/${uuid.parse(versionId)}/${digest}.pdf`;
}

export class PdfArtifacts {
  constructor(private readonly client: S3Client, private readonly bucket: string) {}

  async store(orgId: string, versionId: string, pdf: Uint8Array) {
    if (pdf.byteLength > 25 * 1024 * 1024 || Buffer.from(pdf.subarray(0, 5)).toString() !== '%PDF-') {
      throw new Error('Invalid PDF artifact.');
    }
    const digest = createHash('sha256').update(pdf).digest('hex');
    const key = pdfObjectKey(orgId, versionId, digest);
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket, Key: key, Body: pdf, ContentType: 'application/pdf',
      ChecksumSHA256: Buffer.from(digest, 'hex').toString('base64'),
    }));
    return { digest, size: pdf.byteLength };
  }

  async read(orgId: string, versionId: string, digest: string) {
    const object = await this.client.send(new GetObjectCommand({
      Bucket: this.bucket, Key: pdfObjectKey(orgId, versionId, digest),
    }));
    if (object.ContentLength === undefined || object.ContentLength < 5 || object.ContentLength > 25 * 1024 * 1024) {
      if (object.Body && 'destroy' in object.Body) object.Body.destroy();
      throw new Error('Stored artifact size is outside the allowed range.');
    }
    return object.Body;
  }
}
