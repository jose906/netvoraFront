import { Component, DestroyRef, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, Subscription, catchError, firstValueFrom, switchMap, timer } from 'rxjs';
import {
  BorradorProspecto, EstadoCorreoProspecto, EstadoProspecto, ImportacionProspectos,
  Prospecto, ProspectoFormulario, ProspectosService, TipoCorreoProspecto, VistaCorreoProspectos
} from '../services/prospectos.service';

interface ProgresoCorreo {
  total: number;
  procesados: number;
  enviados: number;
  omitidos: number;
  revisar: number;
}

function nuevoFormulario(): ProspectoFormulario {
  return {
    nombre: '', email: '', organizacion: '', cargo: '', telefono: '',
    origen: '', estado: 'nuevo', notas: '', no_contactar: false
  };
}

@Component({
  selector: 'app-prospectos',
  templateUrl: './prospectos.component.html',
  styleUrls: ['./prospectos.component.css']
})
export class ProspectosComponent implements OnInit {
  prospectos: Prospecto[] = [];
  total = 0;
  pagina = 1;
  readonly limite = 25;
  buscar = '';
  filtroEstado = '';
  filtroCorreo: EstadoCorreoProspecto | '' = '';
  cargando = false;
  guardando = false;
  enviando = false;
  errorLista = '';
  aviso = '';
  avisoError = false;

  formularioAbierto = false;
  editandoId: number | null = null;
  form: ProspectoFormulario = nuevoFormulario();

  importacionAbierta = false;
  archivo: File | null = null;
  importando = false;
  importacionConfirmada = false;
  resultadoImportacion: ImportacionProspectos | null = null;
  errorImportacion = '';

  correoAbierto = false;
  destinatarioCorreo: Prospecto | null = null;
  tipoCorreo: TipoCorreoProspecto = 'presentacion';
  asuntoCorreo = '';
  mensajeCorreo = '';
  incluirSaludoCorreo = true;
  revisandoCorreo = false;
  vistaCorreo: VistaCorreoProspectos | null = null;
  errorCorreo = '';
  progresoCorreo: ProgresoCorreo | null = null;
  detenerLote = false;
  prospectoPorVerificar: Prospecto | null = null;
  verificandoEnvio = false;
  errorVerificacion = '';

  readonly estados: { value: EstadoProspecto; label: string }[] = [
    { value: 'nuevo', label: 'Nuevo' },
    { value: 'contactado', label: 'Contactado' },
    { value: 'interesado', label: 'Interesado' },
    { value: 'negociacion', label: 'En negociación' },
    { value: 'descartado', label: 'Descartado' }
  ];

  readonly tiposCorreo: {value: TipoCorreoProspecto; label: string}[] = [
    { value: 'presentacion', label: 'Presentación de NetVora' },
    { value: 'prueba_gratuita', label: 'Invitación a prueba gratuita' },
    { value: 'nueva_suscripcion', label: 'Conocer planes de suscripción' },
    { value: 'personalizado', label: 'Mensaje personalizado' },
    { value: 'anuncio', label: 'Anuncio' }
  ];

  readonly estadosCorreo: Record<EstadoCorreoProspecto, string> = {
    pendiente: 'Pendiente', enviado: 'Enviado', verificar: 'Por verificar', bloqueado: 'No contactar'
  };

  private readonly consultas = new Subject<void>();
  private solicitudVista?: Subscription;
  private destruido = false;

  constructor(private prospectosService: ProspectosService, private destroyRef: DestroyRef) {
    this.destroyRef.onDestroy(() => { this.destruido = true; });
  }

  ngOnInit(): void {
    this.consultas.pipe(
      switchMap(() => this.prospectosService.listar(
        this.buscar, this.filtroEstado, this.pagina, this.limite, this.filtroCorreo
      ).pipe(catchError(err => {
        this.errorLista = err?.error?.error || 'No se pudieron cargar los prospectos.';
        this.cargando = false;
        return EMPTY;
      }))),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(respuesta => {
      this.prospectos = respuesta.prospectos ?? [];
      this.total = respuesta.total ?? 0;
      this.cargando = false;
      if (this.pagina > this.totalPaginas) {
        this.pagina = this.totalPaginas;
        this.cargar();
      }
    });
    this.cargar();
  }

  get totalPaginas(): number { return Math.max(1, Math.ceil(this.total / this.limite)); }

  cargar(): void {
    this.cargando = true;
    this.errorLista = '';
    this.consultas.next();
  }

  filtrar(): void { this.pagina = 1; this.cargar(); }

  irPagina(cambio: number): void {
    const siguiente = this.pagina + cambio;
    if (siguiente < 1 || siguiente > this.totalPaginas) return;
    this.pagina = siguiente;
    this.cargar();
  }

  nuevo(): void {
    if (this.guardando) return;
    this.form = nuevoFormulario();
    this.editandoId = null;
    this.formularioAbierto = true;
    this.aviso = '';
  }

  editar(p: Prospecto): void {
    if (this.guardando) return;
    this.form = {
      nombre: p.nombre, email: p.email,
      organizacion: p.organizacion || '', cargo: p.cargo || '',
      telefono: p.telefono || '', origen: p.origen || '',
      estado: p.estado, notas: p.notas || '', no_contactar: p.no_contactar
    };
    this.editandoId = p.id;
    this.formularioAbierto = true;
    this.aviso = '';
  }

  cancelarEdicion(): void {
    if (this.guardando) return;
    this.formularioAbierto = false;
    this.editandoId = null;
    this.form = nuevoFormulario();
  }

  guardar(): void {
    if (this.guardando) return;
    const nombre = this.form.nombre.trim();
    const email = this.form.email.trim();
    if (!nombre || !email) {
      this.mostrarAviso('El nombre y el correo son obligatorios.', true);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.mostrarAviso('Ingresá un correo válido.', true);
      return;
    }
    const datos = { ...this.form, nombre, email };
    this.guardando = true;
    const solicitud = this.editandoId === null
      ? this.prospectosService.crear(datos)
      : this.prospectosService.editar(this.editandoId, datos);
    solicitud.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: respuesta => {
        this.guardando = false;
        if (!respuesta.ok) {
          this.mostrarAviso(respuesta.message || 'No se pudo guardar el prospecto.', true);
          return;
        }
        this.cancelarEdicion();
        this.mostrarAviso('Datos del prospecto guardados correctamente.');
        this.pagina = 1;
        this.cargar();
      },
      error: err => {
        this.guardando = false;
        this.mostrarAviso(err?.error?.error || 'No se pudo guardar el prospecto.', true);
      }
    });
  }

  abrirImportacion(): void {
    this.importacionAbierta = true;
    this.archivo = null;
    this.resultadoImportacion = null;
    this.importacionConfirmada = false;
    this.errorImportacion = '';
  }

  cerrarImportacion(): void {
    if (!this.importando) this.importacionAbierta = false;
  }

  seleccionarArchivo(evento: Event): void {
    this.archivo = (evento.target as HTMLInputElement).files?.item(0) ?? null;
    this.resultadoImportacion = null;
    this.importacionConfirmada = false;
    this.errorImportacion = '';
    if (this.archivo && this.archivo.size > 5 * 1024 * 1024) {
      this.errorImportacion = 'El archivo supera los 5 MB.';
      this.archivo = null;
    }
  }

  importar(confirmar: boolean): void {
    if (!this.archivo || this.importando || (confirmar && !this.resultadoImportacion?.nuevos)) return;
    this.importando = true;
    this.errorImportacion = '';
    this.prospectosService.importar(this.archivo, confirmar).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: resultado => {
        this.importando = false;
        this.resultadoImportacion = resultado;
        this.importacionConfirmada = confirmar;
        if (confirmar) {
          this.pagina = 1;
          this.cargar();
        }
      },
      error: err => {
        this.importando = false;
        this.errorImportacion = err?.error?.error || 'No se pudo leer o guardar el archivo.';
      }
    });
  }

  abrirCorreo(p: Prospecto | null = null): void {
    if (this.enviando || p?.no_contactar || p?.estado_correo === 'verificar') return;
    this.correoAbierto = true;
    this.destinatarioCorreo = p;
    this.aviso = '';
    this.progresoCorreo = null;
    this.detenerLote = false;
    this.incluirSaludoCorreo = true;
    this.cambiarTipoCorreo('presentacion');
  }

  cerrarCorreo(): void {
    if (this.enviando) return;
    this.solicitudVista?.unsubscribe();
    this.revisandoCorreo = false;
    this.correoAbierto = false;
    this.destinatarioCorreo = null;
  }

  cambiarTipoCorreo(tipo: TipoCorreoProspecto): void {
    this.tipoCorreo = tipo;
    this.asuntoCorreo = '';
    this.mensajeCorreo = '';
    this.borradorEditado();
    if (tipo !== 'personalizado' && tipo !== 'anuncio') this.revisarCorreo(true);
  }

  borradorEditado(): void {
    this.vistaCorreo = null;
    this.errorCorreo = '';
  }

  revisarCorreo(usarPlantilla = false): void {
    if (this.revisandoCorreo || this.enviando) return;
    if (!this.asuntoCorreo && !this.mensajeCorreo && this.tipoCorreo !== 'personalizado' && this.tipoCorreo !== 'anuncio') {
      usarPlantilla = true;
    }
    if (!usarPlantilla && (!this.asuntoCorreo.trim() || !this.mensajeCorreo.trim())) {
      this.errorCorreo = 'Completá el asunto y el mensaje.';
      return;
    }
    const borrador: BorradorProspecto = {
      tipo: this.tipoCorreo,
      incluir_saludo: this.incluirSaludoCorreo
    };
    if (!usarPlantilla) {
      borrador.asunto = this.asuntoCorreo;
      borrador.mensaje = this.mensajeCorreo;
    }
    this.borradorEditado();
    this.revisandoCorreo = true;
    this.solicitudVista = this.prospectosService.vistaCorreo(borrador, this.destinatarioCorreo?.id).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: vista => {
        this.revisandoCorreo = false;
        this.asuntoCorreo = vista.borrador.asunto;
        this.mensajeCorreo = vista.borrador.mensaje;
        this.vistaCorreo = vista;
      },
      error: err => {
        this.revisandoCorreo = false;
        this.errorCorreo = err?.error?.error || 'No se pudo generar la vista previa.';
      }
    });
  }

  async enviarCorreo(): Promise<void> {
    const vista = this.vistaCorreo;
    if (!vista?.destinatarios.length || this.enviando || this.progresoCorreo) return;
    const individual = this.destinatarioCorreo;
    const total = vista.destinatarios.length;
    const progreso = { total, procesados: 0, enviados: 0, omitidos: vista.omitidos, revisar: 0 };
    if (!individual) this.progresoCorreo = progreso;
    this.enviando = true;
    this.errorCorreo = '';

    for (const destinatario of vista.destinatarios) {
      if (this.detenerLote || this.destruido) break;
      try {
        const respuesta = await firstValueFrom(this.prospectosService.enviarCorreo(destinatario.id, {
          ...vista.borrador,
          solo_pendientes: !individual || individual.estado_correo === 'pendiente',
          email_esperado: destinatario.email
        }).pipe(takeUntilDestroyed(this.destroyRef)), { defaultValue: null });
        if (!respuesta) break;
        progreso.procesados++;
        progreso.enviados++;
        if (!respuesta.seguimiento_guardado) {
          progreso.revisar++;
          this.errorCorreo = 'Gmail aceptó el correo. Revisá el seguimiento del último contacto antes de continuar.';
          break;
        }
      } catch (err: any) {
        if (this.destruido) break;
        if (!individual && (err?.status === 400 || err?.status === 404 || err?.status === 409 ||
            (err?.status === 403 && err?.error?.ok === false))) {
          progreso.procesados++;
          progreso.omitidos++;
        } else {
          this.errorCorreo = err?.error?.error || 'Se interrumpió el envío. Revisá el estado en el directorio antes de continuar.';
          if (!err?.status || err.status === 502 || err.status >= 500 && err.status !== 503) {
            progreso.procesados++;
            progreso.revisar++;
          }
          break;
        }
      }
      if (!individual && progreso.procesados < total && !this.detenerLote && !this.destruido) {
        await firstValueFrom(timer(700).pipe(takeUntilDestroyed(this.destroyRef)), { defaultValue: null });
      }
    }

    this.enviando = false;
    if (!this.destruido) {
      this.cargar();
      if (individual && progreso.enviados && !progreso.revisar) {
        this.cerrarCorreo();
        this.mostrarAviso(`Gmail aceptó el correo para ${individual.email}.`);
      } else if (individual && progreso.revisar) {
        this.vistaCorreo = null;
      }
    }
  }

  volverARevisarPendientes(): void {
    if (this.enviando) return;
    this.progresoCorreo = null;
    this.detenerLote = false;
    this.revisarCorreo();
  }

  abrirVerificacion(prospecto: Prospecto): void {
    this.prospectoPorVerificar = prospecto;
    this.errorVerificacion = '';
  }

  cerrarVerificacion(): void {
    if (!this.verificandoEnvio) this.prospectoPorVerificar = null;
  }

  verificarEnvio(enviado: boolean): void {
    const prospecto = this.prospectoPorVerificar;
    if (!prospecto || this.verificandoEnvio) return;
    this.verificandoEnvio = true;
    this.errorVerificacion = '';
    this.prospectosService.verificarEnvio(prospecto.id, enviado).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: respuesta => {
        this.verificandoEnvio = false;
        this.cerrarVerificacion();
        this.mostrarAviso(respuesta.message);
        this.cargar();
      },
      error: err => {
        this.verificandoEnvio = false;
        this.errorVerificacion = err?.error?.error || 'No se pudo guardar la revisión del envío.';
      }
    });
  }

  mostrarAviso(texto: string, error = false): void {
    this.aviso = texto;
    this.avisoError = error;
  }

  estadoEtiqueta(estado: string): string {
    return this.estados.find(x => x.value === estado)?.label || estado;
  }

  formatoFecha(fecha: string | null): string {
    if (!fecha) return '—';
    const d = new Date(fecha);
    if (Number.isNaN(d.getTime())) return fecha;
    return new Intl.DateTimeFormat('es-BO', {
      timeZone: 'America/La_Paz', day: '2-digit', month: '2-digit',
      year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
    }).format(d);
  }
}
