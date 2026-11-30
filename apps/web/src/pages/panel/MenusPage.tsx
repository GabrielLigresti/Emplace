import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { AlignLeft, Box, ImageOff, Search } from 'lucide-react';
import { estaVigente, hoyArgentina, type Menu, type MenuInput, type Plato } from '@pgim/shared';
import { useSesion } from '../../auth/SesionProvider';
import { Lista } from '../../components/Lista';
import {
  Aviso,
  Boton,
  Campo,
  EncabezadoPagina,
  EstadoCarga,
  Etiqueta,
  Modal,
  claseInput,
} from '../../components/ui';
import { formatoFecha, formatoLista, formatoPrecioCarta, sinAcentos } from '../../lib/formato';
import { useGuardar } from '../../lib/useGuardar';
import { useRecurso } from '../../lib/useRecurso';
import { useConfirmar } from '../../components/Confirmacion';

function EstadoVigencia({ menu, hoy }: { menu: Menu; hoy: string }) {
  if (menu.vigenciaDesde > hoy) {
    return <Etiqueta tono="warn">Desde el {formatoFecha(menu.vigenciaDesde)}</Etiqueta>;
  }
  if (!estaVigente(menu, hoy)) return <Etiqueta tono="bad">Vencido</Etiqueta>;
  return <Etiqueta tono="ok">Vigente</Etiqueta>;
}

function vigencia(menu: Menu) {
  const desde = formatoFecha(menu.vigenciaDesde);
  return menu.vigenciaHasta ? `${desde} al ${formatoFecha(menu.vigenciaHasta)}` : `Desde ${desde}`;
}

// CU-16: menús del restaurante con vigencia. El menú activo de cada sucursal se
// elige en Sucursales.
export function MenusPage() {
  const { tienePermiso } = useSesion();
  const menus = useRecurso<Menu[]>('/menus');
  const platos = useRecurso<Plato[]>('/platos');
  const [editando, setEditando] = useState<Menu | 'nuevo' | null>(null);
  const baja = useGuardar();
  const hoy = hoyArgentina();

  const confirmar = useConfirmar();

  async function borrar(m: Menu) {
    if (
      !(await confirmar({
        mensaje: `¿Borrar el menú ${m.nombre}?`,
        detalle: 'Se elimina el menú. No se puede deshacer.',
        accion: 'Borrar menú',
      }))
    )
      return;
    if (await baja.enviar(`/menus/${m.id}`, 'DELETE')) menus.recargar();
  }

  return (
    <section>
      <EncabezadoPagina
        titulo="Menús"
        descripcion="Cada sucursal muestra su menú activo mientras esté vigente. El menú activo se elige en Sucursales."
        accion={
          tienePermiso('menu.crear') && (
            <Boton onClick={() => setEditando('nuevo')}>Nuevo menú</Boton>
          )
        }
      />
      <EstadoCarga cargando={menus.cargando && !menus.datos} error={menus.error} />
      <div className="mb-3">
        <Aviso>{baja.error}</Aviso>
      </div>
      {menus.datos && (
        <Lista
          filas={menus.datos}
          clave={(m) => m.id}
          inactiva={(m) => !estaVigente(m, hoy)}
          vacio="Todavía no hay menús."
          columnas={[
            {
              titulo: 'Menú',
              valor: (m) => (
                <span className="inline-flex flex-wrap items-center gap-1">
                  {m.nombre} <EstadoVigencia menu={m} hoy={hoy} />
                </span>
              ),
            },
            { titulo: 'Vigencia', valor: vigencia },
            { titulo: 'Platos', valor: (m) => m.platoIds.length },
            {
              titulo: 'Activo en',
              valor: (m) => formatoLista(m.sucursalesActivas.map((s) => s.nombre)) || '—',
            },
          ]}
          acciones={(m) => (
            <span className="inline-flex flex-wrap justify-end gap-x-6 gap-y-2">
              {tienePermiso('menu.editar') && (
                <Boton variante="secundario" onClick={() => setEditando(m)}>
                  Editar
                </Boton>
              )}
              {tienePermiso('menu.eliminar') && (
                <Boton variante="peligro" onClick={() => borrar(m)}>
                  Borrar
                </Boton>
              )}
            </span>
          )}
        />
      )}

      {editando && platos.datos && (
        <FormularioMenu
          menu={editando === 'nuevo' ? null : editando}
          platos={platos.datos.filter((p) => p.activo)}
          hoy={hoy}
          onCerrar={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null);
            menus.recargar();
          }}
        />
      )}
    </section>
  );
}

// Platos activos agrupados por categoría, en el orden en que llegan de la API.
function porCategoria(platos: Plato[]) {
  const grupos = new Map<string, Plato[]>();
  for (const p of platos)
    grupos.set(p.categoria.nombre, [...(grupos.get(p.categoria.nombre) ?? []), p]);
  return [...grupos];
}

function platosElegidos(cantidad: number) {
  return cantidad === 1 ? '1 plato elegido' : `${cantidad} platos elegidos`;
}

// Interruptor con su texto a la vista; el botón entero es el objetivo.
function Interruptor({
  activo,
  onCambiar,
  children,
}: {
  activo: boolean;
  onCambiar(valor: boolean): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={activo}
      onClick={() => onCambiar(!activo)}
      className="inline-flex min-h-11 shrink-0 items-center gap-2.5 self-start rounded-control pr-2 text-[15px] font-medium text-text sm:min-h-9 sm:self-auto sm:text-sm"
    >
      <span
        aria-hidden
        className={`flex h-6 w-10 shrink-0 rounded-full p-0.5 transition-colors sm:h-5 sm:w-9 ${activo ? 'justify-end bg-accent' : 'justify-start bg-control'}`}
      >
        <span className="size-5 rounded-full bg-white shadow-sm sm:size-4" />
      </span>
      {children}
    </button>
  );
}

// Aviso de algo que le falta al plato para verse completo en la carta.
function Falta({ icono: Icono, children }: { icono: typeof Box; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-line-strong px-2 py-px text-xs font-medium text-meta">
      <Icono aria-hidden className="size-3" strokeWidth={2.2} />
      {children}
    </span>
  );
}

function Tiene3d() {
  return (
    <span
      title="Tiene modelo para Ver en mi mesa"
      className="inline-flex items-center gap-1 rounded-full bg-panel px-2 py-0.5 text-xs font-semibold text-ink"
    >
      <Box aria-hidden className="size-3" strokeWidth={2.2} />
      3D
    </span>
  );
}

function FilaPlato({
  plato,
  elegido,
  onCambiar,
}: {
  plato: Plato;
  elegido: boolean;
  onCambiar(valor: boolean): void;
}) {
  const idNombre = useId();
  const sinFoto = !plato.fotoUrl;
  const sinDescripcion = !plato.descripcion?.trim();
  const precio = formatoPrecioCarta(plato.precio);
  return (
    <label className="grid min-h-20 cursor-pointer grid-cols-[24px_56px_minmax(0,1fr)] items-center gap-3 border-b border-line py-3 hover:bg-panel/60 sm:min-h-17 sm:grid-cols-[20px_48px_minmax(0,1fr)_auto] sm:py-2.5">
      {/* El nombre accesible es solo el del plato, sin precio ni avisos. */}
      <input
        type="checkbox"
        aria-labelledby={idNombre}
        checked={elegido}
        onChange={(e) => onCambiar(e.target.checked)}
        className="m-0 size-5.5 accent-accent sm:size-4.5"
      />
      {plato.fotoUrl ? (
        <img
          src={plato.fotoUrl}
          alt=""
          loading="lazy"
          className="size-14 rounded-control bg-panel object-cover sm:size-12"
        />
      ) : (
        <span
          aria-hidden
          className="flex size-14 items-center justify-center rounded-control border border-dashed border-line-strong bg-panel text-meta sm:size-12"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="size-6 sm:size-5.5"
          >
            <circle cx="12" cy="12" r="8.5" />
            <circle cx="12" cy="12" r="4.5" />
          </svg>
        </span>
      )}
      <span className="flex min-w-0 flex-col gap-0.5 sm:gap-1">
        <span
          id={idNombre}
          className="truncate text-[15px] leading-[22px] text-ink sm:whitespace-normal"
        >
          {plato.nombre}
        </span>
        {/* En el celular el precio va debajo del nombre; desde sm, en su columna. */}
        <span className="flex items-center gap-2 sm:hidden">
          <span className="text-[15px] font-semibold leading-[22px] text-ink">{precio}</span>
          {plato.modeloRa && <Tiene3d />}
        </span>
        {(sinFoto || sinDescripcion || plato.sinReceta) && (
          <span className="mt-0.5 flex flex-wrap gap-1.5 sm:mt-0">
            {plato.sinReceta && <Etiqueta tono="warn">Sin receta: no se muestra</Etiqueta>}
            {sinFoto && <Falta icono={ImageOff}>Sin foto</Falta>}
            {sinDescripcion && <Falta icono={AlignLeft}>Sin descripción</Falta>}
          </span>
        )}
      </span>
      <span className="hidden items-center gap-2 sm:flex">
        {plato.modeloRa && <Tiene3d />}
        <span className="min-w-18 text-right text-[15px] font-semibold leading-[22px] text-ink">
          {precio}
        </span>
      </span>
    </label>
  );
}

function FormularioMenu({
  menu,
  platos,
  hoy,
  onCerrar,
  onGuardado,
}: {
  menu: Menu | null;
  platos: Plato[];
  hoy: string;
  onCerrar(): void;
  onGuardado(): void;
}) {
  const idFormulario = useId();
  const [nombre, setNombre] = useState(menu?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(menu?.descripcion ?? '');
  const [desde, setDesde] = useState(menu?.vigenciaDesde ?? hoy);
  const [hasta, setHasta] = useState(menu?.vigenciaHasta ?? '');
  // Un plato dado de baja después de armar el menú se quita al guardar.
  const [elegidos, setElegidos] = useState(
    () => new Set(menu?.platoIds.filter((id) => platos.some((p) => p.id === id)) ?? []),
  );
  const [busqueda, setBusqueda] = useState('');
  const [soloElegidos, setSoloElegidos] = useState(false);
  const { enviar, enviando, error } = useGuardar();

  function alternar(ids: string[], elegido: boolean) {
    setElegidos((actual) => {
      const nuevo = new Set(actual);
      for (const id of ids) {
        if (elegido) nuevo.add(id);
        else nuevo.delete(id);
      }
      return nuevo;
    });
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const datos: MenuInput = {
      nombre,
      descripcion: descripcion || null,
      vigenciaDesde: desde,
      vigenciaHasta: hasta || null,
      platoIds: [...elegidos],
    };
    const respuesta = menu
      ? await enviar(`/menus/${menu.id}`, 'PUT', datos)
      : await enviar('/menus', 'POST', datos);
    if (respuesta) onGuardado();
  }

  const filtro = sinAcentos(busqueda.trim());
  const grupos = porCategoria(platos)
    .map(([categoria, delGrupo]) => ({
      categoria,
      delGrupo,
      visibles: delGrupo.filter(
        (p) =>
          (!filtro || sinAcentos(p.nombre).includes(filtro)) &&
          (!soloElegidos || elegidos.has(p.id)),
      ),
    }))
    .filter((g) => g.visibles.length > 0);
  const resumen = platosElegidos(elegidos.size);

  return (
    <Modal
      lateral
      titulo={menu ? `Editar ${menu.nombre}` : 'Nuevo menú'}
      onCerrar={onCerrar}
      pie={
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <span className="text-center text-[13px] leading-[19.5px] text-meta sm:text-left">
            {resumen}
          </span>
          <div className="flex gap-2">
            <Boton variante="secundario" onClick={onCerrar} className="hidden sm:inline-flex">
              Cancelar
            </Boton>
            <Boton
              type="submit"
              form={idFormulario}
              disabled={enviando}
              className="min-h-12 w-full text-base font-semibold sm:min-h-9 sm:w-auto sm:text-sm"
            >
              {enviando ? 'Guardando…' : menu ? 'Guardar cambios' : 'Crear menú'}
            </Boton>
          </div>
        </div>
      }
    >
      <form id={idFormulario} onSubmit={onSubmit} className="flex flex-col gap-6">
        <div className="flex flex-col gap-4">
          <Campo etiqueta="Nombre">
            <input
              required
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              className={claseInput}
            />
          </Campo>
          <Campo etiqueta="Descripción">
            <textarea
              rows={2}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              className={`${claseInput} py-2`}
            />
          </Campo>
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <Campo etiqueta="Vigente desde">
              <input
                type="date"
                required
                value={desde}
                onChange={(e) => setDesde(e.target.value)}
                className={`${claseInput} min-w-0`}
              />
            </Campo>
            <Campo etiqueta="Hasta" ayuda="Vacío: sin fecha de fin">
              <input
                type="date"
                min={desde}
                value={hasta}
                onChange={(e) => setHasta(e.target.value)}
                className={`${claseInput} min-w-0`}
              />
            </Campo>
          </div>
        </div>

        <section aria-labelledby={`${idFormulario}-platos`} className="flex flex-col gap-4">
          {/* En el celular, la búsqueda queda fija arriba mientras se recorre la lista. */}
          <div className="sticky -top-4 z-10 -mx-4 flex flex-col gap-2 border-b border-line bg-surface px-4 pb-3 pt-2 sm:static sm:mx-0 sm:gap-3 sm:border-0 sm:p-0">
            <div className="flex items-baseline justify-between gap-3">
              <h3
                id={`${idFormulario}-platos`}
                className="text-base font-semibold leading-7 text-ink"
              >
                Platos
              </h3>
              <span className="hidden text-[13px] leading-[19.5px] text-meta sm:inline">
                {resumen}
              </span>
            </div>
            {platos.length > 0 && (
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                <div className="relative sm:flex-[1_1_240px]">
                  <Search
                    aria-hidden
                    className="pointer-events-none absolute left-3 top-1/2 size-4.5 -translate-y-1/2 text-meta sm:size-4"
                  />
                  <input
                    type="search"
                    aria-label="Buscar plato"
                    placeholder="Buscar plato"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    className={`${claseInput} pl-9.5 sm:pl-9`}
                  />
                </div>
                <Interruptor activo={soloElegidos} onCambiar={setSoloElegidos}>
                  Solo elegidos
                </Interruptor>
              </div>
            )}
          </div>

          {platos.length === 0 ? (
            <p className="rounded-panel border border-line p-4 text-[15px] leading-[22px] text-meta">
              Primero cargá platos en la sección Platos.
            </p>
          ) : grupos.length === 0 ? (
            <p className="rounded-panel border border-line p-4 text-[15px] leading-[22px] text-meta">
              {soloElegidos && !filtro
                ? 'Todavía no elegiste platos.'
                : 'Ningún plato coincide con la búsqueda.'}
            </p>
          ) : (
            grupos.map(({ categoria, delGrupo, visibles }) => {
              const elegidosDelGrupo = delGrupo.filter((p) => elegidos.has(p.id)).length;
              // Con búsqueda o filtro, "Elegir todos" actúa solo sobre lo que se ve.
              const todosVisiblesElegidos = visibles.every((p) => elegidos.has(p.id));
              return (
                <div key={categoria} className="flex flex-col">
                  <div className="flex items-center justify-between gap-3 border-b border-line sm:pb-1">
                    <div className="flex items-baseline gap-2">
                      <h4 className="text-[13px] font-semibold uppercase leading-[19.5px] tracking-[0.04em] text-ink">
                        {categoria}
                      </h4>
                      <span className="text-xs text-meta">
                        {elegidosDelGrupo} de {delGrupo.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        alternar(
                          visibles.map((p) => p.id),
                          !todosVisiblesElegidos,
                        )
                      }
                      className="min-h-11 rounded-control pl-2 pr-1 text-[15px] font-semibold text-accent hover:text-accent-hover sm:min-h-9 sm:px-2 sm:text-sm"
                    >
                      {todosVisiblesElegidos ? 'Quitar todos' : 'Elegir todos'}
                    </button>
                  </div>
                  {visibles.map((p) => (
                    <FilaPlato
                      key={p.id}
                      plato={p}
                      elegido={elegidos.has(p.id)}
                      onCambiar={(v) => alternar([p.id], v)}
                    />
                  ))}
                </div>
              );
            })
          )}
        </section>

        <Aviso>{error}</Aviso>
      </form>
    </Modal>
  );
}
