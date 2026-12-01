import {
  cloneElement,
  useEffect,
  useId,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowRight } from 'lucide-react';
import {
  estaVigente,
  hoyArgentina,
  type Categoria,
  type CategoriaInput,
  type Insumo,
  type Menu,
  type AgregarPlatoMenu,
  type Plato,
  type PlatoInput,
} from '@pgim/shared';
import { useSesion } from '../../auth/SesionProvider';
import { Lista } from '../../components/Lista';
import {
  Aviso,
  Boton,
  Campo,
  Casilla,
  EncabezadoPagina,
  Estado,
  EstadoCarga,
  Etiqueta,
  Interruptor,
  Modal,
  Segmentado,
  claseInput,
  propsDecimal,
} from '../../components/ui';
import { ApiError, subirArchivo } from '../../lib/api';
import { aNumero, formatoFecha, formatoLista, formatoPesos } from '../../lib/formato';
import { useGuardar } from '../../lib/useGuardar';
import { useRecurso } from '../../lib/useRecurso';
import { EscaneoModal } from './EscaneoModal';
import { useConfirmar } from '../../components/Confirmacion';

// CU-16: platos (con su modelo 3D) y categorías. Los menús van en su propia pantalla.
const LIMITE_FOTO_MB = 5;

export function PlatosPage() {
  const { tienePermiso } = useSesion();
  const platos = useRecurso<Plato[]>('/platos');
  const categorias = useRecurso<Categoria[]>('/categorias');
  const [plato, setPlato] = useState<Plato | 'nuevo' | null>(null);
  const [categoria, setCategoria] = useState<Categoria | 'nueva' | null>(null);
  const [modelo, setModelo] = useState<Plato | null>(null);
  // Plato recién creado al que se le ofrece sumarse a un menú. Los menús se
  // cargan con la pantalla para que la consulta aparezca enseguida.
  const [platoParaMenu, setPlatoParaMenu] = useState<Plato | null>(null);
  const menus = useRecurso<Menu[]>(tienePermiso('menu.editar') ? '/menus' : null);
  const hoy = hoyArgentina();
  const actuales = menusActuales(menus.datos, hoy);
  const baja = useGuardar();

  // El aviso de un modelo listo llega con ?modelo=<platoId>: abre su revisión y
  // limpia el parámetro. Si el plato no está en la lista, solo se limpia.
  const [params, setParams] = useSearchParams();
  const platoPedido = params.get('modelo');
  useEffect(() => {
    if (!platoPedido || !platos.datos) return;
    const pedido = platos.datos.find((p) => p.id === platoPedido);
    if (pedido) {
      // Nunca dos modales a la vez: el escaneo reemplaza a cualquier otro abierto.
      setPlato(null);
      setCategoria(null);
      setPlatoParaMenu(null);
      setModelo(pedido);
      // El aviso llega justo cuando cambió el modelo: la lista puede estar vieja.
      platos.recargar();
    }
    setParams(
      (actuales) => {
        const nuevos = new URLSearchParams(actuales);
        nuevos.delete('modelo');
        return nuevos;
      },
      { replace: true },
    );
  }, [platoPedido, platos.datos, platos.recargar, setParams]);

  function recargarTodo() {
    platos.recargar();
    categorias.recargar();
  }

  // Mientras algún plato se está generando, la lista se actualiza sola.
  const generando =
    platos.datos?.some(
      (p) => p.escaneo?.estado === 'PENDIENTE' || p.escaneo?.estado === 'PROCESANDO',
    ) ?? false;
  const { recargar: recargarPlatos } = platos;
  useEffect(() => {
    if (!generando) return;
    const id = setInterval(recargarPlatos, 5000);
    return () => clearInterval(id);
  }, [generando, recargarPlatos]);

  const confirmar = useConfirmar();

  async function darDeBaja(p: Plato) {
    if (
      !(await confirmar({
        mensaje: `¿Dar de baja el plato ${p.nombre}?`,
        detalle: 'Deja de mostrarse en los menús. Su historial se conserva.',
        accion: 'Dar de baja',
      }))
    )
      return;
    if (await baja.enviar(`/platos/${p.id}`, 'DELETE')) recargarTodo();
  }

  async function borrarCategoria(c: Categoria) {
    if (
      !(await confirmar({
        mensaje: `¿Borrar la categoría ${c.nombre}?`,
        detalle: 'No se puede deshacer.',
        accion: 'Borrar categoría',
      }))
    )
      return;
    if (await baja.enviar(`/categorias/${c.id}`, 'DELETE')) recargarTodo();
  }

  const sinCategorias = categorias.datos?.length === 0;

  return (
    <section className="space-y-8">
      <div>
        <EncabezadoPagina
          titulo="Platos"
          descripcion="Los platos de una categoría que requiere receta se marcan si todavía no la tienen."
          accion={
            tienePermiso('menu.crear') && (
              <Boton onClick={() => setPlato('nuevo')} disabled={sinCategorias}>
                Nuevo plato
              </Boton>
            )
          }
        />
        <EstadoCarga cargando={platos.cargando && !platos.datos} error={platos.error} />
        <div className="mb-3">
          <Aviso>{baja.error}</Aviso>
        </div>
        {sinCategorias && <p className="mb-3 text-sm text-meta">Primero creá una categoría.</p>}
        {platos.datos && (
          <Lista
            filas={platos.datos}
            clave={(p) => p.id}
            inactiva={(p) => !p.activo}
            columnas={[
              {
                titulo: 'Plato',
                valor: (p) => (
                  <span className="inline-flex flex-wrap items-center gap-1">
                    {p.nombre}
                    {p.sinReceta && <Etiqueta tono="warn">Sin receta</Etiqueta>}
                    {!p.activo && <Etiqueta>Dado de baja</Etiqueta>}
                  </span>
                ),
              },
              { titulo: 'Categoría', valor: (p) => p.categoria.nombre },
              { titulo: 'Precio', valor: (p) => formatoPesos(p.precio) },
              {
                titulo: 'Disponible',
                valor: (p) => (p.disponible ? 'Sí' : <Etiqueta tono="bad">Agotado</Etiqueta>),
              },
              {
                titulo: 'Modelo',
                // Un escaneo en curso o por revisar tiene prioridad sobre "Con modelo".
                valor: (p) => {
                  const e = p.escaneo?.estado;
                  if (e === 'PENDIENTE' || e === 'PROCESANDO' || e === 'EN_REVISION') {
                    return <Estado entidad="escaneo" valor={e} />;
                  }
                  if (e === 'FALLIDO' && !p.modeloRa) return <Estado entidad="escaneo" valor={e} />;
                  return p.modeloRa ? <Estado entidad="escaneo" valor="PUBLICADO" /> : '—';
                },
              },
              {
                titulo: 'Receta',
                // Un plato de reventa no lleva receta.
                valor: (p) =>
                  p.reventa ? (
                    '—'
                  ) : tienePermiso('receta.ver') &&
                    (p.tieneReceta || tienePermiso('receta.crear')) ? (
                    <Link
                      to={`/panel/recetas/plato/${p.id}`}
                      className="inline-block py-2 text-text underline md:py-0"
                    >
                      {p.tieneReceta ? 'Ver receta' : 'Cargar receta'}
                    </Link>
                  ) : p.tieneReceta ? (
                    'Cargada'
                  ) : (
                    '—'
                  ),
              },
            ]}
            acciones={(p) => (
              <span className="inline-flex flex-wrap justify-end gap-x-6 gap-y-2">
                {tienePermiso('menu.editar') && (
                  <Boton variante="secundario" onClick={() => setPlato(p)}>
                    Editar
                  </Boton>
                )}
                {tienePermiso('menu.editar') && (
                  <Boton variante="secundario" onClick={() => setModelo(p)}>
                    Modelo 3D
                  </Boton>
                )}
                {tienePermiso('menu.eliminar') && p.activo && (
                  <Boton variante="peligro" onClick={() => darDeBaja(p)}>
                    Dar de baja
                  </Boton>
                )}
              </span>
            )}
          />
        )}
      </div>

      <div>
        <EncabezadoPagina
          titulo="Categorías"
          accion={
            tienePermiso('menu.crear') && (
              <Boton variante="secundario" onClick={() => setCategoria('nueva')}>
                Nueva categoría
              </Boton>
            )
          }
        />
        <EstadoCarga cargando={categorias.cargando && !categorias.datos} error={categorias.error} />
        {categorias.datos && (
          <Lista
            filas={categorias.datos}
            clave={(c) => c.id}
            columnas={[
              { titulo: 'Categoría', valor: (c) => c.nombre },
              { titulo: 'Requiere receta', valor: (c) => (c.requiereReceta ? 'Sí' : 'No') },
              { titulo: 'Platos', valor: (c) => c.cantidadPlatos },
            ]}
            acciones={(c) => (
              <span className="inline-flex flex-wrap justify-end gap-x-6 gap-y-2">
                {tienePermiso('menu.editar') && (
                  <Boton variante="secundario" onClick={() => setCategoria(c)}>
                    Editar
                  </Boton>
                )}
                {tienePermiso('menu.eliminar') && (
                  <Boton variante="peligro" onClick={() => borrarCategoria(c)}>
                    Borrar
                  </Boton>
                )}
              </span>
            )}
          />
        )}
      </div>

      {plato && categorias.datos && (
        <FormularioPlato
          plato={plato === 'nuevo' ? null : plato}
          categorias={categorias.datos}
          onCerrar={() => setPlato(null)}
          onGuardado={(guardado, esNuevo) => {
            setPlato(null);
            recargarTodo();
            if (esNuevo && actuales.length > 0) setPlatoParaMenu(guardado);
          }}
        />
      )}
      {platoParaMenu && actuales.length > 0 && (
        <AgregarAMenu
          plato={platoParaMenu}
          menus={actuales}
          hoy={hoy}
          onRecargarMenus={menus.recargar}
          onCerrar={() => setPlatoParaMenu(null)}
        />
      )}
      {modelo && (
        <EscaneoModal
          key={modelo.id}
          plato={modelo}
          onCerrar={() => setModelo(null)}
          onCambio={platos.recargar}
          onEditarPlato={() => {
            setModelo(null);
            setPlato(modelo);
          }}
        />
      )}
      {categoria && (
        <FormularioCategoria
          categoria={categoria === 'nueva' ? null : categoria}
          onCerrar={() => setCategoria(null)}
          onGuardado={() => {
            setCategoria(null);
            recargarTodo();
          }}
        />
      )}
    </section>
  );
}

function Acciones({ onCerrar, enviando }: { onCerrar(): void; enviando: boolean }) {
  return (
    <div className="flex justify-end gap-2">
      <Boton variante="secundario" onClick={onCerrar}>
        Cancelar
      </Boton>
      <Boton type="submit" disabled={enviando}>
        {enviando ? 'Guardando…' : 'Guardar'}
      </Boton>
    </div>
  );
}

// Título de cada bloque de la ficha del plato.
function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h3 id={id} className="text-[13px] font-bold uppercase tracking-[0.04em] text-ink">
        {titulo}
      </h3>
      {children}
    </section>
  );
}

// Fila con un interruptor y su explicación, dentro de una tarjeta.
function FilaInterruptor({
  nombre,
  ayuda,
  activo,
  onCambiar,
}: {
  nombre: string;
  ayuda: string;
  activo: boolean;
  onCambiar(valor: boolean): void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-3 rounded-cuadrado border border-line p-3">
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold text-ink">{nombre}</p>
        <p id={id} className="text-[13px] text-meta">
          {ayuda}
        </p>
      </div>
      <Interruptor activo={activo} nombre={nombre} descritoPor={id} onCambiar={onCambiar} />
    </div>
  );
}

type ModoVenta = 'receta' | 'reventa';

function FormularioPlato({
  plato,
  categorias,
  onCerrar,
  onGuardado,
}: {
  plato: Plato | null;
  categorias: Categoria[];
  onCerrar(): void;
  onGuardado(guardado: Plato, esNuevo: boolean): void;
}) {
  const [categoriaId, setCategoriaId] = useState(plato?.categoria.id ?? '');
  const [nombre, setNombre] = useState(plato?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(plato?.descripcion ?? '');
  const [precio, setPrecio] = useState(plato ? String(plato.precio) : '');
  const diametroInicial = plato?.diametroCm != null ? String(plato.diametroCm) : '';
  const [diametro, setDiametro] = useState(diametroInicial);
  // La foto guardada (o recién subida), un enlace nuevo que se pegó y si se
  // pidió quitarla. La foto solo se borra con "Quitar": vaciar el enlace no la toca.
  const [fotoGuardada, setFotoGuardada] = useState(plato?.fotoUrl ?? '');
  const [enlace, setEnlace] = useState('');
  const [quitada, setQuitada] = useState(false);
  const fotoUrl = enlace.trim() || (quitada ? '' : fotoGuardada);
  // En un plato nuevo todavía no se puede subir un archivo: el enlace va abierto.
  const [conEnlace, setConEnlace] = useState(!plato);
  const [disponible, setDisponible] = useState(plato?.disponible ?? true);
  const [activo, setActivo] = useState(plato?.activo ?? true);
  const [modo, setModo] = useState<ModoVenta>(plato?.reventa ? 'reventa' : 'receta');
  const [insumoReventaId, setInsumoReventaId] = useState(plato?.reventa?.id ?? '');
  const { enviar, enviando, error } = useGuardar();
  const [subiendoFoto, setSubiendoFoto] = useState(false);
  const [errorFoto, setErrorFoto] = useState<string | null>(null);
  const { tienePermiso } = useSesion();
  const idFormulario = useId();
  const idAyudaModo = useId();

  async function subirFoto(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo || !plato) return;
    setErrorFoto(null);
    if (archivo.size > LIMITE_FOTO_MB * 1024 * 1024) {
      setErrorFoto(`La foto puede pesar hasta ${LIMITE_FOTO_MB} MB`);
      return;
    }
    setSubiendoFoto(true);
    try {
      const actualizado = await subirArchivo<Plato>(`/platos/${plato.id}/foto`, archivo);
      setFotoGuardada(actualizado.fotoUrl ?? '');
      setQuitada(false);
      setEnlace('');
      setConEnlace(false);
    } catch (err) {
      setErrorFoto(err instanceof ApiError ? err.message : 'No se pudo subir la foto');
    } finally {
      setSubiendoFoto(false);
    }
  }
  // Solo se revenden insumos que se cuentan por unidades (botellas, latas…).
  const insumos = useRecurso<Insumo[]>(tienePermiso('insumo.ver') ? '/insumos' : null);
  const porUnidad = insumos.datos?.filter(
    (i) => i.unidadBase === 'UNIDAD' && (i.activo || i.id === insumoReventaId),
  );
  // Mismo criterio que la columna Receta de la lista. Un plato guardado como
  // reventa todavía no admite receta.
  const verReceta =
    plato &&
    !plato.reventa &&
    tienePermiso('receta.ver') &&
    (plato.tieneReceta || tienePermiso('receta.crear'));

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const datos: PlatoInput = {
      categoriaId,
      nombre,
      descripcion: descripcion || null,
      precio: aNumero(precio),
      diametroCm: diametro.trim() === '' ? null : aNumero(diametro),
      // Sin enlace nuevo ni "Quitar" la foto no se toca (la subida ya está
      // guardada y la API no acepta su ruta).
      fotoUrl: enlace.trim() ? enlace.trim() : quitada ? null : undefined,
      disponible,
      // Sin permiso para ver insumos el bloque no se muestra: no se toca.
      ...(porUnidad && {
        insumoReventaId: modo === 'reventa' ? insumoReventaId || null : null,
      }),
      ...(plato && { activo }),
    };
    const respuesta = plato
      ? await enviar<Plato>(`/platos/${plato.id}`, 'PUT', datos)
      : await enviar<Plato>('/platos', 'POST', datos);
    if (respuesta) onGuardado(respuesta.datos, !plato);
  }

  const pie = (
    <div className="space-y-3">
      <Aviso>{error}</Aviso>
      <div className="flex justify-end gap-2">
        {/* En el celular se cierra con la X: un solo botón a lo ancho. */}
        <div className="hidden sm:block">
          <Boton variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
        </div>
        <Boton
          type="submit"
          form={idFormulario}
          disabled={enviando}
          className="min-h-12 w-full text-base font-semibold sm:min-h-9 sm:w-auto sm:text-sm"
        >
          {enviando ? 'Guardando…' : plato ? 'Guardar cambios' : 'Crear plato'}
        </Boton>
      </div>
    </div>
  );

  return (
    <Modal
      titulo={plato ? `Editar ${plato.nombre}` : 'Nuevo plato'}
      onCerrar={onCerrar}
      variante="lateral"
      pie={pie}
    >
      <form id={idFormulario} onSubmit={onSubmit} className="space-y-7 tabular-nums">
        <Seccion titulo="Foto">
          {plato && (
            <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-4 sm:grid-cols-[120px_minmax(0,1fr)]">
              {fotoUrl ? (
                <img
                  src={fotoUrl}
                  alt={`Foto de ${nombre}`}
                  className="size-24 rounded-cuadrado border border-line object-cover sm:size-30"
                />
              ) : (
                <div
                  aria-hidden
                  className="size-24 rounded-cuadrado border border-dashed border-line-strong bg-panel sm:size-30"
                />
              )}
              <div className="flex flex-col items-start gap-1 sm:gap-2">
                <div className="flex flex-wrap gap-1 sm:gap-2">
                  <label className="inline-flex min-h-11 cursor-pointer items-center rounded-control border border-control bg-surface px-4 text-[15px] font-medium text-text hover:bg-panel has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-accent/20 sm:min-h-9 sm:px-3 sm:text-sm">
                    {subiendoFoto ? 'Subiendo…' : fotoUrl ? 'Cambiar foto' : 'Subir foto'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={subiendoFoto}
                      onChange={subirFoto}
                      className="sr-only"
                    />
                  </label>
                  {fotoUrl && (
                    <Boton
                      variante="peligroFantasma"
                      onClick={() => {
                        // Con un enlace recién pegado, Quitar descarta solo el enlace.
                        if (enlace.trim()) setEnlace('');
                        else setQuitada(true);
                      }}
                      className="min-h-11 text-[15px] sm:min-h-9 sm:text-sm"
                    >
                      Quitar
                    </Boton>
                  )}
                </div>
                <p className="text-xs text-meta">JPG, PNG o WEBP de hasta {LIMITE_FOTO_MB} MB.</p>
                {!conEnlace && (
                  <button
                    type="button"
                    onClick={() => setConEnlace(true)}
                    className="min-h-11 text-[15px] font-semibold text-accent-ink hover:underline sm:min-h-9 sm:text-sm"
                  >
                    Pegar un enlace
                  </button>
                )}
              </div>
            </div>
          )}
          {!plato && fotoUrl && (
            <img
              src={fotoUrl}
              alt={`Foto de ${nombre}`}
              className="size-24 rounded-cuadrado border border-line object-cover"
            />
          )}
          {conEnlace && (
            <Campo
              etiqueta="Enlace de la foto"
              ayuda={
                plato
                  ? 'Reemplaza la foto actual al guardar.'
                  : 'Opcional. También podés subir una foto después, al editar el plato.'
              }
            >
              <input
                type="text"
                inputMode="url"
                autoComplete="off"
                placeholder="https://…"
                value={enlace}
                onChange={(e) => setEnlace(e.target.value)}
                className={claseInput}
              />
            </Campo>
          )}
          <Aviso>{errorFoto}</Aviso>
        </Seccion>

        <Seccion titulo="Datos del plato">
          <div className="space-y-4">
            <Campo etiqueta="Nombre">
              <input
                required
                data-autofocus
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                className={claseInput}
              />
            </Campo>
            <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-3 sm:grid-cols-2 sm:gap-4">
              <Campo etiqueta="Categoría">
                <select
                  required
                  value={categoriaId}
                  onChange={(e) => setCategoriaId(e.target.value)}
                  className={claseInput}
                >
                  <option value="" disabled>
                    Elegí una
                  </option>
                  {categorias.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta="Precio">
                <ConUnidad unidad="$" lado="izquierda">
                  <input
                    {...propsDecimal}
                    required
                    value={precio}
                    onChange={(e) => setPrecio(e.target.value)}
                    className={`${claseInput} pl-7 text-right`}
                  />
                </ConUnidad>
              </Campo>
            </div>
            <Campo
              etiqueta="Descripción"
              ayuda="Opcional. Se muestra en la carta debajo del nombre."
            >
              <textarea
                rows={2}
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                className={`${claseInput} py-2`}
              />
            </Campo>
          </div>
        </Seccion>

        {porUnidad && (
          <Seccion titulo="Stock">
            <div className="space-y-1.5">
              <p aria-hidden className="text-sm font-medium text-text">
                Modo de venta
              </p>
              <Segmentado<ModoVenta>
                etiqueta="Modo de venta"
                descritoPor={idAyudaModo}
                completo
                valor={modo}
                onCambiar={setModo}
                opciones={[
                  { valor: 'receta', texto: 'Tiene receta' },
                  {
                    valor: 'reventa',
                    texto: 'No tiene receta',
                    deshabilitada: plato?.tieneReceta,
                  },
                ]}
              />
              <p id={idAyudaModo} className="text-xs text-meta">
                {plato?.tieneReceta
                  ? 'Tiene receta: para venderlo como viene, primero borrá la receta.'
                  : modo === 'reventa'
                    ? 'Se vende tal como llega, sin preparación.'
                    : 'El stock se descuenta según los insumos de la receta.'}
              </p>
            </div>
            {modo === 'reventa' ? (
              <Campo
                etiqueta="Insumo que se descuenta"
                ayuda="Cada venta descuenta una unidad de este insumo."
              >
                <select
                  required
                  value={insumoReventaId}
                  onChange={(e) => setInsumoReventaId(e.target.value)}
                  className={claseInput}
                >
                  <option value="" disabled>
                    Elegí un insumo
                  </option>
                  {porUnidad.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.nombre}
                    </option>
                  ))}
                </select>
              </Campo>
            ) : (
              verReceta && (
                <Link
                  to={`/panel/recetas/plato/${plato.id}`}
                  className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-control border border-control bg-surface px-3 text-[15px] font-medium text-text hover:bg-panel sm:min-h-9 sm:text-sm"
                >
                  {plato.tieneReceta ? 'Ver receta' : 'Configurar receta'}
                  <ArrowRight aria-hidden className="size-4" />
                </Link>
              )
            )}
          </Seccion>
        )}

        <Seccion titulo="Ver en mi mesa">
          <Campo
            etiqueta="Diámetro del plato"
            ayuda={
              plato?.modeloRa && diametro.trim() !== diametroInicial
                ? 'El modelo publicado mantiene su tamaño hasta que vuelvas a escanear el plato'
                : 'Opcional. Se usa para escanear el plato y mostrarlo a tamaño real.'
            }
            className="max-w-[200px]"
          >
            <ConUnidad unidad="cm" lado="derecha">
              <input
                {...propsDecimal}
                value={diametro}
                onChange={(e) => setDiametro(e.target.value)}
                className={`${claseInput} pr-11`}
              />
            </ConUnidad>
          </Campo>
        </Seccion>

        <Seccion titulo="Estado">
          <div className="space-y-2">
            <FilaInterruptor
              nombre="Disponible"
              ayuda={
                disponible
                  ? 'Se puede pedir. Apagalo si se agota.'
                  : 'Agotado: no aparece en la carta hasta que lo vuelvas a prender.'
              }
              activo={disponible}
              onCambiar={setDisponible}
            />
            {plato && (
              <FilaInterruptor
                nombre="Plato activo"
                ayuda={
                  activo
                    ? 'Aparece en las cartas donde está elegido.'
                    : 'No aparece en ninguna carta hasta que lo actives.'
                }
                activo={activo}
                onCambiar={setActivo}
              />
            )}
          </div>
        </Seccion>
      </form>
    </Modal>
  );
}

// Campo con una unidad fija dentro ($ a la izquierda, cm a la derecha). Pasa
// las props de Campo (id, descripción) al input.
function ConUnidad({
  unidad,
  lado,
  children,
  ...props
}: {
  unidad: string;
  lado: 'izquierda' | 'derecha';
  children: ReactElement<Record<string, unknown>>;
}) {
  return (
    <div className="relative">
      {cloneElement(children, props)}
      <span
        aria-hidden
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-[16px] text-meta sm:text-sm ${
          lado === 'izquierda' ? 'left-3' : 'right-3'
        }`}
      >
        {unidad}
      </span>
    </div>
  );
}

// Menús a los que todavía tiene sentido sumar un plato: vigentes o por empezar.
function menusActuales(menus: Menu[] | null, hoy: string) {
  return menus?.filter((m) => estaVigente(m, hoy) || m.vigenciaDesde > hoy) ?? [];
}

// Después de crear un plato se ofrece sumarlo a uno de los menús actuales.
// Cancelar lo deja creado, sin menú. El alta solo agrega el plato, así que no
// pisa cambios que otro haya hecho en la lista del menú.
function AgregarAMenu({
  plato,
  menus,
  hoy,
  onRecargarMenus,
  onCerrar,
}: {
  plato: Plato;
  menus: Menu[];
  hoy: string;
  onRecargarMenus(): void;
  onCerrar(): void;
}) {
  const [menuId, setMenuId] = useState('');
  const { enviar, enviando, error } = useGuardar();

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const datos: AgregarPlatoMenu = { platoId: plato.id };
    if (await enviar(`/menus/${menuId}/platos`, 'POST', datos)) {
      onRecargarMenus();
      onCerrar();
    } else {
      // El menú pudo cambiar o borrarse mientras tanto: la lista se actualiza.
      onRecargarMenus();
    }
  }

  return (
    <Modal titulo="¿Querés cargar el nuevo plato a algún menú?" onCerrar={onCerrar}>
      <form onSubmit={onSubmit} className="space-y-4">
        <fieldset className="grid gap-1">
          <legend className="mb-1 text-sm text-meta">
            Elegí el menú para {plato.nombre}. Si cancelás, el plato queda creado sin menú.
          </legend>
          {menus.map((m) => (
            <label key={m.id} className="flex min-h-12 items-center gap-3 text-sm text-text">
              <input
                type="radio"
                name="menu"
                checked={menuId === m.id}
                onChange={() => setMenuId(m.id)}
                className="size-5 shrink-0 accent-accent"
              />
              <span>
                <span className="font-medium text-ink">{m.nombre}</span>
                <span className="block text-meta">
                  {estaVigente(m, hoy) ? 'Vigente' : `Desde el ${formatoFecha(m.vigenciaDesde)}`}
                  {m.vigenciaHasta && ` · hasta el ${formatoFecha(m.vigenciaHasta)}`}
                  {m.sucursalesActivas.length > 0 &&
                    ` · activo en ${formatoLista(m.sucursalesActivas.map((s) => s.nombre))}`}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        <Aviso>{error}</Aviso>
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" disabled={!menus.some((m) => m.id === menuId) || enviando}>
            {enviando ? 'Guardando…' : 'Aceptar'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}

function FormularioCategoria({
  categoria,
  onCerrar,
  onGuardado,
}: {
  categoria: Categoria | null;
  onCerrar(): void;
  onGuardado(): void;
}) {
  const [nombre, setNombre] = useState(categoria?.nombre ?? '');
  const [requiereReceta, setRequiereReceta] = useState(categoria?.requiereReceta ?? false);
  const [admiteObservaciones, setAdmiteObservaciones] = useState(
    categoria?.admiteObservaciones ?? true,
  );
  const { enviar, enviando, error } = useGuardar();

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const datos: CategoriaInput = { nombre, requiereReceta, admiteObservaciones };
    const respuesta = categoria
      ? await enviar(`/categorias/${categoria.id}`, 'PUT', datos)
      : await enviar('/categorias', 'POST', datos);
    if (respuesta) onGuardado();
  }

  return (
    <Modal
      titulo={categoria ? `Editar ${categoria.nombre}` : 'Nueva categoría'}
      onCerrar={onCerrar}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <Campo etiqueta="Nombre">
          <input
            required
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            className={claseInput}
          />
        </Campo>
        <Casilla
          etiqueta="Sus platos requieren receta"
          checked={requiereReceta}
          onChange={setRequiereReceta}
        />
        <Casilla
          etiqueta="El cliente puede agregar una aclaración (por ejemplo, «sin cebolla»)"
          checked={admiteObservaciones}
          onChange={setAdmiteObservaciones}
        />
        <Aviso>{error}</Aviso>
        <Acciones onCerrar={onCerrar} enviando={enviando} />
      </form>
    </Modal>
  );
}
