import type { ReactNode } from "react";
import { Icons } from "./Icons";

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export default function PaginationFooter({
  startNum,
  endNum,
  total,
  pageSize,
  setPageSize,
  page,
  totalPages,
  setPage,
  disabled = false,
}: {
  startNum: number;
  endNum: number;
  total: number;
  pageSize: number;
  setPageSize: (n: number) => void;
  page: number;
  totalPages: number;
  setPage: (n: number) => void;
  disabled?: boolean;
}) {
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-t border-slate-100 dark:border-white/[0.06] bg-neutral-50/40 dark:bg-white/[0.02] text-xs text-slate-500 dark:text-slate-400">
      <div className="flex items-center gap-3">
        <span>
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            {startNum}–{endNum}
          </span>{" "}
          of <span className="font-semibold text-slate-700 dark:text-slate-300">{total}</span>
        </span>
        <span className="text-slate-300 dark:text-slate-600">·</span>
        <label className="flex items-center gap-1.5">
          <span>Rows</span>
          <select
            value={pageSize}
            disabled={disabled}
            onChange={(e) => setPageSize(parseInt(e.target.value))}
            className="rounded-md border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-white/[0.04] px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500/30 dark:focus:ring-teal-500/40 focus:border-teal-400 dark:focus:border-teal-500/50"
          >
            {PAGE_SIZE_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center gap-1">
        <PageBtn onClick={() => setPage(1)} disabled={disabled || page === 1} title="First page">
          <Icons.ChevronLeft className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
          <Icons.ChevronLeft className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400 -ml-2.5" />
        </PageBtn>
        <PageBtn
          onClick={() => setPage(page - 1)}
          disabled={disabled || page === 1}
          title="Previous page"
        >
          <Icons.ChevronLeft className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
        </PageBtn>
        <span aria-live="polite" className="px-3 font-medium text-slate-700 dark:text-slate-300 tabular-nums">
          {page} / {totalPages}
        </span>
        <PageBtn
          onClick={() => setPage(page + 1)}
          disabled={disabled || page >= totalPages}
          title="Next page"
        >
          <Icons.ChevronRight className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
        </PageBtn>
        <PageBtn
          onClick={() => setPage(totalPages)}
          disabled={disabled || page >= totalPages}
          title="Last page"
        >
          <Icons.ChevronRight className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
          <Icons.ChevronRight className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400 -ml-2.5" />
        </PageBtn>
      </div>
    </nav>
  );
}

function PageBtn({
  children,
  onClick,
  disabled,
  title,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className="inline-flex items-center px-1.5 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.04] rounded-md transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed"
    >
      {children}
    </button>
  );
}
