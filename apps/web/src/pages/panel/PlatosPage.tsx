import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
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
  Modal,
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
const PREFIJO_FOTO_SUBIDA = '/api/uploads/fotos/';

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
  const [fotoUrl, setFotoUrl] = useState(plato?.fotoUrl ?? '');
  const [disponible, setDisponible] = useState(plato?.disponible ?? true);
  const [activo, setActivo] = useState(plato?.activo ?? true);
  const [insumoReventaId, setInsumoReventaId] = useState(plato?.reventa?.id ?? '');
  const { enviar, enviando, error } = useGuardar();
  const [subiendoFoto, setSubiendoFoto] = useState(false);
  const [errorFoto, setErrorFoto] = useState<string | null>(null);
  const { tienePermiso } = useSesion();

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
      setFotoUrl(actualizado.fotoUrl ?? '');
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

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const datos: PlatoInput = {
      categoriaId,
      nombre,
      descripcion: descripcion || null,
      precio: aNumero(precio),
      diametroCm: diametro.trim() === '' ? null : aNumero(diametro),
      // La foto subida ya está guardada y la API no acepta su ruta: se omite.
      fotoUrl: fotoUrl.startsWith(PREFIJO_FOTO_SUBIDA) ? undefined : fotoUrl.trim() || null,
      disponible,
      // Sin permiso para ver insumos el campo no se muestra: no se toca.
      ...(porUnidad && { insumoReventaId: insumoReventaId || null }),
      ...(plato && { activo }),
    };
    const respuesta = plato
      ? await enviar<Plato>(`/platos/${plato.id}`, 'PUT', datos)
      : await enviar<Plato>('/platos', 'POST', datos);
    if (respuesta) onGuardado(respuesta.datos, !plato);
  }

  return (
    <Modal titulo={plato ? `Editar ${plato.nombre}` : 'Nuevo plato'} onCerrar={onCerrar}>
      <form onSubmit={onSubmit} className="space-y-4">
        <Campo etiqueta="Nombre">
          <input
            required
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            className={claseInput}
          />
        </Campo>
        <div className="grid grid-cols-2 gap-3">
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
          <Campo etiqueta="Precio ($)">
            <input
              {...propsDecimal}
              required
              value={precio}
              onChange={(e) => setPrecio(e.target.value)}
              className={claseInput}
            />
          </Campo>
        </div>
        <Campo
          etiqueta="Diámetro del plato (cm)"
          ayuda={
            plato?.modeloRa && diametro.trim() !== diametroInicial
              ? 'El modelo publicado mantiene su tamaño hasta que vuelvas a escanear el plato'
              : 'Opcional. Se usa para escanear el plato y mostrarlo a tamaño real.'
          }
        >
          <input
            {...propsDecimal}
            value={diametro}
            onChange={(e) => setDiametro(e.target.value)}
            className={claseInput}
          />
        </Campo>
        <Campo etiqueta="Descripción">
          <textarea
            rows={2}
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            className={claseInput}
          />
        </Campo>
        <Campo
          etiqueta="Foto"
          ayuda={
            plato
              ? 'Opcional. Subí una imagen JPG, PNG o WEBP de hasta 5 MB, o pegá un enlace (https://…).'
              : 'Opcional. Pegá el enlace de una imagen (https://…). Para subirla desde la computadora, guardá el plato y editalo.'
          }
        >
          <input
            type="text"
            value={fotoUrl}
            onChange={(e) => setFotoUrl(e.target.value)}
            className={claseInput}
          />
        </Campo>
        {plato && (
          <div className="flex flex-wrap items-center gap-3">
            {fotoUrl && (
              <img
                src={fotoUrl}
                alt={`Foto de ${nombre}`}
                className="size-16 rounded-control border border-line object-cover"
              />
            )}
            <label className="inline-flex min-h-11 cursor-pointer items-center rounded-control border border-line-strong bg-surface px-3 text-sm font-medium text-text hover:bg-panel has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-accent/20 sm:min-h-9">
              {subiendoFoto ? 'Subiendo…' : 'Subir foto'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={subiendoFoto}
                onChange={subirFoto}
                className="sr-only"
              />
            </label>
            <Aviso>{errorFoto}</Aviso>
          </div>
        )}
        {porUnidad && (
          <Campo
            etiqueta="Se vende como viene"
            ayuda={
              plato?.tieneReceta
                ? 'Tiene receta: para venderlo como viene, primero borrá la receta.'
                : 'Para bebidas y otros productos que se venden sin preparar: cada venta descuenta 1 unidad del insumo.'
            }
          >
            <select
              value={insumoReventaId}
              disabled={plato?.tieneReceta}
              onChange={(e) => setInsumoReventaId(e.target.value)}
              className={claseInput}
            >
              <option value="">No, se prepara con receta</option>
              {porUnidad.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.nombre}
                </option>
              ))}
            </select>
          </Campo>
        )}
        <Casilla
          etiqueta="Disponible (desmarcar si está agotado)"
          checked={disponible}
          onChange={setDisponible}
        />
        {plato && <Casilla etiqueta="Plato activo" checked={activo} onChange={setActivo} />}

        <Aviso>{error}</Aviso>
        <Acciones onCerrar={onCerrar} enviando={enviando} />
      </form>
    </Modal>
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
