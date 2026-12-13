import { convertLegacy, normalizeLegacy } from '../domain/legacy-converter.js';
import { shortHash } from '../shared/ids.js';
import { AppError } from '../shared/errors.js';

const exerciseMap = async (repo) => new Map((await repo.list('exercises')).map((e) => [e.nameKey, e.id]));

/** Analiza una copia del HTML antiguo sin guardar nada. Devuelve el resumen para confirmar. */
export async function previewLegacyImport(repo, text, userId) {
  if (!normalizeLegacy(text)) throw new AppError('LEGACY_UNREADABLE', 'No se ha podido leer esa copia. Pega el contenido completo de «Mostrar copia» del HTML antiguo.');
  const hash = shortHash(text);
  const done = await repo.getMeta('legacyImports', []);
  const result = convertLegacy(text, { userId, existingExercises: await exerciseMap(repo), source: { type: 'legacy-html', hash } });
  return { ...result, hash, alreadyImported: done.includes(hash) };
}

/** Guarda la importación de forma atómica (todo o nada). Rechaza repetir la misma copia. */
export async function runLegacyImport(repo, text, userId) {
  const p = await previewLegacyImport(repo, text, userId);
  if (p.alreadyImported) throw new AppError('LEGACY_DUPLICATE', 'Esta copia ya se importó antes. No se ha duplicado nada.');
  await repo.insertRecords(p.records);
  await repo.setMeta('legacyImports', [...(await repo.getMeta('legacyImports', [])), p.hash]);
  return p.summary;
}
