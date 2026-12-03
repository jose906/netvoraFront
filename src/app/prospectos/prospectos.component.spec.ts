import { A11yModule } from '@angular/cdk/a11y';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { Subject, of, throwError } from 'rxjs';
import { ImportacionProspectos, ProspectosRespuesta, ProspectosService, VistaCorreoProspectos } from '../services/prospectos.service';
import { ProspectosComponent } from './prospectos.component';

describe('ProspectosComponent', () => {
  const paginaVacia: ProspectosRespuesta = { ok: true, total: 0, pagina: 1, limite: 25, prospectos: [] };

  function crearComponente(servicio: Partial<ProspectosService>) {
    TestBed.configureTestingModule({
      declarations: [ProspectosComponent],
      imports: [FormsModule, MatIconModule, A11yModule],
      providers: [{ provide: ProspectosService, useValue: { listar: () => of(paginaVacia), ...servicio } }]
    });
    const fixture = TestBed.createComponent(ProspectosComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('retains the results of the latest search', () => {
    const inicial = new Subject<ProspectosRespuesta>();
    const ultima = new Subject<ProspectosRespuesta>();
    const listar = jasmine.createSpy('listar').and.returnValues(inicial, ultima);

    const fixture = crearComponente({ listar });
    const componente = fixture.componentInstance;
    componente.buscar = 'Ana';
    componente.filtrar();

    ultima.next({ ok: true, total: 1, pagina: 1, limite: 25, prospectos: [] });
    inicial.next({ ok: true, total: 10, pagina: 1, limite: 25, prospectos: [] });

    expect(listar).toHaveBeenCalledWith('Ana', '', 1, 25, '');
    expect(componente.total).toBe(1);
    expect(componente.cargando).toBeFalse();
  });

  it('only saves an import after reviewing it and presents the result', () => {
    const revision: ImportacionProspectos = {
      total: 2, nuevos: 1, guardados: 0, duplicados: 0, registrados: 0, invalidos: 1,
      muestra: [{ fila: 2, email: 'ana@example.com', nombre: 'Ana', organizacion: 'Ejemplo', cargo: null }],
      omitidas: [{ fila: 3, email: 'inválido', motivo: 'Correo inválido' }]
    };
    const importar = jasmine.createSpy('importar').and.returnValues(of(revision), of({ ...revision, guardados: 1 }));
    const fixture = crearComponente({ importar });
    const componente = fixture.componentInstance;
    componente.abrirImportacion();
    const archivo = new File(['correo\nana@example.com\ninválido'], 'prospectos.csv');
    componente.archivo = archivo;

    componente.importar(true);
    expect(importar).not.toHaveBeenCalled();
    componente.importar(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('ana@example.com');
    expect(fixture.nativeElement.textContent).toContain('Correo inválido');
    componente.importar(true);
    expect(importar.calls.allArgs()).toEqual([[archivo, false], [archivo, true]]);
    expect(componente.resultadoImportacion?.guardados).toBe(1);
  });

  it('uses reviewed recipients across pages and skips contacts already sent concurrently', fakeAsync(() => {
    const vista: VistaCorreoProspectos = {
      borrador: { tipo: 'presentacion', asunto: 'Seguimiento', mensaje: '{{contexto}}', incluir_saludo: true },
      destinatarios: [
        { id: 4, email: 'ana@example.com' }, { id: 42, email: 'luz@example.com' }, { id: 90, email: 'bea@example.com' }
      ],
      muestras: [{ email: 'ana@example.com', asunto: 'Seguimiento', mensaje: 'Hola, Ana:\n\nEjemplo.' }],
      omitidos: 0
    };
    const vistaSinSaludo: VistaCorreoProspectos = {
      ...vista,
      borrador: { ...vista.borrador, incluir_saludo: false },
      muestras: [{ ...vista.muestras[0], mensaje: 'Ejemplo.' }]
    };
    const vistaCorreo = jasmine.createSpy('vistaCorreo').and.returnValues(of(vista), of(vistaSinSaludo));
    const enviarCorreo = jasmine.createSpy('enviarCorreo').and.returnValues(
      of({ ok: true, seguimiento_guardado: true }),
      throwError(() => ({ status: 409, error: { error: 'Este contacto ya recibió un correo' } })),
      of({ ok: true, seguimiento_guardado: true })
    );
    const fixture = crearComponente({ vistaCorreo, enviarCorreo });
    const componente = fixture.componentInstance;
    componente.abrirCorreo();
    fixture.detectChanges();
    tick();
    expect(fixture.nativeElement.querySelector('[aria-label="Vista previa del correo"]').textContent).toContain('Hola, Ana:');
    const incluirSaludo: HTMLInputElement = fixture.nativeElement.querySelector('[role="dialog"] input[type="checkbox"]');
    expect(incluirSaludo.checked).toBeTrue();
    incluirSaludo.click();
    expect(componente.vistaCorreo).toBeNull();
    void componente.enviarCorreo();
    expect(enviarCorreo).not.toHaveBeenCalled();

    componente.revisarCorreo();
    expect(vistaCorreo).toHaveBeenCalledWith(vistaSinSaludo.borrador, undefined);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[aria-label="Vista previa del correo"]').textContent).not.toContain('Hola, Ana:');
    void componente.enviarCorreo();
    tick(1400);
    expect(enviarCorreo.calls.allArgs()).toEqual(vista.destinatarios.map(destino => [destino.id, {
      ...vistaSinSaludo.borrador, solo_pendientes: true, email_esperado: destino.email
    }]));
    expect(componente.progresoCorreo).toEqual({ total: 3, procesados: 3, enviados: 2, omitidos: 1, revisar: 0 });
    expect(componente.enviando).toBeFalse();
  }));

  it('pauses the batch on a Gmail limit and leaves the rest pending', fakeAsync(() => {
    const vistaCorreo = jasmine.createSpy('vistaCorreo').and.returnValue(of({
      borrador: { tipo: 'presentacion', asunto: 'Hola', mensaje: 'Ejemplo', incluir_saludo: true },
      destinatarios: [{ id: 1, email: 'ana@example.com' }, { id: 2, email: 'luz@example.com' }],
      muestras: [], omitidos: 0
    }));
    const enviarCorreo = jasmine.createSpy('enviarCorreo').and.returnValue(throwError(() => ({
      status: 429, error: { error: 'Gmail alcanzó un límite de envío.' }
    })));
    const componente = crearComponente({ vistaCorreo, enviarCorreo }).componentInstance;
    componente.abrirCorreo();
    void componente.enviarCorreo();
    tick();
    expect(enviarCorreo).toHaveBeenCalledTimes(1);
    expect(componente.progresoCorreo?.procesados).toBe(0);
    expect(componente.errorCorreo).toContain('límite');
    expect(componente.enviando).toBeFalse();

    componente.volverARevisarPendientes();
    expect(vistaCorreo).toHaveBeenCalledWith({ tipo: 'presentacion', asunto: 'Hola', mensaje: 'Ejemplo', incluir_saludo: true }, undefined);
    expect(enviarCorreo).toHaveBeenCalledTimes(1);
  }));

  it('discards the open preview request when the composer is closed', () => {
    const pendiente = new Subject<VistaCorreoProspectos>();
    const vistaCorreo = jasmine.createSpy('vistaCorreo').and.returnValue(pendiente);
    const componente = crearComponente({ vistaCorreo }).componentInstance;
    componente.abrirCorreo();
    expect(pendiente.observed).toBeTrue();

    componente.cerrarCorreo();
    expect(pendiente.observed).toBeFalse();
    expect(componente.correoAbierto).toBeFalse();
    expect(componente.revisandoCorreo).toBeFalse();
  });
});
