# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Gerente o dueño del restaurante**, en escritorio: administra sucursales, personal, roles, menús, platos, recetas e insumos, sigue las reservas del día y usa el simulador de apertura antes de cada servicio.
- **Cocina y salón (cocineros y mozos)**, en tablet táctil durante el servicio: la cola de pedidos de la cocina y el mapa del salón con las mesas en tiempo real.
- **Comensal**, en su celular: llega por el QR de la mesa o eligiendo la sucursal de una lista; reserva mesa, recorre la carta, ve los platos y pide desde su mesa.

## Product Purpose

**Emplace** es una plataforma web de gestión para restaurantes con varias sucursales. Reúne en un solo lugar reservas por franja, salón, pedidos con cola de cocina, stock descontado por receta, pagos, fidelización y un simulador de apertura. Éxito: que cada rol complete su tarea en la superficie pensada para su dispositivo, y que el comensal decida y pida sin ayuda del mozo.

## Positioning

Dos diferenciales:

1. **Simulador de apertura (principal):** convierte el historial de ventas en decisiones previas al servicio (pronóstico por franja, verificación de stock y mesas, planificación de turnos).
2. **Ver en mi mesa:** el comensal ve el plato a tamaño real sobre su mesa, con realidad aumentada en el navegador y sin instalar nada, antes de pedirlo. Evidencia pública: en un experimento de campo, el 41,2 % de los comensales pidió postre al verlo en realidad aumentada, contra el 18 % con un menú de control (Fritz, Hadi y Stephen, 2023).

## Operating Context

- Multi-tenant: cada restaurante ve solo sus datos; el catálogo (menús, platos, categorías, insumos) es del restaurante y lo comparten sus sucursales; cada sucursal elige su menú activo.
- Las categorías del menú las define cada restaurante; el orden de la carta sale de ellas.
- Reservas por franja de servicio de una hora; la mesa se activa cuando llega el titular.
- Solo el titular de la reserva pide y paga desde la app; el pedido queda asociado a su mesa.
- Pedidos: Confirmado → En preparación → Listo → Entregado (o Cancelado).
- Durante el servicio la cocina y el salón trabajan de pie, con la tablet a distancia y con apuro.

## Capabilities and Constraints

- Cada plato tiene nombre, descripción opcional, precio, categoría, foto opcional, diámetro y modelo 3D opcional con la porción en gramos. Un plato sin foto o sin descripción tiene que verse completo.
- "Ver en mi mesa" solo aparece si el plato tiene modelo 3D. La cámara exige HTTPS.
- El restaurante genera el modelo 3D desde el panel: escanea el plato con 4 fotos y ve el borrador sobre la mesa, como lo vería el comensal, antes de publicarlo.
- La carta y la ficha del plato muestran la espera promedio solo cuando el plato tiene pedidos suficientes; sin datos, no se muestra nada.
- En Reservas, el salón puede activar una mesa antes de la hora de la reserva, con confirmación.
- Web responsive, sin apps nativas. Tres densidades: compacta en escritorio, táctil (48 px) en cocina y salón, comensal (44 px) en el celular.
- Textos de interfaz en español rioplatense, en el lenguaje del restaurante y sin jerga de desarrollo: "Ver en mi mesa", "Marcar inasistencia"; nunca "RA", "no-show" ni nombres de estados del modelo.
- Tema claro único; el modo oscuro queda como mejora futura.

## Brand Commitments

- El producto se llama **Emplace**; "PGIM" fue el nombre provisorio: queda solo en identificadores técnicos y no aparece en la interfaz.
- La marca Emplace (logo en `apps/web/public/marca/`) va donde el usuario todavía no está dentro de un restaurante: la landing pública (`/`, el buscador entre restaurantes), el login, el encabezado del comensal sin sesión, la pestaña del navegador y la vista previa de los links. La landing tiene su propia dirección visual, clásica y editorial: papel, una serif para los títulos y dorado (registro Clásico de `DESIGN.md`).
- Desde que el comensal entra a una sucursal (carta, plato, reserva, mesa), manda la marca del restaurante: su nombre y la sucursal.
- El panel no lleva marca: ni Emplace ni la del restaurante.
- Voz: clara, directa y amable, como un buen mozo; sin tecnicismos. En la landing, la promesa es "Una mesa te espera": encontrar el restaurante, ver los platos y reservar en un minuto.
- La landing muestra, en este orden: héroe con foto de una mesa puesta, "Ver en mi mesa" con modelos 3D de muestra y el buscador de restaurantes. No lleva testimonios ni números inventados.

## Evidence on Hand

- Restaurantes ficticios de demostración: "La Parrilla Demo" en la seed de desarrollo; en la de deploy, además, "El Bodegón de Don Anselmo" y una hamburguesería, con fotos de platos y de sucursal (`apps/web/public/fotos-demo/` y `apps/web/public/fotos-deploy/`, con su fuente y licencia registradas).
- Las fotos de la landing son de stock en dominio público (portada en `apps/web/public/fotos-portada/`, con su `LICENCIA.md`). Los modelos 3D de muestra de la landing (hamburguesa, pizza y cheesecake) son CC BY 4.0, con créditos en `apps/web/public/modelos/CREDITOS.md` y en el pie de la landing.
- No hay testimonios, clientes, calificaciones de platos ni favoritos: no se inventan ni se muestran. Los datos que se muestran salen del uso real (como la espera promedio) y solo aparecen cuando hay suficientes.

## Product Principles

1. Cada rol en su dispositivo: la superficie se diseña para el lugar y el apuro de quien la usa.
2. La carta es del restaurante, no de la plataforma.
3. El plato real es la mejor prueba: foto y "Ver en mi mesa" antes que adjetivos.
4. El estado nunca se comunica solo con color.

## Accessibility & Inclusion

- Contraste mínimo AA (4,5:1 en texto, 3:1 en texto grande).
- Objetivos táctiles de 44 px en el comensal y 48 px en cocina y salón.
- Estado siempre con ícono y texto, además del color.
- Foco visible en todos los controles.

## Future Expansions

Fuera del alcance actual; quedan registradas para una versión posterior.

- **Marca propia del restaurante:** que cada restaurante cargue su logo y su color. El logo aparecería en la barra lateral del panel y en las pantallas del comensal dentro de la sucursal; el color reemplazaría al Dorado Hondo como acento en esas mismas superficies. Requiere sumar los campos al modelo de `Restaurante`.
- **Días de cierre por sucursal:** que cada sucursal indique qué días no abre (por día de la semana o por fecha, como feriados). Métricas distinguiría un día cerrado de un día abierto sin ventas, y el promedio por día de la semana dejaría afuera los cierres. Hoy `HorarioServicio` no tiene día de la semana: cada sucursal abre todos los días y un día sin pagos se muestra como "sin ventas registradas". Requiere cambiar el DER 1 y `HorarioServicio`.
- **Francos del personal:** que cada empleado pida un día libre y el gerente lo apruebe, para que el asistente de apertura no le asigne turnos ese día.
- **Cambios en turnos publicados:** quitar o cambiar un turno de una semana ya confirmada, con aviso al empleado. Hoy solo se pueden sumar turnos.
