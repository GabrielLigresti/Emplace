# Fotos de los restaurantes de la demo

Las usa la seed de producción (`apps/api/prisma/datos/restaurantes.ts`) como `fotoUrl` de los platos y las sucursales de los seis restaurantes (Vite las sirve en `/fotos-deploy/<carpeta>/<archivo>`). Casi todas vienen de Unsplash, bajo la [licencia de Unsplash](https://unsplash.com/license): uso libre, incluso comercial, sin atribución obligatoria; ninguna es de Unsplash+. Los autores se listan por cortesía. La sopa miso viene de Wikimedia Commons, con licencia CC0.

Salvo las fachadas y la carta del bodegón, todas están adaptadas a un lienzo cuadrado de 1000 × 1000 en WebP, con el plato centrado, para que la web no las recorte con `object-cover`. La mayoría lleva un recorte del plato con máscara de bordes suaves sobre fondo transparente; el resto conserva su fondo liso original. La columna "Modificaciones" lo detalla en cada caso.

| Archivo | Plato | Autor | Fuente | Licencia | Modificaciones |
|---|---|---|---|---|---|
| `pastas/caprese.webp` | Ensalada caprese con pesto | Oksana Simanovscaia | [https://unsplash.com/photos/gTY1ALoOCr8](https://unsplash.com/photos/gTY1ALoOCr8) | Licencia de Unsplash | Recorte circular del plato, fondo transparente, lienzo 1000x1000, WebP |
| `pastas/spaghetti-bolognesa.webp` | Spaghetti con salsa de carne y tomate | Danijela Prijovic | [https://unsplash.com/photos/qits91IZv1o](https://unsplash.com/photos/qits91IZv1o) | Licencia de Unsplash | Recorte del plato con máscara, fondo transparente, lienzo 1000x1000, WebP |
| `pastas/ravioles-salvia.webp` | Ravioles con salvia | Yoav Aziz | [https://unsplash.com/photos/EGRJe6BHG9I](https://unsplash.com/photos/EGRJe6BHG9I) | Licencia de Unsplash | Recorte del plato con máscara, fondo transparente, lienzo 1000x1000, WebP |
| `pastas/noquis-mozzarella.webp` | Ñoquis con salsa de tomate y mozzarella | Nathalie Klippert | [https://unsplash.com/photos/c8anfbnfPRo](https://unsplash.com/photos/c8anfbnfPRo) | Licencia de Unsplash | Recorte del plato con máscara, fondo transparente, lienzo 1000x1000, WebP |
| `pastas/penne-salsa-rosa.webp` | Penne con salsa rosa | Zoshua Colah | [https://unsplash.com/photos/v_eqMPvMK2g](https://unsplash.com/photos/v_eqMPvMK2g) | Licencia de Unsplash | Recorte del plato con máscara, fondo transparente, lienzo 1000x1000, WebP |
| `pastas/pasta-limon-pimienta.webp` | Spaghetti con pimienta y hierbas | Imad 786 | [https://unsplash.com/photos/Ckka_jsngpM](https://unsplash.com/photos/Ckka_jsngpM) | Licencia de Unsplash | Recorte del plato con máscara, fondo transparente, lienzo 1000x1000, WebP (recorte sobre fondo blanco) |
| `pastas/pasta-vegetales-albahaca.webp` | Fettuccine con vegetales y albahaca | Nima Naseri | [https://unsplash.com/photos/QSXPD_7_kuA](https://unsplash.com/photos/QSXPD_7_kuA) | Licencia de Unsplash | Recorte del plato con máscara, fondo transparente, lienzo 1000x1000, WebP |
| `pastas/pasta-camarones.webp` | Fideos con camarones | Ani Augustine | [https://unsplash.com/photos/SNM-Ks6i3ZI](https://unsplash.com/photos/SNM-Ks6i3ZI) | Licencia de Unsplash | Recorte del plato con máscara, fondo transparente, lienzo 1000x1000, WebP |
| `pizzeria/pizza-napolitana.webp` | Pizza napolitana con muzzarella y albahaca | Louis Hansel | [https://unsplash.com/photos/cC0_UO1Obg4](https://unsplash.com/photos/cC0_UO1Obg4) | Licencia de Unsplash | Recorte del plato con máscara, fondo transparente, lienzo 1000x1000, WebP (recorte del plato) |
| `pizzeria/pizza-jamon-rucula.webp` | Pizza con jamón crudo y rúcula | Aldward Castillo | [https://unsplash.com/photos/Gr7-i8OPCnw](https://unsplash.com/photos/Gr7-i8OPCnw) | Licencia de Unsplash | Recorte del plato con máscara, fondo transparente, lienzo 1000x1000, WebP (recorte de la bandeja) |
| `pizzeria/pizza-rucula-balsamico.webp` | Pizza con rúcula y glaseado balsámico, sobre tabla | David Foodphototasty | [https://unsplash.com/photos/DB0v9qJKQJw](https://unsplash.com/photos/DB0v9qJKQJw) | Licencia de Unsplash | Recorte del plato con máscara, fondo transparente, lienzo 1000x1000, WebP (recorte de la tabla, sin el mango) |
| `pizzeria/pizza-verdeo-aceitunas.webp` | Pizza con aceitunas y pimiento verde | Zayed Ahmed Zadu | [https://unsplash.com/photos/y71WqJKAbpo](https://unsplash.com/photos/y71WqJKAbpo) | Licencia de Unsplash | Recorte del plato con máscara, fondo transparente, lienzo 1000x1000, WebP (recorte de la pizza) |
| `pizzeria/pizza-jamon-champinones.webp` | Pizza de jamón y champiñones | Amadeus Moga | [https://unsplash.com/photos/H5Z8wovS9ic](https://unsplash.com/photos/H5Z8wovS9ic) | Licencia de Unsplash | Recorte elíptico de la pizza |
| `pizzeria/pizza-muzzarella.webp` | Pizza muzzarella con albahaca, en bandeja | Phillip Goldsberry | [https://unsplash.com/photos/PKfz98depf0](https://unsplash.com/photos/PKfz98depf0) | Licencia de Unsplash | Recorte elíptico de la bandeja |
| `pizzeria/pizza-pepperoni.webp` | Pizza de pepperoni | David Foodphototasty | [https://unsplash.com/photos/xIqVfW8XUt4](https://unsplash.com/photos/xIqVfW8XUt4) | Licencia de Unsplash | Recorte circular de la pizza (sin la tabla) |
| `pizzeria/pizza-jamon-cebolla.webp` | Pizza con jamón, cebolla morada y muzzarella | Yulia Khlebnikova | [https://unsplash.com/photos/K3ayTRngbos](https://unsplash.com/photos/K3ayTRngbos) | Licencia de Unsplash | Recorte del plato con máscara, fondo transparente, lienzo 1000x1000, WebP (recorte del plato) |
| `pastas/cannoli.webp` | Cannoli con crema y salsa de chocolate, en plato cuadrado | Brelyn Bashrum | [https://unsplash.com/photos/xBUjPqtY09E](https://unsplash.com/photos/xBUjPqtY09E) | Licencia de Unsplash | Recorte romboidal del plato, bordes suaves, fondo transparente, lienzo 1000x1000, WebP |
| `pastas/semifreddo-cannoli.webp` | Porción de torta helada (semifreddo) de cannoli, con tenedor | Sheri Silver | [https://unsplash.com/photos/uT1oluxMTuo](https://unsplash.com/photos/uT1oluxMTuo) | Licencia de Unsplash | Recorte circular del plato (el tenedor sale del recorte), fondo transparente, lienzo 1000x1000, WebP |
| `pizzeria/helado-chocolate.webp` | Bowl de helado de chocolate con cuchara | David Trinks | [https://unsplash.com/photos/rExhxArsoVk](https://unsplash.com/photos/rExhxArsoVk) | Licencia de Unsplash | Recorte elíptico del bowl, fondo transparente, lienzo 1000x1000, WebP |
| `pizzeria/flan-caramelo.webp` | Flan con caramelo en bowl blanco | Kamara Rahmat | [https://unsplash.com/photos/gynfA2P1dis](https://unsplash.com/photos/gynfA2P1dis) | Licencia de Unsplash | Recorte elíptico del bowl, fondo transparente, lienzo 1000x1000, WebP |
| `parrilla/bife-con-papas.webp` | Bife a la parrilla con papas fritas | Giorgio Trovato | [https://unsplash.com/photos/774GQuMpFnQ](https://unsplash.com/photos/774GQuMpFnQ) | Licencia de Unsplash | Recorte del plato con máscara elíptica (fondo transparente), centrado, lienzo 1000x1000, WebP |
| `parrilla/bife-con-verduras.webp` | Brocheta/bife grillado con verduras | Sam Moghadam | [https://unsplash.com/photos/-XeACbKDkj4](https://unsplash.com/photos/-XeACbKDkj4) | Licencia de Unsplash | Recorte cuadrado centrado en el plato sobre su fondo liso, redimensionado a 1000x1000, WebP |
| `parrilla/bife-feteado.webp` | Bife feteado con hongos | moreau tokyo | [https://unsplash.com/photos/E7r_aJ3Wuts](https://unsplash.com/photos/E7r_aJ3Wuts) | Licencia de Unsplash | Fondo quitado con máscara elíptica sobre el plato (fondo transparente), centrado, 1000x1000, WebP |
| `parrilla/pollo-a-la-parrilla.webp` | Pollo a la parrilla con kale | Nathan Dumlao | [https://unsplash.com/photos/Xt4yZUIpRTo](https://unsplash.com/photos/Xt4yZUIpRTo) | Licencia de Unsplash | Recorte cuadrado centrado en el plato sobre su fondo liso, 1000x1000, WebP |
| `parrilla/ensalada-con-pollo.webp` | Ensalada con pollo y palta | Ani Augustine | [https://unsplash.com/photos/9TogNg01qzI](https://unsplash.com/photos/9TogNg01qzI) | Licencia de Unsplash | Recorte cuadrado centrado sobre fondo negro liso, 1000x1000, WebP |
| `parrilla/ensalada-fresca.webp` | Ensalada fresca de hojas y espárragos | Dannie Sorum | [https://unsplash.com/photos/595uHQsantQ](https://unsplash.com/photos/595uHQsantQ) | Licencia de Unsplash | Recorte cuadrado centrado sobre fondo liso, 1000x1000, WebP |
| `parrilla/papas-fritas.webp` | Papas fritas | Mockup Graphics | [https://unsplash.com/photos/nXjvUlE8418](https://unsplash.com/photos/nXjvUlE8418) | Licencia de Unsplash | Recorte cuadrado centrado sobre fondo blanco, 1000x1000, WebP |
| `parrilla/copa-de-vino-tinto.webp` | Copa de vino tinto | Sai Balaji Varma Gadhiraju | [https://unsplash.com/photos/OUqsj-zMCbw](https://unsplash.com/photos/OUqsj-zMCbw) | Licencia de Unsplash | Recorte vertical completado a cuadrado extendiendo el degradado del fondo a izquierda y derecha, 1000x1000, WebP |
| `parrilla/flan.webp` | Flan casero con caramelo (cenital) | Imad 786 | [https://unsplash.com/photos/tyJ5V7AkFC8](https://unsplash.com/photos/tyJ5V7AkFC8) | Licencia de Unsplash | Recorte circular del plato inferior de la foto original (fondo transparente), centrado, 1000x1000, WebP |
| `parrilla/chorizo-grillado.webp` | Chorizos grillados en plancha de hierro (cenital) | Line Tscherning | [https://unsplash.com/photos/cSxpCQrRlo8](https://unsplash.com/photos/cSxpCQrRlo8) | Licencia de Unsplash | Recorte cuadrado sobre su fondo azul oscuro liso, 1000x1000, WebP |
| `sushi/sopa-miso.webp` | Sopa miso | Douglas Perkins | [https://commons.wikimedia.org/wiki/File:A_bowl_of_miso_soup.jpg](https://commons.wikimedia.org/wiki/File:A_bowl_of_miso_soup.jpg) | CC0 | Fondo quitado con máscara por saturación (ImageMagick), recorte de restos en el borde inferior, reescalado, centrado en lienzo 1000x1000 transparente y convertido a WebP |
| `sushi/combinado-de-sushi.webp` | Combinado de sushi (makis, langostinos, salmón, pepino y ensalada) en plato negro, cenital | Emmanuel Zua | [https://unsplash.com/photos/eDG8gsiqkyI](https://unsplash.com/photos/eDG8gsiqkyI) | Licencia de Unsplash | Recorte con máscara elíptica sobre el plato (fondo de mármol quitado, transparente), centrado, lienzo 1000x1000, WebP |
| `sushi/nigiris-y-rolls-en-pizarra.webp` | Nigiris de salmón y langostino con rolls sobre plato de pizarra, cenital | Isaac Quesada | [https://unsplash.com/photos/RJ2xSF1I1C4](https://unsplash.com/photos/RJ2xSF1I1C4) | Licencia de Unsplash | Recorte con máscara elíptica sobre la pizarra (se quitan el fondo blanco, el cuenco de soja y los palitos; transparente), centrado, 1000x1000, WebP |
| `sushi/maki-rolls.webp` | Rolls de nori con palta y relleno crujiente, jengibre y alga sobre plato gris, cenital | Olivia Oliver Design | [https://unsplash.com/photos/ACvzrCo-tnU](https://unsplash.com/photos/ACvzrCo-tnU) | Licencia de Unsplash | Recorte con máscara elíptica sobre el plato (mármol quitado, transparente), centrado, 1000x1000, WebP |
| `sushi/roll-california.webp` | Roll California con tobiko, langostino y palta, cenital | Karyna Panchenko | [https://unsplash.com/photos/fcBlplg-exk](https://unsplash.com/photos/fcBlplg-exk) | Licencia de Unsplash | Recorte ajustado a los tres rolls (se descartan los palitos), pintado de un resto de palito en una esquina, bordes difuminados sobre un fondo liso del mismo color, 1000x1000, WebP |
| `sushi/nigiris-y-makis-surtidos.webp` | Nigiris de langostino y salmón con makis, dispuestos en cuadrícula, cenital | Isaac Quesada | [https://unsplash.com/photos/7Arsq8cEgw0](https://unsplash.com/photos/7Arsq8cEgw0) | Licencia de Unsplash | Recorte cuadrado centrado sobre el fondo blanco liso, 1000x1000, WebP |
| `sushi/poke-de-salmon.webp` | Poke bowl de salmón con pepino, edamame y choclo, cenital | Miu Sua | [https://unsplash.com/photos/_aQZnmZTuvo](https://unsplash.com/photos/_aQZnmZTuvo) | Licencia de Unsplash | Recorte con máscara elíptica sobre el bowl (fondo quitado, transparente), centrado, 1000x1000, WebP |
| `sushi/gyozas.webp` | Gyozas fritas con salsa agridulce y orquídea, cenital | Zoshua Colah | [https://unsplash.com/photos/tS8Mf38fH9w](https://unsplash.com/photos/tS8Mf38fH9w) | Licencia de Unsplash | Recorte con máscara elíptica sobre el plato (mesa azul quitada, transparente), centrado, 1000x1000, WebP |
| `bebidas/agua-mineral.webp` | Agua mineral | charlesdeluvio | [https://unsplash.com/photos/edBR3b2JAuA](https://unsplash.com/photos/edBR3b2JAuA) | Licencia de Unsplash | Recorte del fondo con máscara (transparencia), centrado y escalado en lienzo 1000x1000, WebP |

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

## Carta de El Bodegón de Don Anselmo

Vienen de Unsplash, bajo la misma licencia. Todas están recortadas a un cuadrado de 1000 × 1000 en WebP y conservan su fondo original.

| Archivo | Plato | Autor | Fuente |
|---|---|---|---|
| `bodegon/empanadas-de-carne.webp` | Empanadas de carne | Anton | [https://unsplash.com/photos/kJ6myhO23PI](https://unsplash.com/photos/kJ6myhO23PI) |
| `bodegon/omelette-de-queso.webp` | Omelette de queso en sartén | Eaters Collective | [https://unsplash.com/photos/6rtm6a_aVyE](https://unsplash.com/photos/6rtm6a_aVyE) |
| `bodegon/tortilla-de-papas.webp` | Tortilla de papas | blackieshoot | [https://unsplash.com/photos/z4CQtd07u5k](https://unsplash.com/photos/z4CQtd07u5k) |
| `bodegon/milanesa-con-papas-fritas.webp` | Milanesa con papas fritas | tommao wang | [https://unsplash.com/photos/q4D17QbFH28](https://unsplash.com/photos/q4D17QbFH28) |
| `bodegon/pollo-a-la-crema-con-pure.webp` | Pollo a la crema con hongos y puré | gabbiistudios | [https://unsplash.com/photos/UdO-JP67I-4](https://unsplash.com/photos/UdO-JP67I-4) |
| `bodegon/ravioles-con-estofado.webp` | Ravioles con estofado | Rafael Idrovo Espinoza | [https://unsplash.com/photos/Yjz1204A13E](https://unsplash.com/photos/Yjz1204A13E) |
| `bodegon/guiso-de-porotos.webp` | Guiso de porotos | Artur Kornakov | [https://unsplash.com/photos/kwJhh14nUcs](https://unsplash.com/photos/kwJhh14nUcs) |
| `bodegon/flan-casero.webp` | Flan casero | Felippe Lopes | [https://unsplash.com/photos/TqPdzQ00I0U](https://unsplash.com/photos/TqPdzQ00I0U) |
| `bodegon/panqueques-con-dulce-de-leche.webp` | Panqueques con dulce de leche | Hanxiao Xu | [https://unsplash.com/photos/OSZjPknGwSs](https://unsplash.com/photos/OSZjPknGwSs) |
| `bodegon/queso-y-dulce.webp` | Queso y dulce (postre vigilante) | Harrison Chang | [https://unsplash.com/photos/orYd0SqwioA](https://unsplash.com/photos/orYd0SqwioA) |

## Doble Medallón: fotos generadas con IA

Las doce fotos de la carta de Doble Medallón se generaron el 13/12/2026 con Gemini (Nano Banana), con estilo de foto de producto realista sobre fondo blanco. Los PNG originales, de 2048 × 2048, están en `fotos-gemini/doble-medallon/`, en la raíz del repo. Se reescalaron a 1000 × 1000 y se convirtieron a WebP sobre fondo blanco. `bebidas/gaseosa-cola-vaso.webp` y `hamburgueseria/cerveza.webp` también las usan otros restaurantes.

`hamburgueseria/`: `hamburguesa-clasica-con-queso.webp`, `hamburguesa-doble-cheddar.webp`, `hamburguesa-con-bacon.webp`, `hamburguesa-pan-negro.webp`, `hamburguesa-pollo-crispy.webp`, `hamburguesa-vegetariana.webp`, `papas-fritas.webp`, `aros-de-cebolla.webp`, `cookie.webp`, `sundae.webp` y `cerveza.webp`. `bebidas/`: `gaseosa-cola-vaso.webp`.
