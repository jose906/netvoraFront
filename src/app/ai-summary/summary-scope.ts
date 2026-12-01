import type { CustomSummaryFilters, SummaryPeriod, SummaryQuery } from '../services/summaries.service';

export type SummaryScope = SummaryQuery | { unavailable: string };

export function publicationSummaryPeriod(start?: string, end?: string): Required<SummaryPeriod> {
  // Las publicaciones sin fechas usan el día de Bolivia en el backend.
  const firstDay = start ?? end ?? new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format();
  return { start_date: firstDay, end_date: end ?? firstDay };
}

export function customSummaryScope(
  filters: Omit<CustomSummaryFilters, 'media'> & { media?: string[] }
): SummaryScope {
  const { media, ...otherFilters } = filters;
  const ids = media && [...new Set(media.map(Number))];
  if (ids?.length === 0) {
    return { unavailable: 'Se necesitan cuentas de esta vista para resumir sus resultados.' };
  }
  if (ids?.some(id => !Number.isInteger(id) || id < 1 || id > 2147483647)) {
    return { unavailable: 'Hay cuentas seleccionadas cuyo identificador está fuera del rango que admite el servicio de resúmenes.' };
  }
  if ((ids?.length ?? 0) > 20 || (filters.topic_ids?.length ?? 0) > 20) {
    return { unavailable: 'El resumen admite hasta 20 cuentas y 20 tópicos. Ajusta la selección para consultar el resumen.' };
  }
  if (filters.search && /[%_\\]/.test(filters.search)) {
    return { unavailable: 'La búsqueda aplicada contiene comodines. El servicio de resúmenes admite búsquedas literales.' };
  }
  return { type: 'CUSTOM', filters: { ...otherFilters, media: ids } };
}
