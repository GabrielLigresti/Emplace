// Día en que la sucursal no abre: se lee como un estado de la grilla, no como un texto suelto.
export function CeldaCerrada() {
  return (
    <div className="flex min-h-16 items-center justify-center rounded-control bg-panel px-2 text-sm font-medium text-meta">
      Cerrado
    </div>
  );
}
