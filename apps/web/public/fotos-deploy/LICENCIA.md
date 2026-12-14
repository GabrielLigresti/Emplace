# Fotos de los restaurantes de la demo

Las usa la seed de producción (`apps/api/prisma/datos/restaurantes.ts`) como `fotoUrl` de los platos y las sucursales de los seis restaurantes (Vite las sirve en `/fotos-deploy/<carpeta>/<archivo>`). Todas se generaron con IA; los restaurantes y sus locales son ficticios.

## Fotos generadas con IA

### Doble Medallón

Las doce fotos de la carta de Doble Medallón se generaron el 13/12/2026 con Gemini (Nano Banana), con estilo de foto de producto realista sobre fondo blanco. Los PNG originales, de 2048 × 2048, están en `fotos-gemini/doble-medallon/`, en la raíz del repo. Se reescalaron a 1000 × 1000 y se convirtieron a WebP sobre fondo blanco. `bebidas/gaseosa-cola-vaso.webp` y `hamburgueseria/cerveza.webp` también las usan otros restaurantes.

`hamburgueseria/`: `hamburguesa-clasica-con-queso.webp`, `hamburguesa-doble-cheddar.webp`, `hamburguesa-con-bacon.webp`, `hamburguesa-pan-negro.webp`, `hamburguesa-pollo-crispy.webp`, `hamburguesa-vegetariana.webp`, `papas-fritas.webp`, `aros-de-cebolla.webp`, `cookie.webp`, `sundae.webp` y `cerveza.webp`. `bebidas/`: `gaseosa-cola-vaso.webp`.

### Nonna Ermelinda, Fuego de Quebracho, Hoshi Sushi Bar, Horno de Barrio y El Bodegón de Don Anselmo

Las fotos de las cartas de estos cinco restaurantes y la del agua mineral se generaron el 13/12/2026 con Gemini (Nano Banana), con el mismo estilo: foto de producto realista, plato centrado sobre fondo blanco liso. Los PNG originales, de 2048 × 2048, están en `fotos-gemini/<restaurante>/` (el agua, en `fotos-gemini/bebidas/`), en la raíz del repo. Se reescalaron a 1000 × 1000 y se convirtieron a WebP sobre fondo blanco. `parrilla/copa-de-vino-tinto.webp` y `bebidas/agua-mineral.webp` también las usan otros restaurantes.

`pastas/`: `caprese.webp`, `spaghetti-bolognesa.webp`, `ravioles-salvia.webp`, `noquis-mozzarella.webp`, `penne-salsa-rosa.webp`, `pasta-limon-pimienta.webp`, `pasta-vegetales-albahaca.webp`, `pasta-camarones.webp`, `cannoli.webp` y `semifreddo-cannoli.webp`.

`parrilla/`: `chorizo-grillado.webp`, `ensalada-fresca.webp`, `bife-con-papas.webp`, `bife-feteado.webp`, `bife-con-verduras.webp`, `pollo-a-la-parrilla.webp`, `ensalada-con-pollo.webp`, `papas-fritas.webp`, `flan.webp` y `copa-de-vino-tinto.webp`.

`sushi/`: `gyozas.webp`, `sopa-miso.webp`, `combinado-de-sushi.webp`, `nigiris-y-rolls-en-pizarra.webp`, `maki-rolls.webp`, `roll-california.webp`, `nigiris-y-makis-surtidos.webp` y `poke-de-salmon.webp`.

`pizzeria/`: `pizza-muzzarella.webp`, `pizza-napolitana.webp`, `pizza-pepperoni.webp`, `pizza-jamon-rucula.webp`, `pizza-rucula-balsamico.webp`, `pizza-verdeo-aceitunas.webp`, `pizza-jamon-champinones.webp`, `pizza-jamon-cebolla.webp`, `helado-chocolate.webp` y `flan-caramelo.webp`.

`bodegon/`: `empanadas-de-carne.webp`, `omelette-de-queso.webp`, `tortilla-de-papas.webp`, `milanesa-con-papas-fritas.webp`, `pollo-a-la-crema-con-pure.webp`, `ravioles-con-estofado.webp`, `guiso-de-porotos.webp`, `flan-casero.webp`, `panqueques-con-dulce-de-leche.webp` y `queso-y-dulce.webp`.

`bebidas/`: `agua-mineral.webp`.

### Fachadas de las sucursales

Las doce fachadas de `sucursales/` se generaron el 13/12/2026 con Gemini (Nano Banana): fotos realistas de cada local con la temática de su restaurante, ambientadas en su barrio de Buenos Aires. Los PNG originales, de 2720 × 1530, están en `fotos-gemini/sucursales/`, en la raíz del repo. Se recortaron a 16:9 y se redujeron a 1200 × 675 en WebP.
