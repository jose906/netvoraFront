import { environment } from '../../environments/environment';
import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

export type EstadoProspecto = 'nuevo' | 'contactado' | 'interesado' | 'negociacion' | 'descartado';
export type EstadoCorreoProspecto = 'pendiente' | 'enviado' | 'verificar' | 'bloqueado';
export type TipoCorreoProspecto = 'presentacion' | 'prueba_gratuita' | 'nueva_suscripcion' | 'personalizado' | 'anuncio';

export interface Prospecto {
  id: number;
  nombre: string;
  email: string;
  organizacion: string | null;
  cargo: string | null;
  telefono: string | null;
  origen: string | null;
  estado: EstadoProspecto;
  notas: string | null;
  no_contactar: boolean;
  estado_correo: EstadoCorreoProspecto;
  correos_enviados: number;
  ultimo_correo_tipo: string | null;
  ultimo_correo_fecha: string | null;
  ultimo_gmail_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProspectoFormulario {
  nombre: string;
  email: string;
  organizacion: string;
  cargo: string;
  telefono: string;
  origen: string;
  estado: EstadoProspecto;
  notas: string;
  no_contactar: boolean;
}

export interface ProspectosRespuesta {
  ok: boolean;
  total: number;
  pagina: number;
  limite: number;
  prospectos: Prospecto[];
}

export interface CrudProspectoRespuesta {
  ok: boolean;
  message: string;
  id?: number;
}

export interface CorreoProspectoRespuesta {
  ok: boolean;
  message: string;
  destinatario: string;
  gmail_message_id?: string;
  seguimiento_guardado: boolean;
}

export interface BorradorProspecto {
  tipo: TipoCorreoProspecto;
  asunto?: string;
  mensaje?: string;
  incluir_saludo?: boolean;
}

export interface VistaCorreoProspectos {
  borrador: Required<BorradorProspecto>;
  destinatarios: { id: number; email: string }[];
  muestras: { email: string; asunto: string; mensaje: string }[];
  omitidos: number;
}

export interface ImportacionProspectos {
  total: number;
  guardados: number;
  nuevos: number;
  duplicados: number;
  registrados: number;
  invalidos: number;
  muestra: { fila: number; email: string; nombre: string; organizacion: string | null; cargo: string | null }[];
  omitidas: { fila: number; email: string; motivo: string }[];
}

@Injectable({ providedIn: 'root' })
export class ProspectosService {
  private readonly baseUrl = `${environment.apiUrl}/admin/prospectos`;

  constructor(private http: HttpClient) {}

  listar(buscar: string, estado: string, pagina: number, limite = 25, correo: EstadoCorreoProspecto | '' = ''): Observable<ProspectosRespuesta> {
    let params = new HttpParams().set('pagina', pagina).set('limite', limite);
    if (buscar.trim()) params = params.set('buscar', buscar.trim());
    if (estado) params = params.set('estado', estado);
    if (correo) params = params.set('correo', correo);
    return this.http.get<ProspectosRespuesta>(
      this.baseUrl, { params }
    );
  }

  crear(body: ProspectoFormulario): Observable<CrudProspectoRespuesta> {
    return this.http.post<CrudProspectoRespuesta>(
      this.baseUrl, body
    );
  }

  editar(id: number, body: ProspectoFormulario): Observable<CrudProspectoRespuesta> {
    return this.http.patch<CrudProspectoRespuesta>(
      `${this.baseUrl}/${id}`, body
    );
  }

  importar(archivo: File, confirmar: boolean): Observable<ImportacionProspectos> {
    const formulario = new FormData();
    formulario.append('archivo', archivo);
    formulario.append('confirmar', String(confirmar));
    return this.http.post<ImportacionProspectos>(`${this.baseUrl}/importar`, formulario);
  }

  vistaCorreo(body: BorradorProspecto, prospectoId?: number): Observable<VistaCorreoProspectos> {
    return this.http.post<VistaCorreoProspectos>(`${this.baseUrl}/correo/vista-previa`, {
      ...body, prospecto_id: prospectoId
    });
  }

  enviarCorreo(id: number, body: BorradorProspecto & {
    solo_pendientes?: boolean;
    email_esperado?: string;
  }): Observable<CorreoProspectoRespuesta> {
    return this.http.post<CorreoProspectoRespuesta>(
      `${this.baseUrl}/${id}/enviar-correo`, body
    );
  }

  verificarEnvio(id: number, enviado: boolean): Observable<CrudProspectoRespuesta> {
    return this.http.post<CrudProspectoRespuesta>(`${this.baseUrl}/${id}/verificar-envio`, { enviado });
  }
}
