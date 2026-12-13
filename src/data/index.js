// Punto único para elegir el backend de datos. En la Fase 8 se añadirá aquí el repositorio de Supabase.
import { IndexedDbRepository } from './indexeddb-repository.js';

export async function openRepository() {
  const repo = new IndexedDbRepository();
  await repo.init();
  return repo;
}
