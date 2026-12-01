import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { AngularFireAuth } from '@angular/fire/compat/auth';
import { of } from 'rxjs';
import { AppModule } from '../app.module';
import { ComponentFixture, fakeAsync, flushMicrotasks, TestBed } from '@angular/core/testing';
import { environment } from '../../environments/environment';

import { PrincipalComponent } from './principal.component';

describe('PrincipalComponent', () => {
  let component: PrincipalComponent;
  let fixture: ComponentFixture<PrincipalComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule, HttpClientTestingModule],
      providers: [{ provide: AngularFireAuth, useValue: { authState: of(null), currentUser: Promise.resolve(null) } }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(PrincipalComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('looks up the general summary for the day selected in the activity panel', fakeAsync(() => {
    const http = TestBed.inject(HttpTestingController);
    const api = environment.apiUrl;
    fixture.detectChanges();
    flushMicrotasks();
    http.expectOne(`${api}/users2`).flush([{ idTweetUser: '19', TweetUser: 'Medio' }]);
    http.expectOne(`${api}/api/radar/overview`).flush({ watches: 0, pending: 0 });
    flushMicrotasks();
    http.expectOne(`${api}/main_dashboard`).flush({
      daily: { fecha: '2026-11-27' },
      activity: [
        { fecha: '2026-11-26', total: 2, parcial: false, temas: [] },
        { fecha: '2026-11-27', total: 3, parcial: true, temas: [] }
      ]
    });
    fixture.detectChanges();
    flushMicrotasks();

    const latest = http.expectOne({ method: 'POST', url: `${api}/summaries` });
    expect(latest.request.body).toEqual({ type: 'GENERAL', start_date: '2026-11-27', end_date: '2026-11-27', generate: false });
    fixture.nativeElement.querySelector('.activity-day').click();
    fixture.detectChanges();
    flushMicrotasks();

    expect(latest.cancelled).toBeTrue();
    const selected = http.expectOne({ method: 'POST', url: `${api}/summaries` });
    expect(selected.request.body).toEqual({ type: 'GENERAL', start_date: '2026-11-26', end_date: '2026-11-26', generate: false });
    selected.flush({ ok: true, summary: 'Panorama del día seleccionado.' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-ai-summary').textContent).toContain('Panorama del día seleccionado.');
    http.verify();
  }));
});
