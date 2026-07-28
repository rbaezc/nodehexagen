/**
 * Domain-level pagination contract shared by every generated repository port (written once at
 * init, not per-resource, since it never varies by resource/ORM/framework).
 */
export const paginationTypesContent = `export interface PaginationParams {
  page?: number;
  pageSize?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
`;

/**
 * HTTP-layer helper: turns raw query-string values into clamped, safe pagination params. Written
 * once at init and reused by every generated controller's .list() method (parallel to the
 * existing one-time-generated asyncHandler.ts for Express).
 */
export const parsePaginationContent = `export interface RawPaginationQuery {
  page?: unknown;
  pageSize?: unknown;
}

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

export function parsePagination(query: RawPaginationQuery): { page: number; pageSize: number } {
  const rawPage = Number(query.page);
  const rawPageSize = Number(query.pageSize);

  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
  const pageSize =
    Number.isFinite(rawPageSize) && rawPageSize > 0
      ? Math.min(Math.floor(rawPageSize), MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE;

  return { page, pageSize };
}
`;
