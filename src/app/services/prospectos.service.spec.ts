import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../environments/environment';
import { ProspectoFormulario, ProspectosService } from './prospectos.service';

describe('ProspectosService', () => {
  let service: ProspectosService;
  let http: HttpTestingController;
  const url = `${environment.apiUrl}/admin/prospectos`;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(ProspectosService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('uses the expected list endpoint and parameters', () => {
    service.listar('  Ana  ', 'nuevo', 2, 25, 'pendiente').subscribe();

    const request = http.expectOne(req => req.method === 'GET' && req.url === url);
    expect(request.request.params.get('buscar')).toBe('Ana');
    expect(request.request.params.get('estado')).toBe('nuevo');
    expect(request.request.params.get('pagina')).toBe('2');
    expect(request.request.params.get('limite')).toBe('25');
    expect(request.request.params.get('correo')).toBe('pendiente');
    request.flush({ ok: true, prospectos: [], total: 0 });
  });

  it('uses the expected endpoints for creation, editing and email', () => {
    const form: ProspectoFormulario = {
      nombre: 'Ana', email: 'ana@example.com', organizacion: '', cargo: '', telefono: '',
      origen: '', estado: 'nuevo', notas: '', no_contactar: false
    };

    service.crear(form).subscribe();
    const create = http.expectOne({ method: 'POST', url });
    expect(create.request.body).toEqual(form);
    create.flush({ ok: true });

    service.editar(1, form).subscribe();
    http.expectOne({ method: 'PATCH', url: `${url}/1` }).flush({ ok: true });

    service.enviarCorreo(1, { tipo: 'presentacion' }).subscribe();
    http.expectOne({ method: 'POST', url: `${url}/1/enviar-correo` }).flush({ ok: true });
  });

  it('uploads the file as multipart for review and persistence', () => {
    const archivo = new File(['correo\nana@example.com'], 'contactos.csv');
    for (const confirmar of [false, true]) {
      service.importar(archivo, confirmar).subscribe();
      const request = http.expectOne({ method: 'POST', url: `${url}/importar` });
      const form: FormData = request.request.body;
      expect(form.get('archivo')).toEqual(archivo);
      expect(form.get('confirmar')).toBe(String(confirmar));
      expect(request.request.headers.has('Content-Type')).toBeFalse();
      request.flush({ ok: true });
    }
  });

  it('requests the personalized preview and registers a reviewed delivery', () => {
    service.vistaCorreo({ tipo: 'presentacion' }, 7).subscribe();
    const preview = http.expectOne({ method: 'POST', url: `${url}/correo/vista-previa` });
    expect(preview.request.body).toEqual({ tipo: 'presentacion', prospecto_id: 7 });
    preview.flush({ ok: true });

    service.verificarEnvio(7, true).subscribe();
    const verification = http.expectOne({ method: 'POST', url: `${url}/7/verificar-envio` });
    expect(verification.request.body).toEqual({ enviado: true });
    verification.flush({ ok: true });
  });
});
