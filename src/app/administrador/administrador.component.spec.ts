import { HttpClientTestingModule } from '@angular/common/http/testing';
import { AngularFireAuth } from '@angular/fire/compat/auth';
import { of } from 'rxjs';
import { AppModule } from '../app.module';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';

import { ApiService } from '../services/api.service';
import { AdministradorComponent } from './administrador.component';

describe('AdministradorComponent', () => {
  let component: AdministradorComponent;
  let fixture: ComponentFixture<AdministradorComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule, HttpClientTestingModule],
      providers: [{ provide: AngularFireAuth, useValue: { authState: of(null), currentUser: Promise.resolve(null) } }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(AdministradorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('sends a composed email with the automatic greeting disabled', fakeAsync(() => {
    const usuario = { id: 7, firebase_uid: 'ana', email: 'ana@example.com', display_name: 'Ana', estadoUser: 'activo' };
    component.appUsers = [usuario];
    component.loadingAppUsers = false;
    component.mailTipo = 'personalizado';
    component.mailAsunto = 'Seguimiento';
    component.mailMensaje = 'Te comparto el informe.';
    spyOn(component, 'loadSubscriptionHistory');
    spyOn(window, 'confirm').and.returnValue(true);
    const enviar = spyOn(TestBed.inject(ApiService), 'sendAdminUserEmail')
      .and.returnValue(of({ ok: true, message: 'Correo aceptado', destinatario: usuario.email }));

    component.toggleAppUserDetails(usuario.id);
    fixture.detectChanges();
    tick();
    const incluirSaludo: HTMLInputElement = fixture.nativeElement.querySelector('.admin-email-panel input[type="checkbox"]');
    expect(incluirSaludo.checked).toBeTrue();
    incluirSaludo.click();
    fixture.nativeElement.querySelector('.admin-email-panel .form-actions button').click();

    expect(enviar).toHaveBeenCalledWith(usuario.id, {
      tipo: 'personalizado', asunto: 'Seguimiento', mensaje: 'Te comparto el informe.', incluir_saludo: false
    });
  }));
});
