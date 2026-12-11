# CLAUDE.md — Emplace

Plataforma de gestión de restaurantes multi-sucursal (TFG de Ingeniería Informática, UCEMA). El producto se llama **Emplace**. "PGIM", el nombre provisorio, sobrevive solo en identificadores técnicos (paquetes `@pgim/*`, bases de datos, emails de la demo, nombre del repo y ruta de la wiki).

**Fecha límite:** app 100% funcional el 24/11/2026. Solo lo estético puede quedar pendiente.

---

## 1. Stack

- **Lenguaje:** TypeScript en front y back.
- **Frontend:** React + Vite + Tailwind. Web responsive, sin apps nativas.
- **Backend:** Node.js + Express, API REST.
- **Datos:** PostgreSQL + Prisma.
- **Tiempo real:** Socket.IO, con canales por sucursal y por comensal.
- **Pagos:** Mercado Pago con credenciales de prueba; webhook expuesto mediante un túnel en desarrollo.
- **Realidad aumentada:** en el navegador, sin instalación; modelos `.glb` gratuitos para la demo.
- **Tests:** Jest para servicios y Supertest para rutas.

## 2. Estructura del monorepo

```
apps/web/         ← frontend (@pgim/web): React + Vite + Tailwind, ESM
apps/api/         ← backend (@pgim/api): Express + Prisma + Socket.IO, CommonJS
packages/shared/  ← @pgim/shared: tipos, esquemas zod y constantes que usan web y api
docs/modelos/     ← modelos UML y DER versionados (fuente de verdad del diseño)
```

- npm workspaces, Node 22 (`.nvmrc`). TypeScript 6.0: ts-jest todavía no soporta la 7.
- `packages/shared` se compila con tsup a ESM (web) y CommonJS (api y Jest). Solo lleva tipos, zod y constantes; nunca Prisma, Express ni React. Los tipos que genera Prisma no van ahí.
- Prisma 7 con `@prisma/adapter-pg`; el cliente se genera en `apps/api/src/generated/` (ignorado por git). La URL de la base está en `apps/api/prisma.config.ts`.
- En desarrollo, Vite redirige `/api` y `/socket.io` a la API (puerto 3000).

## 3. Modelo de datos: fuente de verdad

`docs/modelos/` manda sobre el código. Las versiones vigentes figuran en `docs/modelos/HISTORIAL.md`; hoy son:

| Modelo | Versión vigente |
|---|---|
| Clases unificado | `clases/0-unificado/v7` |
| DER 1 — Organización, salón y consumo | `der/1-organizacion-salon-consumo/v4` |
| DER 2 — Menú, recetas e inventario | `der/2-menu-recetas-inventario/v3` |
| DER 3 — Fidelización, simulador y alertas | `der/3-fidelizacion-simulador-alertas/v3` |
| Estados (reserva, pedido, pago, planificación, escaneo) | `estado/*/v1` |

- **`schema.prisma` deriva del DER vigente.** Tablas en snake_case con `@@map`; modelos y campos en camelCase, con `@map`.
- **Si al implementar hace falta cambiar el modelo:** no tocar el schema primero. Proponer el cambio a Gabriel y, con su aprobación, actualizar el DER y/o las clases, después `HISTORIAL.md` y recién al final el schema.
- **Versionado de diagramas:**
  - **Cambio mayor** (clase o tabla nueva): carpeta nueva `vN+1`.
  - **Cambio menor** (atributos, tipos, formato): se reemplaza el archivo de la versión vigente.
  - En ambos casos se registra en `HISTORIAL.md` y se regenera la imagen (`.png`; para el diagrama de clases, también `.svg` y `.pdf`).

## 4. Decisiones de diseño que el código respeta

- **Multi-tenant con esquema compartido:** el aislamiento se resuelve en la capa de datos, con un repositorio por tenant que filtra por `restaurante_id` (y por `sucursal_id` en las tablas operativas). Nunca hay una consulta sin ese filtro.
- **Capas:** rutas/controladores → servicios → repositorios. Cadena de middleware: autenticación → tenant → permiso → validación.
- **Operaciones críticas en una sola transacción:** stock, puntos y pagos se resuelven con llamadas directas dentro de la transacción (Unit of Work), no con eventos.
- **Eventos de dominio** (Observer) solo para efectos secundarios, publicados después del commit.
- **Patrón State** en `Reserva`, `Pedido` y `Pago`, según los diagramas de estado.
- **Baja lógica** (`activo`) en entidades referenciadas por el historial.

El porqué de cada decisión está en la wiki (sección 6).

## 5. Repositorio público

- Nunca commitear credenciales: `.env` va en `.gitignore`, y en el repo solo se sube `.env.example`.
- Nunca subir contenido de la wiki ni material privado del TFG: minutas, comentarios del director, registro de horas, trabajos de otros alumnos. Esto incluye comentarios de código, mensajes de commit y documentación.
- Sin datos reales de restaurantes ni de personas. Los seeds usan datos ficticios.

## 6. Contexto: wiki del proyecto (vault privado)

El porqué de las decisiones vive en una wiki privada, fuera de este repo, en `dominios/pgim/` del vault.

- **Ubicación:** el vault se clona al lado de este repo, así que la wiki está en `../personal-vault/dominios/pgim/`. Si no está ahí, la sesión no tiene acceso al vault.
- Las reglas de la wiki están en el `CLAUDE.md` raíz del vault y en el de `dominios/pgim/`.

Si la sesión tiene acceso al vault:

- **Antes de implementar un módulo o tomar una decisión de diseño,** leer `dominios/pgim/index.md` y las páginas del módulo. No cargar la wiki entera.
- **Si la wiki y `docs/modelos/` se contradicen,** prevalece el modelo: avisar a Gabriel.
- **Al cerrar una sesión con decisiones nuevas,** ofrecer registrarlas en la wiki, siguiendo el `CLAUDE.md` del vault.

Si la sesión no tiene acceso al vault, trabajar con `docs/modelos/` y preguntar ante cualquier hueco de contexto.

## 7. Forma de trabajo

- Ante un hueco de contexto o una ambigüedad, preguntar antes de asumir.
- **Idioma del código:** términos del dominio en español, como en los diagramas (`Reserva`, `Pedido`, `CuentaMesa`); términos técnicos en inglés (`ReservaService`, `findById`, `controller`).
- **Commits:** pequeños y descriptivos, con el mensaje en español.
- **Ramas y entornos:** cada rama lleva el nombre de su entorno: `staging` integra el desarrollo y se despliega en el entorno de staging de Railway; `main` es producción. Las ramas nuevas se cortan desde `origin/staging` y sus PRs van contra `staging`. A `main` solo llega `staging` por PR (o un hotfix, que después se trae a `staging`), y cada merge a `main` publica en producción. Las migraciones se prueban primero en staging.
- **Diseño de interfaz:** el trabajo visual pasa por `/impeccable`. `PRODUCT.md` describe el producto y `DESIGN.md` el sistema visual. `DESIGN.md` manda en lo visual como `docs/modelos/` en los datos, y se mantiene sincronizado con `apps/web/src/index.css`: un cambio de tokens actualiza los dos en el mismo PR. Antes de tocar una pantalla, correr `impeccable context --target <archivo>`.
  - **Rediseño de una pantalla existente:** se sigue este orden, sin saltear pasos.
    1. **Rama propia** desde `origin/staging`, en un worktree, con la app local y la seed para ver datos reales.
    2. **`/impeccable critique` de la pantalla actual**, con sus dos evaluaciones (diseño con capturas, y detector con overlay en el navegador) en sub-agentes aislados. Una crítica en un solo contexto no sirve como medición. El puntaje de base y los problemas prioritarios abren las preguntas a Gabriel sobre prioridad, alcance y decisiones de producto.
    3. **Mockup HTML antes del código:** aplica en orden los comandos que recomienda la crítica (por ejemplo layout → clarify → harden → distill → adapt → polish), después de leer `craft-floor.md`, y usa cifras de la seed. Lo revisa `revisor-visual` a 390 y 1440 px; Opus corrige y pide una segunda mirada. Se publica como página privada y Gabriel lo aprueba antes de tocar código.
    4. **Impacto en la API y el modelo:** qué cambia del contrato y si toca `docs/modelos/` (sección 3). Lo que queda afuera se registra como expansión futura en `PRODUCT.md`.
    5. **Plan por tandas** en `docs/superpowers/plans/`, con las decisiones, el contrato y el mockup copiado al lado. El mockup es referencia de estructura y textos, no de CSS: el código usa tokens semánticos y las primitivas de `components/ui.tsx`.
    6. **Cierre de cada tanda**, con tres revisiones en paralelo: `revisor-pr`, `ux-heuristics` con `revisor-visual` y una nueva `/impeccable critique` con sus dos sub-agentes. Se informa la tendencia del puntaje, y los hallazgos van a Gabriel antes de arreglarlos; los arreglos forman la tanda siguiente.
    7. **Push de la rama al cerrar cada tanda**, con el OK de Gabriel. El PR contra `staging` se abre al cerrar el rediseño.
  - **Cierre de cada PR estético:** una evaluación con la skill `ux-heuristics` sobre las pantallas que tocó el PR, con capturas a 390 y 1440 px. Sus hallazgos llevan severidad y se le presentan a Gabriel junto con los de la revisión independiente, antes de arreglarlos.
- **Delegación por modelo:** la sesión principal (Opus) coordina con un contexto chico, y los agentes de `.claude/agents/` hacen el trabajo voluminoso. Se delega cuando el trabajo o su salida es grande frente al brief; un arreglo de pocas líneas se hace en la sesión principal.
  - **Queda en Opus:** spec y plan de todos los módulos (con el brainstorming con Gabriel), cambios de modelo y de schema, control del diff de cada tarea, integración, dirección visual con `/impeccable`, interpretación de `ux-heuristics` y decisión sobre los hallazgos.
  - **Ciclo por tarea:** `implementador` (Sonnet) implementa y commitea la tarea → `verificador` (Haiku) corre typecheck y tests y resume las fallas → Opus controla el diff → si hay correcciones, se le mandan al mismo implementador con `SendMessage` y se vuelve a verificar.
  - **Control del diff:** en las tareas críticas (transacciones, State, repositorios), Opus lee el diff completo con `git show`. En las demás, lee el informe del implementador y `git show --stat`, y abre solo los archivos que el informe o el `--stat` dejen en duda.
  - **Tandas de ~4 tareas:** cada sesión de Opus ejecuta una tanda de unas 4 tareas y termina. Antes de cerrar, deja en el plan qué tareas quedaron hechas y las decisiones nuevas; la sesión siguiente arranca de cero con el plan y `git log`. El plan marca las tandas con `**Tanda:**`.
  - **Plan:** cada tarea lleva `**Agente:**` (implementador u Opus en línea), `**Crítica:**` (sí o no) y `**Tanda:**`. Las búsquedas amplias van con `Explore` y el modelo Haiku.
  - **Trabajo visual:** Opus define la dirección y `implementador` la aplica. Se reevalúa después de la primera pantalla.
  - **Capturas fuera del contexto de Opus:** las capturas de pantalla (revisión visual y `ux-heuristics` a 390 y 1440 px) las toma y las mira el agente `revisor-visual` (Sonnet), que devuelve los hallazgos en texto, con severidad, pantalla y ancho. Opus los interpreta y decide, y abre una captura puntual solo si un hallazgo no se entiende sin verla.
  - **Pruebas manuales de la planilla:** los casos los ejecuta el agente `ejecutor-pruebas` (Sonnet) contra staging, con Playwright o con la API. Devuelve los pasos en texto y la evidencia queda fuera del repo. Opus decide el veredicto y los defectos. Los casos que necesitan un dispositivo real, Mercado Pago o una cuenta de Google los ejecuta Gabriel.
- **Revisión independiente, una por hito o PR:** al terminar, el agente `revisor-pr` (Opus) revisa antes del push. Arranca con contexto limpio, trabaja en solo lectura y recibe un brief corto: rango de commits, plan, foco de revisión y decisiones que tomó el implementador. Compara contra el plan y `docs/modelos/`.
  - **Informe:** solo hallazgos, cada uno con severidad (crítico, importante o menor), archivo y línea; sin listar fortalezas. El revisor no sube la severidad porque el plan no diga nada; el implementador la recalifica antes de decidir.
  - **Re-revisión:** solo si hubo críticos o importantes, acotada al diff de esos arreglos y con un modelo más chico (Sonnet) o `/code-review` a esfuerzo bajo. Los menores no disparan otra ronda.
  - **Exentos:** cambios de texto, de configuración y los que solo agregan tests.
  - Los hallazgos se le presentan a Gabriel antes de arreglarlos.
- **Comandos de desarrollo** (desde la raíz):
  - `npm run db:up` / `npm run db:down`: PostgreSQL en Docker.
  - `npm run dev`: shared en watch, API (3000) y web (5173).
  - `npm run typecheck`, `npm test`, `npm run build`, `npm run format`.
  - `npm run db:migrate -w @pgim/api`: migración de Prisma en desarrollo; `db:generate` y `db:studio` también.
