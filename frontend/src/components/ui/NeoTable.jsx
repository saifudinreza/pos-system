// NeoTable, tabel data. Di HP tiap baris jadi kartu (label di kiri, nilai di
// kanan) supaya tidak perlu menggeser tabel ke samping; mulai md tabel biasa.

import { Fragment } from "react";

/**
 * NeoTable, tabel data generik dengan header, loading & empty state.
 *
 * Props:
 *   columns   : [{ key, label, width?, render?(value, row) }]
 *               - render opsional: untuk cell kustom (badge, tombol, dsb.)
 *               - kolom pertama jadi judul kartu di HP; label "Aksi" jadi baris bawah
 *   data      : array baris; dipastikan array via Array.isArray (anti crash)
 *   isLoading : true → baris kerangka (skeleton)
 *   emptyText : teks saat data kosong (default: "Tidak ada data")
 */
export default function NeoTable({ columns, data, isLoading, emptyText = "Tidak ada data" }) {
  // Guard: kalau data bukan array (undefined/null dari API), jadikan [] dulu
  const rows = Array.isArray(data) ? data : [];
  const cell = (col, row) => (col.render ? col.render(row[col.key], row) : (row[col.key] ?? "-"));
  const isAction = (col) => col.label === "Aksi";
  // Kolom aksi menempel di kanan supaya tetap terlihat saat tabel digeser
  const stickyRight = "sticky right-0 bg-white shadow-[-8px_0_8px_-8px_rgb(var(--ink-rgb)/0.3)]";
  const [head, ...rest] = columns;

  return (
    <>
    {/* ── HP: kartu ── */}
    <div className="md:hidden space-y-3" aria-busy={isLoading || undefined}>
      {isLoading ? (
        Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="rounded-neo-lg border-2 border-brand-black bg-white p-4 space-y-3">
            <div className="skeleton h-5 w-1/2" />
            <div className="skeleton h-4 w-full" />
            <div className="skeleton h-4 w-2/3" />
          </div>
        ))
      ) : rows.length === 0 ? (
        <p className="rounded-neo-lg border-2 border-brand-black bg-white text-center py-12 px-4 text-brand-muted font-medium">{emptyText}</p>
      ) : rows.map((row, i) => (
        <article key={row.id ?? i} className="rounded-neo-lg border-2 border-brand-black bg-white p-4 text-sm">
          <div className="pb-3">{cell(head, row)}</div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 items-center border-t border-brand-black/60 pt-3">
            {rest.filter((c) => !isAction(c)).map((col) => (
              <Fragment key={col.key}>
                <dt className="text-brand-muted">{col.label}</dt>
                <dd className="justify-self-end text-right min-w-0 break-words">{cell(col, row)}</dd>
              </Fragment>
            ))}
          </dl>
          {rest.filter(isAction).map((col) => (
            <div key={col.key} className="mt-3 pt-3 border-t border-brand-black/60 [&>div]:flex-wrap [&_button]:min-h-[44px]">{cell(col, row)}</div>
          ))}
        </article>
      ))}
    </div>

    {/* ── md+: tabel ── */}
    <div className="hidden md:block border-2 border-brand-black rounded-neo-lg overflow-hidden bg-white">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          {/* Header tabel */}
          <thead>
            <tr className="bg-brand-sand/60 text-brand-muted">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`px-4 py-3 text-left font-semibold text-[13px] whitespace-nowrap ${
                    isAction(col) ? `${stickyRight} bg-gradient-to-r from-brand-sand/60 to-brand-sand/60` : ""
                  }`}
                  style={{ width: col.width }}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {isLoading ? (
              Array.from({ length: 6 }, (_, i) => (
                <tr key={i} className="border-b border-brand-black/60 last:border-0">
                  {columns.map((col) => (
                    <td key={col.key} className="px-4 py-4"><div className="skeleton h-4 w-full max-w-[140px]" /></td>
                  ))}
                </tr>
              ))
            ) : rows.length === 0 ? (
              // Empty state
              <tr>
                <td colSpan={columns.length} className="text-center py-12 text-brand-muted font-medium">
                  {emptyText}
                </td>
              </tr>
            ) : (
              // Data rows
              rows.map((row, i) => (
                <tr
                  key={row.id ?? i}
                  className="border-b border-brand-black/60 last:border-0 hover:bg-brand-cream/60 transition-colors"
                >
                  {columns.map((col) => (
                    <td key={col.key} className={`px-4 py-3 text-brand-black/80 ${isAction(col) ? stickyRight : ""}`}>
                      {/* Cell kustom via render(value, row); tanpa render → value mentah, fallback "-" */}
                      {cell(col, row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
    </>
  );
}
