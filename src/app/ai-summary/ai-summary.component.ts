import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { ArticleSummary, ConsolidatedSummary, SummariesService, SummarySource } from '../services/summaries.service';
import type { SummaryScope } from './summary-scope';

const headings = {
  GENERAL: 'Panorama del periodo',
  CATEGORY: 'Resumen de la categoría',
  TOPIC: 'Resumen del acontecimiento',
  CUSTOM: 'Resumen de los resultados'
};

const summaryErrors: Record<string, string> = {
  BUSY: 'Ya hay una generación en curso para esta selección. Intenta de nuevo en unos momentos.',
  NO_SOURCES: 'No hay fuentes suficientes para generar el resumen de esta selección.',
  TOPIC_NOT_FOUND: 'El tópico seleccionado no está disponible para el servicio de resúmenes.',
  SUMMARY_SERVICE_TIMEOUT: 'La generación tardó más de lo esperado. Intenta de nuevo en unos momentos.',
  SUMMARY_SERVICE_UNAVAILABLE: 'El servicio de resúmenes no está disponible en este momento.',
  GEMINI_QUOTA: 'El servicio de resúmenes alcanzó su límite de uso. Intenta de nuevo más tarde.',
  GEMINI_BILLING: 'El servicio de resúmenes no está habilitado. Contacta al administrador.',
  GEMINI_CONFIGURATION: 'El servicio de resúmenes no está configurado correctamente. Contacta al administrador.',
  EXECUTION_LIMIT: 'La generación tardó más de lo esperado. Intenta de nuevo en unos momentos.',
  SUMMARY_SERVICE_ERROR: 'No se pudo generar el resumen en este momento. Intenta de nuevo más tarde.',
  TWEET_NOT_FOUND: 'La publicación ya no está disponible.'
};

const articleUnavailable: Record<string, string> = {
  ROBOTS_DISALLOWED: 'El sitio no permite la lectura automática de esta noticia.',
  ROBOTS_UNAVAILABLE: 'El sitio no permite la lectura automática de esta noticia.',
  ROBOTS_DELAY_EXCEEDS_BUDGET: 'El sitio no permite la lectura automática de esta noticia.',
  PAGE_BLOCKED: 'La noticia está protegida (muro de pago o bloqueo) y no se puede resumir.',
  NOT_HTML: 'El enlace no apunta a una noticia en formato web.',
  INSUFFICIENT_CONTENT: 'La página no tiene texto suficiente para resumir.'
};

@Component({
  selector: 'app-ai-summary',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './ai-summary.component.html',
  styleUrl: './ai-summary.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AiSummaryComponent implements OnChanges, OnDestroy {
  @Input() scope?: SummaryScope;
  @Input() tweetid?: string | number | null;
  /** Genera el resumen automáticamente si aún no existe (solo alcances CATEGORY y TOPIC). */
  @Input() autoGenerate = false;

  state: 'idle' | 'reading' | 'missing' | 'generating' | 'ready' | 'readError' | 'generationError' = 'idle';
  summary?: ConsolidatedSummary;
  articles: ArticleSummary[] = [];
  sources: SummarySource[] = [];
  articleOpen = false;
  error = '';

  private request?: Subscription;
  private requestKey?: string;

  constructor(private summaries: SummariesService, private cdr: ChangeDetectorRef) {}

  get query() {
    return this.scope && 'type' in this.scope ? this.scope : undefined;
  }

  get heading(): string {
    return headings[this.query?.type ?? 'CUSTOM'];
  }

  get period() {
    return this.query?.type === 'CUSTOM' ? this.query.filters : this.query;
  }

  get unavailable(): string | undefined {
    return this.scope && 'unavailable' in this.scope ? this.scope.unavailable : undefined;
  }

  ngOnChanges(): void {
    const key = this.tweetid ? `article:${this.tweetid}` : JSON.stringify(this.scope);
    if (key === this.requestKey) return;
    this.requestKey = key;
    this.request?.unsubscribe();
    this.state = 'idle';
    this.summary = undefined;
    this.articles = [];
    this.sources = [];
    this.articleOpen = false;
    this.error = '';

    if (!this.tweetid && this.query) this.loadSummary(false);
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  loadSummary(generate: boolean): void {
    const query = this.query;
    if (!query || this.state === 'reading' || this.state === 'generating') return;
    if (generate && this.state !== 'missing' && this.state !== 'generationError') return;

    this.state = generate ? 'generating' : 'reading';
    this.error = '';
    this.request = this.summaries.getSummary({ ...query, generate }).subscribe({
      next: summary => {
        if (!summary.ok) {
          // El backend responde 200 con ok=false cuando aún no hay un resumen guardado.
          this.state = generate ? 'generationError' : 'missing';
          if (generate) this.error = 'No se pudo generar el resumen.';
          this.cdr.markForCheck();
          if (!generate && this.shouldAutoGenerate(query)) this.loadSummary(true);
          return;
        }
        this.summary = summary;
        this.sources = this.originalSources(summary.sources ?? []);
        this.state = 'ready';
        this.cdr.markForCheck();
      },
      error: (response: HttpErrorResponse) => {
        const code = response.error?.detail ?? response.error?.error;
        if (!generate && response.status === 404 && code === 'SUMMARY_NOT_FOUND') {
          this.state = 'missing';
          if (this.shouldAutoGenerate(query)) {
            this.cdr.markForCheck();
            this.loadSummary(true);
            return;
          }
        } else {
          this.state = generate ? 'generationError' : 'readError';
          this.error = generate ? 'No se pudo generar el resumen.' : 'No se pudo consultar el resumen.';
          if (typeof code === 'string' && Object.hasOwn(summaryErrors, code)) {
            this.error = summaryErrors[code];
          } else if (response.status === 400 && typeof code === 'string') {
            this.error = code;
          }
        }
        this.cdr.markForCheck();
      }
    });
  }

  toggleArticles(): void {
    this.articleOpen = !this.articleOpen;
    if (this.articleOpen && this.state === 'idle') this.loadArticles();
  }

  /** Pide los resúmenes y, si falta alguno, el backend lo genera en el momento. */
  loadArticles(): void {
    if (!this.tweetid || this.state === 'reading' || this.state === 'generating') return;
    this.state = 'generating';
    this.error = '';
    this.request = this.summaries.getArticleSummaries(this.tweetid, true).subscribe({
      next: response => {
        this.articles = response.articles;
        this.state = 'ready';
        const code = response.generation_error;
        if (code && this.articles.some(article => article.state !== 'READY')) {
          this.error = summaryErrors[code] ?? 'No se pudo generar el resumen de la noticia.';
        }
        this.cdr.markForCheck();
      },
      error: (response: HttpErrorResponse) => {
        const code = response.error?.error;
        this.state = 'readError';
        this.error = (typeof code === 'string' && summaryErrors[code]) ||
          'No se pudieron consultar los resúmenes de las noticias.';
        this.cdr.markForCheck();
      }
    });
  }

  articleNote(article: ArticleSummary): string {
    if (article.state === 'UNAVAILABLE') {
      return articleUnavailable[article.unavailable_reason ?? ''] ?? 'No se pudo obtener el contenido de esta noticia.';
    }
    return 'El resumen de esta noticia aún se está preparando. Intenta de nuevo en unos momentos.';
  }

  get hasPendingArticles(): boolean {
    return this.state === 'ready' && this.articles.some(article => article.state === 'PENDING');
  }

  private shouldAutoGenerate(query: NonNullable<AiSummaryComponent['query']>): boolean {
    // Solo los alcances estables: una búsqueda o selección personalizada generaría un resumen por cada cambio.
    return this.autoGenerate && (query.type === 'CATEGORY' || query.type === 'TOPIC') && this.query === query;
  }

  isWebUrl(url?: string | null): boolean {
    return !!url && /^https?:\/\//i.test(url);
  }

  private originalSources(sources: SummarySource[]): SummarySource[] {
    const unique = new Map<string, SummarySource>();
    const add = (source: SummarySource): void => {
      if (source.sources?.length) {
        source.sources.forEach(add);
      } else if (source.title || source.medium || this.isWebUrl(source.url)) {
        unique.set(source.id, source);
      }
    };
    sources.forEach(add);
    return [...unique.values()];
  }
}
