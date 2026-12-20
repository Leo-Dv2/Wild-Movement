// Perfil local. Con un solo usuario, la misma persona es entrenador y atleta ("autoentrenado"):
// se crean los perfiles y un vínculo marcado `self`, de modo que el modelo ya es el multiusuario.
import { newId, nowIso } from '../shared/ids.js';

export async function ensureLocalProfile(repo) {
  let userId = await repo.getMeta('localUserId');
  let user = userId ? await repo.get('users', userId) : null;
  if (!user) {
    const existing = (await repo.list('users')).find((u) => u.roles?.includes('coach'));
    if (existing) { user = existing; await repo.setMeta('localUserId', existing.id); }
  }
  if (!user) {
    userId = newId();
    const t = nowIso();
    const base = { ownerId: userId, createdAt: t, updatedAt: t, deletedAt: null };
    user = { ...base, id: userId, displayName: 'Yo', roles: ['coach', 'athlete'] };
    await repo.insertRecords({
      users: [user],
      coachProfiles: [{ ...base, id: newId(), userId }],
      athleteProfiles: [{ ...base, id: newId(), userId }],
      coachAthleteLinks: [{ ...base, id: newId(), coachId: userId, athleteId: userId, status: 'active', self: true }],
    });
    await repo.setMeta('localUserId', userId);
  }
  repo.setOwner(user.id);
  return user;
}
