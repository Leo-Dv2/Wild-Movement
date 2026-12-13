// Sesión local. IMPORTANTE: esto NO es seguridad. En local no existe aislamiento real entre usuarios;
// los permisos reales (autenticación, roles, RLS) llegarán con el backend en la Fase 8.
import { ensureLocalProfile } from '../services/profile-service.js';

export async function createLocalSession(repo) {
  const user = await ensureLocalProfile(repo);
  return { user, userId: user.id, roles: user.roles };
}
