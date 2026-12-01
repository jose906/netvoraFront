import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { environment } from '../../environments/environment';
import { AiSummaryComponent } from './ai-summary.component';
import { customSummaryScope, publicationSummaryPeriod, SummaryScope } from './summary-scope';

describe('AiSummaryComponent', () => {
  const url = `${environment.apiUrl}/summaries`;
  const period = { start_date: '2026-11-26', end_date: '2026-11-27' };
  const general: SummaryScope = { type: 'GENERAL', ...period };
  const tweetid = '2000123456789012345';
  let fixture: ComponentFixture<AiSummaryComponent>;
  let http: HttpTestingController;
  let view: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [AiSummaryComponent, HttpClientTestingModule] });
    fixture = TestBed.createComponent(AiSummaryComponent);
    http = TestBed.inject(HttpTestingController);
    view = fixture.nativeElement;
  });

  afterEach(() => http.verify());

  function showScope(scope: SummaryScope): void {
    fixture.componentRef.setInput('scope', scope);
    fixture.detectChanges();
  }

  function readSummary() {
    return http.expectOne({ method: 'POST', url });
  }

  function noSavedSummary(): void {
    readSummary().flush({ ok: false, error: 'SUMMARY_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
  }

  it('renders the stored summary and available detail from the backend response', () => {
    showScope(general);
    const lookup = readSummary();
    expect(lookup.request.body).toEqual({ ...general, generate: false });
    lookup.flush({
      ok: true, title: 'Panorama nacional', summary: 'Comenzó el debate.',
      key_points: [{ text: 'Se abrió la sesión.' }],
      main_narratives: [{ name: 'Debate', description: 'Se discutió el proyecto.' }],
      timeline: [{ date: '2026-11-26', event: 'Comenzó la sesión.' }],
      sources: [{ id: 'summary:1', sources: [{ id: 'article:5', title: 'La sesión', url: 'https://example.com/sesion' }] }],
      generated_at: '2026-11-27T02:03:00+00:00', selection_limited: true
    });
    fixture.detectChanges();

    expect(view.textContent).toContain('Comenzó el debate.');
    expect(view.textContent).toContain('selección de las fuentes disponibles');
    expect(view.textContent).toContain('26/11/2026, 22:03');
    const detail = view.querySelector('details')!;
    expect(detail.open).toBeFalse();
    detail.querySelector('summary')!.click();
    expect(detail.open).toBeTrue();
    expect(detail.textContent).toContain('Se abrió la sesión.');
    expect(detail.textContent).toContain('Se discutió el proyecto.');
    expect(detail.textContent).toContain('Comenzó la sesión.');
    expect(detail.querySelector('a')?.getAttribute('href')).toBe('https://example.com/sesion');
    expect(view.querySelector('.nv-summary-generate')).toBeNull();
  });

  it('generates only on request and prevents duplicate requests during generation', () => {
    showScope(general);
    noSavedSummary();
    const button = view.querySelector<HTMLButtonElement>('.nv-summary-generate')!;
    button.click();
    button.click();
    fixture.detectChanges();

    expect(button.disabled).toBeTrue();
    expect(button.textContent).toContain('Generando resumen');
    const generation = readSummary();
    expect(generation.request.body).toEqual({ ...general, generate: true });
    generation.flush({ ok: true, summary: 'Resumen disponible.' });
    fixture.detectChanges();
    expect(view.textContent).toContain('Resumen disponible.');
    expect(view.querySelector('details')).toBeNull();
    expect(view.querySelector('.nv-summary-generate')).toBeNull();
  });

  it('queries only the applied selection and discards pending responses to older filters', () => {
    showScope(general);
    const oldLookup = readSummary();
    const custom = customSummaryScope({ ...period, media: ['19', '24'], topic_ids: [42], search: 'transporte' });
    showScope(custom);
    expect(oldLookup.cancelled).toBeTrue();
    const lookup = readSummary();
    expect(lookup.request.body).toEqual({
      type: 'CUSTOM', filters: { ...period, media: [19, 24], topic_ids: [42], search: 'transporte' }, generate: false
    });
    lookup.flush({ ok: true, summary: 'Resultado filtrado.' });
    fixture.detectChanges();
    expect(view.textContent).toContain('Resumen de los resultados');
    expect(view.textContent).toContain('Resultado filtrado.');

    showScope({ type: 'TOPIC', topic_id: 42 });
    const topic = readSummary();
    expect(topic.request.body).toEqual({ type: 'TOPIC', topic_id: 42, generate: false });
    expect(view.textContent).not.toContain('Resultado filtrado.');
    topic.flush({ ok: true, summary: 'Resumen del tópico.' });
  });

  it('shows a limitation or HTTP error and leaves generation available only for a missing summary', () => {
    const limited = customSummaryScope({ ...period, media: Array.from({ length: 21 }, (_, i) => String(i + 1)) });
    showScope(limited);
    expect(view.textContent).toContain('hasta 20 cuentas');
    http.expectNone(url);

    const category = { type: 'CATEGORY' as const, category: 'Politica', ...publicationSummaryPeriod('2026-11-26') };
    showScope(category);
    const lookup = readSummary();
    expect(lookup.request.body).toEqual({ type: 'CATEGORY', category: 'Politica',
      start_date: '2026-11-26', end_date: '2026-11-26', generate: false });
    lookup.flush({ ok: false, error: 'TOPIC_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    expect(view.querySelector('[role="alert"]')?.textContent).toContain('no está disponible');
    expect(view.querySelector('.nv-summary-generate')).toBeNull();

    view.querySelector('button')!.click();
    noSavedSummary();
    view.querySelector('button')!.click();
    readSummary().flush({ ok: false, error: 'BUSY' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect(view.querySelector('[role="alert"]')?.textContent).toContain('generación en curso');
    http.expectNone(url);
  });

  it('treats a 200 response with SUMMARY_NOT_FOUND as a missing summary', () => {
    showScope(general);
    readSummary().flush({ ok: false, error: 'SUMMARY_NOT_FOUND' });
    fixture.detectChanges();
    expect(view.textContent).toContain('Aún no hay un resumen');
    expect(view.querySelector('[role="alert"]')).toBeNull();

    view.querySelector<HTMLButtonElement>('.nv-summary-generate')!.click();
    const generation = readSummary();
    expect(generation.request.body).toEqual({ ...general, generate: true });
    generation.flush({ ok: true, summary: 'Resumen disponible.' });
    fixture.detectChanges();
    expect(view.textContent).toContain('Resumen disponible.');
  });

  it('shows the specific cause of a 503 from the summary service', () => {
    showScope(general);
    noSavedSummary();
    view.querySelector<HTMLButtonElement>('.nv-summary-generate')!.click();
    readSummary().flush(
      { ok: false, error: 'SUMMARY_SERVICE_UNAVAILABLE', detail: 'GEMINI_CONFIGURATION' },
      { status: 503, statusText: 'Service Unavailable' }
    );
    fixture.detectChanges();
    expect(view.querySelector('[role="alert"]')?.textContent).toContain('no está configurado correctamente');

    view.querySelector<HTMLButtonElement>('.nv-summary-generate')!.click();
    readSummary().flush(
      { ok: false, error: 'SUMMARY_SERVICE_UNAVAILABLE' }, { status: 503, statusText: 'Service Unavailable' }
    );
    fixture.detectChanges();
    expect(view.querySelector('[role="alert"]')?.textContent).toContain('no está disponible en este momento');
  });

  it('reads all associated articles only when opened and preserves the publication ID', () => {
    fixture.componentRef.setInput('tweetid', tweetid);
    fixture.detectChanges();
    http.expectNone(`${url}/article`);

    const button = view.querySelector('button')!;
    button.click();
    button.click();
    button.click();
    const request = http.expectOne({ method: 'POST', url: `${url}/article` });
    expect(request.request.body).toEqual({ tweetid, generate: true });
    request.flush({ ok: true, tweetid, articles: [
      { article_id: 1, title: 'Primera noticia', domain: 'example.com', summary: '<b>Texto del artículo</b>',
        key_points: ['Primer punto.'], url: 'https://example.com/noticia' },
      { article_id: 2, title: 'Segunda noticia', summary: null, key_points: [], url: 'javascript:alert(1)' }
    ] });
    fixture.detectChanges();

    expect(view.querySelectorAll('.nv-summary-article').length).toBe(2);
    expect(view.textContent).toContain('<b>Texto del artículo</b>');
    expect(view.textContent).toContain('Primer punto.');
    expect(view.textContent).toContain('aún se está preparando');
    expect(view.querySelectorAll('a').length).toBe(1);
    expect(view.querySelector('a')?.getAttribute('href')).toBe('https://example.com/noticia');
  });

  it('explains why an article cannot be summarized and shows the generation error', () => {
    fixture.componentRef.setInput('tweetid', tweetid);
    fixture.detectChanges();
    view.querySelector('button')!.click();
    http.expectOne({ method: 'POST', url: `${url}/article` }).flush({
      ok: true, tweetid, generated: true, generation_error: 'GEMINI_QUOTA', articles: [
        { article_id: 1, title: 'Bloqueada', summary: null, key_points: [], url: null,
          state: 'UNAVAILABLE', unavailable_reason: 'ROBOTS_DISALLOWED' },
        { article_id: 2, title: 'Pendiente', summary: null, key_points: [], url: null, state: 'PENDING' }
      ]
    });
    fixture.detectChanges();
    expect(view.textContent).toContain('no permite la lectura automática');
    expect(view.querySelector('[role="alert"]')?.textContent).toContain('límite de uso');

    view.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    expect(http.expectOne({ method: 'POST', url: `${url}/article` }).request.body).toEqual({ tweetid, generate: true });
  });

  it('generates a missing CATEGORY or TOPIC summary automatically when autoGenerate is set', () => {
    fixture.componentRef.setInput('autoGenerate', true);
    const topic = { type: 'TOPIC' as const, topic_id: 42 };
    showScope(topic);
    readSummary().flush({ ok: false, error: 'SUMMARY_NOT_FOUND' });
    const generation = readSummary();
    expect(generation.request.body).toEqual({ ...topic, generate: true });
    generation.flush({ ok: true, summary: 'Resumen del tópico.' });
    fixture.detectChanges();
    expect(view.textContent).toContain('Resumen del tópico.');

    showScope(customSummaryScope({ ...period, topic_ids: [42], search: 'transporte' }));
    readSummary().flush({ ok: false, error: 'SUMMARY_NOT_FOUND' });
    http.expectNone(url);
  });
});
