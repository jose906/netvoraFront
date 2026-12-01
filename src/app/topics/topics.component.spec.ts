import { HttpClientTestingModule } from '@angular/common/http/testing';
import { AngularFireAuth } from '@angular/fire/compat/auth';
import { of } from 'rxjs';
import { AppModule } from '../app.module';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { ApiService } from '../services/api.service';

import { TopicsComponent } from './topics.component';

describe('TopicsComponent', () => {
  let component: TopicsComponent;
  let fixture: ComponentFixture<TopicsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule, HttpClientTestingModule],
      providers: [{ provide: AngularFireAuth, useValue: { authState: of(null), currentUser: Promise.resolve(null) } }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(TopicsComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('reuses the topic summary for the default media and respects an explicit media selection', () => {
    const api = TestBed.inject(ApiService);
    const route = TestBed.inject(ActivatedRoute);
    route.snapshot.queryParams = { fecha: '2026-11-26', medios: '19' };
    component.topicId = 42;
    spyOn(api, 'getUsers2').and.returnValue(of([{ idTweetUser: '19', TweetUser: 'Medio', nameUser: 'Medio', tipeUser: 'Medio' }]));
    spyOn(api, 'getTopic').and.returnValue(of([]));
    fixture.detectChanges();

    const period = { start_date: '2026-11-26', end_date: '2026-11-26' };
    expect(component.summaryScope).toEqual({ type: 'TOPIC', ...period, topic_id: 42 });

    component.useSelectedMediaForSummary();
    component.filtrar();

    expect(component.summaryScope).toEqual({
      type: 'CUSTOM', filters: { ...period, topic_ids: [42], media: [19], search: undefined }
    });
  });
});
