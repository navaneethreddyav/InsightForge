import { legacyInventory } from './legacy-inventory.js';

const [databasePath, artifactDirectory] = process.argv.slice(2);
if (!databasePath || !artifactDirectory) throw new Error('Provide snapshot database path and artifact directory.');
const reports = await legacyInventory(databasePath, artifactDirectory);
console.log(JSON.stringify({
  readOnly: true,
  reportCount: reports.length,
  artifactCount: reports.filter(report => report.pdf !== null).length,
  reports,
}, null, 2));
