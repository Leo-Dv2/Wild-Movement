# Guía: sincronizar el móvil y el ordenador (Supabase gratuito)

Tiempo aproximado: 15 minutos. Solo se hace una vez. **Antes de empezar, descarga una copia de seguridad en cada dispositivo** (Ajustes → Descargar copia).

> Los nombres exactos de los menús de Supabase pueden cambiar con el tiempo. Si algo no coincide, busca la opción equivalente.
> Esta guía no se ha podido probar contra un proyecto real de Supabase; por eso la app incluye un **Diagnóstico** (Ajustes → Sincronización) que te dirá qué falla.

## 1. Crear el proyecto
1. Entra en **supabase.com** y crea una cuenta gratuita.
2. Crea un proyecto nuevo (*New project*). Elige una región de la UE (por ejemplo, Fráncfort) y apunta la **contraseña de la base de datos** (no la usarás en la app, pero guárdala).
3. Espera un par de minutos a que termine de crearse.

## 2. Crear la tabla y las reglas de acceso
1. En el proyecto, abre **SQL Editor** → *New query*.
2. Abre el archivo `supabase/schema.sql` de esta carpeta, **copia todo su contenido** y pégalo.
3. Pulsa **Run**. Debe decir que se ha ejecutado correctamente. Puedes ejecutarlo más de una vez sin problema.

## 3. Activar el acceso por correo y contraseña
1. Ve a **Authentication** → *Sign In / Providers* (o *Providers*) → **Email**. Debe estar activado.
2. Recomendado: **desactiva «Confirm email»** (confirmar correo). Así podrás entrar nada más crear la cuenta. Si lo dejas activado, tendrás que confirmar el correo desde el enlace que te llegue.

## 4. Copiar los dos datos del proyecto
En **Project Settings → API** (o en el botón **Connect**) copia:
- **Project URL** (algo como `https://xxxx.supabase.co`).
- La **clave pública**, llamada *anon* o *publishable*.

**Nunca uses la clave secreta (*service_role* / *secret*).** La clave pública está pensada para ir en la app; lo que protege tus datos son las reglas del paso 2.

## 5. Configurar la app (en cada dispositivo)
1. Abre la app → **Ajustes → Sincronización entre dispositivos**.
2. Pega la **URL** y la **clave pública** y pulsa *Guardar configuración*. (Se guardan solo en ese dispositivo y no se pierden al actualizar la app.)
3. Escribe tu **correo y una contraseña** y pulsa **Crear cuenta** (solo la primera vez, en el primer dispositivo). En los demás, **Iniciar sesión** con los mismos datos.

## 6. Primera unión
- **En tu dispositivo principal** (el que tiene los datos buenos): pulsa **Subir mis datos**. Se descarga una copia de seguridad y se suben los datos a la nube.
- **En el otro dispositivo**: pulsa **Sustituir mis datos por los de la nube**. Se descarga primero una copia de lo que tuviera, y la app se recarga. Si te equivocas, puedes volver atrás con *Deshacer última importación*.

Los datos de los dos dispositivos **no se mezclan**: elige uno como principal.

## 7. Uso diario
- Se sincroniza sola al abrir la app, al volver a ella, tras cada cambio (unos segundos después) y cada 5 minutos. También puedes pulsar **Sincronizar ahora**.
- Sin conexión puedes seguir entrenando; los cambios se envían al recuperar la conexión.
- Si cambias lo mismo en los dos dispositivos, gana el cambio más reciente de cada dato. Mantén la hora de los dispositivos en automático.
- **El plan gratuito pausa el proyecto tras una semana sin actividad.** Si pasa, entra en su panel de Supabase y reactívalo. Tus datos siguen en tus dispositivos.
- El plan gratuito **no hace copias de seguridad automáticas**: sigue descargando copias desde Ajustes.

## Problemas frecuentes
| Mensaje | Qué hacer |
|---|---|
| «Falta la tabla o la función en Supabase» | Ejecuta `supabase/schema.sql` (paso 2). |
| «Correo o contraseña incorrectos» | Revisa los datos. La contraseña distingue mayúsculas. |
| «Confirma tu correo…» | Abre el enlace del correo, o desactiva «Confirm email» (paso 3). |
| «No hay conexión…» | Sin internet. Se reintentará solo. |
| «El servidor … no responde» | Puede ser que el proyecto esté pausado: reactívalo en el panel de Supabase. |
| «La nube ya contiene datos» | Esa cuenta ya tiene datos de otro dispositivo: usa *Sustituir mis datos por los de la nube*. |
| Cualquier otro | Pulsa **Diagnóstico** en Ajustes y mándame el resultado. |

## Privacidad
Tus datos de entrenamiento se guardan en los servidores de tu proyecto de Supabase, protegidos por tu cuenta y por reglas de acceso (cada cuenta solo ve lo suyo). Si quieres dejar de sincronizar, pulsa **Desvincular** en Ajustes: los datos de tus dispositivos no se borran.
