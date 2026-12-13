# Fotos de los restaurantes de la demo

Las usa la seed de producción (`apps/api/prisma/datos/restaurantes.ts`) como `fotoUrl` de los platos y las sucursales de los seis restaurantes (Vite las sirve en `/fotos-deploy/<carpeta>/<archivo>`). Las fotos de las cartas se generaron con IA (ver la última sección). Las fachadas vienen de Unsplash, bajo la [licencia de Unsplash](https://unsplash.com/license): uso libre, incluso comercial, sin atribución obligatoria; ninguna es de Unsplash+. Los autores se listan por cortesía.

## Fachadas de las sucursales

Las usa la seed de deploy como `fotoUrl` de cada sucursal. Vienen de Unsplash, bajo la misma licencia; los locales fotografiados no tienen relación con los restaurantes ficticios. Todas están recortadas a 16:9 y reducidas a 1200 × 675 en WebP.

| Archivo | Sucursal | Autor | Fuente |
|---|---|---|---|
| `sucursales/fuego-de-quebracho-palermo.webp` | Fuego de Quebracho, Palermo | Sang Kwak | [https://unsplash.com/photos/W3SF_qjw9GE](https://unsplash.com/photos/W3SF_qjw9GE) |
| `sucursales/fuego-de-quebracho-san-telmo.webp` | Fuego de Quebracho, San Telmo | Haberdoedas | [https://unsplash.com/photos/asXwcet1cpM](https://unsplash.com/photos/asXwcet1cpM) |
| `sucursales/nonna-ermelinda-caballito.webp` | Nonna Ermelinda, Caballito | Laszlo Oveges | [https://unsplash.com/photos/aeG-iqoph5M](https://unsplash.com/photos/aeG-iqoph5M) |
| `sucursales/nonna-ermelinda-villa-urquiza.webp` | Nonna Ermelinda, Villa Urquiza | Pavel Smirnov | [https://unsplash.com/photos/7pIbsT1j1Zo](https://unsplash.com/photos/7pIbsT1j1Zo) |
| `sucursales/hoshi-sushi-bar-belgrano.webp` | Hoshi Sushi Bar, Belgrano | Margo Evardson | [https://unsplash.com/photos/5XtyOgisDOk](https://unsplash.com/photos/5XtyOgisDOk) |
| `sucursales/hoshi-sushi-bar-puerto-madero.webp` | Hoshi Sushi Bar, Puerto Madero | Stefan Szankowski | [https://unsplash.com/photos/Sl_-jJga2_w](https://unsplash.com/photos/Sl_-jJga2_w) |
| `sucursales/doble-medallon-colegiales.webp` | Doble Medallón, Colegiales | Austin | [https://unsplash.com/photos/BTjOcbCEq0k](https://unsplash.com/photos/BTjOcbCEq0k) |
| `sucursales/doble-medallon-almagro.webp` | Doble Medallón, Almagro | Ricky Singh | [https://unsplash.com/photos/YBfbVXvUsog](https://unsplash.com/photos/YBfbVXvUsog) |
| `sucursales/horno-de-barrio-villa-crespo.webp` | Horno de Barrio, Villa Crespo | atelierbyvineeth | [https://unsplash.com/photos/oRJyxIlvZbo](https://unsplash.com/photos/oRJyxIlvZbo) |
| `sucursales/horno-de-barrio-boedo.webp` | Horno de Barrio, Boedo | Jay Alexander | [https://unsplash.com/photos/cjtqrcEJLmM](https://unsplash.com/photos/cjtqrcEJLmM) |
| `sucursales/el-bodegon-de-don-anselmo-barracas.webp` | El Bodegón de Don Anselmo, Barracas | Natalia Bazyl | [https://unsplash.com/photos/hot3MenxwTI](https://unsplash.com/photos/hot3MenxwTI) |
| `sucursales/el-bodegon-de-don-anselmo-flores.webp` | El Bodegón de Don Anselmo, Flores | Alex Lion | [https://unsplash.com/photos/t1-x9i8c10Y](https://unsplash.com/photos/t1-x9i8c10Y) |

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
