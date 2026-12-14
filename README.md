# Emplace

**Plataforma web de gestión para restaurantes con varias sucursales.** Reúne en un solo lugar lo que hoy suele estar repartido en planillas, cuadernos y sistemas sueltos: reservas, salón, pedidos con cola de cocina, stock descontado por receta, pagos, fidelización y un asistente que prepara cada servicio antes de abrir.

Cada rol trabaja en la superficie pensada para su dispositivo: el gerente en el escritorio, la cocina y el salón en una tablet durante el servicio, y el comensal en su celular, sin instalar nada.

> Trabajo final de Ingeniería Informática (UCEMA). Todos los restaurantes, personas y datos de la demo son ficticios.

## Qué la distingue

- **Simulador de apertura.** Convierte el historial de ventas y las reservas tomadas en decisiones previas al servicio: pronóstico de cubiertos e ingresos por franja, verificación de stock y de mesas para la demanda de la semana, planificación automática de turnos y alertas de lo que falta (insumos, personal, inasistencias), con la opción de asignar turnos para cubrir los faltantes.
- **Ver en mi mesa.** El comensal ve el plato a tamaño real sobre su mesa, con realidad aumentada en el navegador, antes de pedirlo. El restaurante genera el modelo 3D desde el panel: saca 4 fotos del plato, recibe un informe de calidad de cada una y revisa el borrador sobre la mesa antes de publicarlo.

## Qué hace cada rol

### Comensal (celular)

- Encuentra el restaurante desde la portada, filtrando por barrio, o entra directo por el QR de la sucursal.
- Recorre la carta por categorías; cada plato muestra foto, precio, descripción, la espera promedio (cuando hay datos suficientes) y "Ver en mi mesa" si tiene modelo 3D.
- Reserva mesa por franja de servicio y sigue sus reservas.
- Al llegar, el salón activa su mesa: el titular pide desde el celular, ve el estado de cada pedido en tiempo real y paga la cuenta con Mercado Pago.
- Suma puntos y canjea beneficios del programa de fidelización.
- Se registra con email o con su cuenta de Google.

### Salón y cocina (tablet)

- **Salón en vivo:** el plano de la sucursal con el estado de cada mesa en tiempo real.
- **Reservas del día:** llegadas, activación de mesas (también antes de hora, con confirmación), inasistencias y reubicaciones.
- **Cola de cocina:** pedidos por columna (Confirmado → En preparación → Listo → Entregado), con reloj de espera y avisos en tiempo real.
- **Pagos del día** y **Mis turnos** para cada empleado.

### Gerente o dueño (escritorio)

- **Organización:** sucursales con su plano de salón y sus franjas de servicio, días de cierre, personal, y roles con permisos a medida.
- **Carta:** menús, categorías y platos (con foto, diámetro y modelo 3D); cada sucursal elige su menú activo y tiene su QR.
- **Recetas y stock:** recetas con insumos e intermedios, mermas y unidades; el stock se descuenta solo con cada pedido. Ingresos, ajustes, mermas con motivo y producción de intermedios por tandas con su desvío de rendimiento.
- **Fidelización:** programa de puntos, promociones y recompensas con vigencia y stock.
- **Apertura, alertas y métricas:** el asistente de apertura, el centro de alertas y las métricas de ventas por sucursal: evolución del período, cuándo se vende, rendimiento de cada plato y la semana que viene.

Los restaurantes nuevos se dan de alta solos desde `/registrar-restaurante`.

## Cómo está construida

| Capa | Tecnología |
|---|---|
| Frontend | React, Vite y Tailwind CSS; web responsive, sin apps nativas |
| Backend | Node.js y Express, API REST |
| Datos | PostgreSQL con Prisma |
| Tiempo real | Socket.IO, con canales por sucursal y por comensal |
| Pagos | Mercado Pago (Checkout Pro, credenciales de prueba) con webhook firmado |
| Realidad aumentada | `<model-viewer>` en el navegador, modelos `.glb`; generación 3D con Tripo o un proveedor simulado |
| Tests | Jest y Supertest; prueba integral con Playwright |

Todo el código es TypeScript, organizado como monorepo con npm workspaces:

```
apps/web/         React + Vite + Tailwind (@pgim/web)
apps/api/         Express + Prisma + Socket.IO (@pgim/api)
apps/e2e/         prueba integral con Playwright (@pgim/e2e)
packages/shared/  tipos, esquemas zod y constantes que comparten web y api (@pgim/shared)
docs/modelos/     diagramas UML y DER versionados
```

### Decisiones de arquitectura

- **Multi-tenant con esquema compartido:** cada restaurante ve solo sus datos. El aislamiento se resuelve en la capa de datos, con repositorios que filtran siempre por restaurante (y por sucursal en las tablas operativas).
- **Capas:** rutas → servicios → repositorios, con una cadena de middleware de autenticación → tenant → permiso → validación.
- **Operaciones críticas en una sola transacción:** stock, puntos y pagos se resuelven juntos (Unit of Work).
- **Eventos de dominio** (Observer) solo para efectos secundarios, publicados después del commit: notificaciones en tiempo real, alertas y registro de visitas.
- **Patrón State** en reservas, pedidos, pagos y escaneos; **Strategy** en el pronóstico, la asignación de turnos y los criterios de calidad de las fotos; **Adapter** para los proveedores de pago y de generación 3D.
- **Baja lógica** en las entidades que referencia el historial.

### Modelos

`docs/modelos/` es la fuente de verdad del diseño: casos de uso, diagramas de clases, de secuencia, de actividad y de estado, y los tres DER (organización, salón y consumo; menú, recetas e inventario; fidelización, simulador y alertas). Las versiones vigentes y su historial están en [`docs/modelos/HISTORIAL.md`](docs/modelos/HISTORIAL.md). El `schema.prisma` deriva del DER vigente.

`PRODUCT.md` describe el producto y sus usuarios, y `DESIGN.md` el sistema visual.

## Requisitos

- Node.js 22 (ver `.nvmrc`).
- Docker, para la base de datos de desarrollo.
- [`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/), solo para abrir la app por HTTPS (ver más abajo).

## Puesta en marcha

Después de copiar el `.env`, reemplazar `JWT_SECRET` por una clave propia: el valor de ejemplo pasa la validación, así que la API arranca sin avisar.

```bash
cp apps/api/.env.example apps/api/.env
npm install
npm run db:up
(cd apps/api && npx prisma migrate deploy)
npm run db:seed -w @pgim/api
npm run dev
```

La web queda en http://localhost:5173 y la API en http://localhost:3000. El seed carga datos ficticios: se puede ingresar al panel con `admin@demo.pgim.test` y como comensal con `comensal@demo.pgim.test`, ambos con la contraseña `demo1234`.

Sin credenciales de Mercado Pago, los pagos se aprueban al instante con un pago de prueba; sin clave de Tripo, el escaneo de platos usa un proveedor simulado que devuelve un modelo de demostración. Las variables opcionales están explicadas en `apps/api/.env.example` y `apps/web/.env.example`.

### Ingreso con Google (opcional)

Para activar "Continuar con Google" en el login y el registro del comensal, creá un client ID de OAuth (aplicación web) en Google Cloud y cargá el mismo valor en `GOOGLE_CLIENT_ID` de `apps/api/.env` y en `VITE_GOOGLE_CLIENT_ID` de `apps/web/.env` (ver `apps/web/.env.example`). En los orígenes autorizados van `http://localhost` y `http://localhost:5173`. El túnel rápido (`npm run tunnel`) cambia de URL en cada arranque, así que no sirve para Google: para entrar desde otro dispositivo hace falta una URL fija (por ejemplo, un dominio fijo de ngrok) registrada también como origen. Sin client ID, el botón no aparece y el ingreso por email sigue igual.

### HTTPS con un túnel

La cámara ("Ver en mi mesa" y el escaneo de platos) solo funciona con HTTPS. Con `npm run dev` corriendo, `npm run tunnel` abre un quick tunnel de Cloudflare hacia la web y muestra una URL `https://*.trycloudflare.com`, distinta en cada arranque. Mientras está abierto, cualquiera con esa URL entra al entorno de desarrollo: levantarlo solo cuando se usa.

## Ramas y entornos

`staging` integra el desarrollo y se despliega en el entorno de staging de Railway; `main` es producción. Las ramas nuevas salen de `staging` y sus PRs van contra `staging`; a `main` solo llega `staging` por PR, y cada merge publica en producción.

## Despliegue en Railway

La app corre como un solo servicio: la API sirve también la web compilada, así que front, API y Socket.IO comparten origen (la cookie de sesión y el tiempo real funcionan igual que en desarrollo). La configuración del deploy vive en el panel de Railway, no en el repo. Railpack deduce el build (`npm run build`) y el arranque (`npm start`) de `package.json`; el pre-deploy y el health check se cargan a mano en cada entorno (paso 2).

1. Crear un proyecto desde el repo de GitHub, agregar un servicio de **PostgreSQL** y, en el servicio de la app, un **volumen** montado en `/data`. Generar el dominio en *Settings → Networking*.
2. En el servicio, *Settings → Deploy*: cargar el **Pre-deploy Command** `npm run db:deploy -w @pgim/api` (corre `prisma migrate deploy` antes de cada deploy) y el **Healthcheck Path** `/api/health`. Con el health check, Railway espera a que la ruta responda 200 antes de pasarle el tráfico al deploy nuevo; si no responde, el deploy falla y sigue el anterior. Hacerlo en cada entorno (staging y producción).
3. Cargar las variables del servicio **antes del primer build** (el build corre `prisma generate` y compila la web con `VITE_GOOGLE_CLIENT_ID`):

   | Variable | Valor |
   |---|---|
   | `NODE_ENV` | `production` |
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
   | `JWT_SECRET` | una clave nueva (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) |
   | `TRUST_PROXY` | `1` |
   | `WEB_DIST` | `../web/dist` |
   | `UPLOADS_DIR` | `/data/uploads` |
   | `PUBLIC_URL` | la URL pública, por ejemplo `https://<servicio>.up.railway.app` (de ahí sale la URL del webhook de Mercado Pago) |
   | `GOOGLE_CLIENT_ID` y `VITE_GOOGLE_CLIENT_ID` | el mismo client ID de OAuth |
   | `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` | credenciales de prueba de Mercado Pago |

   **Pagos:** con `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` y `PUBLIC_URL` cargadas, los pagos van por el checkout de prueba de Mercado Pago (se paga con una cuenta de comprador de prueba) y `PAGO_SIMULADO` se ignora. Para que los pagos se aprueben al instante sin Mercado Pago, no cargar las `MP_*` y poner `PAGO_SIMULADO=true`.

   Si el build no toma Node 22, agregar `RAILPACK_NODE_VERSION=22`. Las migraciones y el seed usan dependencias de desarrollo (`prisma`, `tsx`): si el pre-deploy no encuentra `prisma`, agregar `RAILPACK_PRUNE_DEPS=false`. La instalación (`npm ci`) ya compila `@pgim/shared` y corre `prisma generate`: si falla ahí por `DATABASE_URL`, revisar que la variable esté cargada en el servicio antes del build.
4. Cargar los datos ficticios **dentro del contenedor**, para que los modelos 3D queden en el volumen: `railway ssh` y después `npm run db:seed:produccion -w @pgim/api`. Carga seis restaurantes ficticios de dos sucursales cada uno, con carta, fotos, personal, 1.000 comensales y seis meses de historial (reservas, pedidos, pagos, stock, fidelización, turnos y alertas) que termina el día anterior a la corrida. Sobre una base con datos aborta sin escribir; con `--vaciar --confirmar` la vacía antes (conviene un `pg_dump` primero). Cada recarga con `--vaciar` deja en el volumen copias huérfanas de los `.glb` de los modelos RA, que hay que borrar a mano si importa el espacio. Todas las cuentas usan la contraseña `demo1234`; los administradores son `luciavega@nonnaermelinda.com.ar` (Nonna Ermelinda), `felipetroncoso@fuegoquebracho.com.ar` (Fuego de Quebracho), `joaquinjuarez@hoshi.com.ar` (Hoshi Sushi Bar), `catalinaandrade@doblemedallon.com.ar` (Doble Medallón), `jeremiascalvo@hornobarrio.com.ar` (Horno de Barrio) y `benjaminzapata@donanselmo.com.ar` (El Bodegón de Don Anselmo).
5. Agregar la URL pública a los orígenes autorizados del client ID de Google y, si el webhook está configurado en el panel de Mercado Pago, actualizarlo.

### Pasar a un dominio propio

1. En el servicio, *Settings → Networking → Custom Domain*: cargar el dominio y crear en el DNS el registro CNAME que indica Railway (el certificado se emite solo). Con Cloudflare como DNS, dejar el registro **sin proxy** (nube gris): con el proxy hay un salto más y `TRUST_PROXY` pasaría a `2`.
2. Cambiar `PUBLIC_URL` al dominio nuevo.
3. Agregar el dominio a los orígenes autorizados de Google.
4. Actualizar el webhook de Mercado Pago si está cargado en su panel.

El QR de cada sucursal se arma con la URL desde la que se abre el panel, así que se actualiza solo. Las sesiones abiertas en la URL anterior piden volver a ingresar.

## Scripts

| Script | Qué hace |
|---|---|
| `npm run dev` | Levanta shared (watch), API y web |
| `npm run tunnel` | Publica la web por HTTPS con un quick tunnel de Cloudflare |
| `npm run build` | Compila los tres paquetes |
| `npm start` | Arranca la API compilada (en producción, con `WEB_DIST`, sirve también la web) |
| `npm test` | Corre los tests (Jest y Supertest) |
| `npm run test:e2e` | Prueba integral con Playwright: prepara la base `pgim_e2e` (migraciones y seed, sin borrar datos), levanta la API y la web, y recorre el camino principal (no entra en `npm test`) |
| `npm run typecheck` | Verifica tipos en todo el monorepo |
| `npm run format` | Formatea con Prettier |
| `npm run db:up` / `db:down` | Levanta o baja PostgreSQL en Docker |
| `npm run db:migrate -w @pgim/api` | Crea y aplica migraciones de Prisma en desarrollo |
| `npm run db:seed -w @pgim/api` | Carga los datos ficticios; se puede repetir sin duplicar filas |
| `npm run db:seed:produccion -w @pgim/api` | Carga los seis restaurantes del despliegue con seis meses de historial. Aborta si la base tiene datos, salvo con `--vaciar --confirmar`; `--hoy=AAAA-MM-DD` fija el día de la corrida |
