import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { environment } from '../../environments/environment';

export interface SummaryPeriod {
  start_date?: string;
  end_date?: string;
}

export interface CustomSummaryFilters extends SummaryPeriod {
  categories?: string[];
  topic_ids?: number[];
  media?: (string | number)[];
  keywords?: string[];
  search?: string;
}

export type SummaryQuery =
  | ({ type: 'GENERAL' } & Required<SummaryPeriod>)
  | ({ type: 'CATEGORY'; category: string } & Required<SummaryPeriod>)
  | ({ type: 'TOPIC'; topic_id: number } & SummaryPeriod)
  | { type: 'CUSTOM'; filters: CustomSummaryFilters };

export interface SummarySource {
  id: string;
  title?: string | null;
  medium?: string | null;
  url?: string | null;
  sources?: SummarySource[];
}

export interface ConsolidatedSummary {
  ok: true;
  title?: string | null;
  summary: string;
  key_points?: { text: string }[];
  main_narratives?: { name: string; description: string }[];
  timeline?: { date: string; event: string }[];
  sources?: SummarySource[];
  generated_at?: string | null;
  selection_limited?: boolean;
}

export interface SummaryNotFound {
  ok: false;
  error: string;
}

export interface ArticleSummary {
  article_id: number;
  title: string | null;
  domain: string | null;
  url: string | null;
  summary: string | null;
  key_points: string[];
  /** READY: con resumen; PENDING: aún se puede generar; UNAVAILABLE: el contenido no se puede resumir. */
  state?: 'READY' | 'PENDING' | 'UNAVAILABLE';
  unavailable_reason?: string | null;
}

export interface ArticleSummariesResponse {
  ok: true;
  tweetid: string;
  articles: ArticleSummary[];
  generated?: boolean;
  generation_error?: string | null;
}

@Injectable({ providedIn: 'root' })
export class SummariesService {
  private readonly url = `${environment.apiUrl}/summaries`;

  constructor(private http: HttpClient) {}

  getSummary(params: SummaryQuery & { generate: boolean }) {
    return this.http.post<ConsolidatedSummary | SummaryNotFound>(this.url, params);
  }

  /** Con generate=true el backend descarga y resume en el momento las noticias que aún no tienen resumen. */
  getArticleSummaries(tweetid: string | number, generate = false) {
    return this.http.post<ArticleSummariesResponse>(
      `${this.url}/article`, { tweetid: String(tweetid), generate }
    );
  }
}
