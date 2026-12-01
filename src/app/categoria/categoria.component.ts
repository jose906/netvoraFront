import { ChangeDetectorRef, Component, OnInit, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { ActivatedRoute, Router } from '@angular/router';
import { customSummaryScope, publicationSummaryPeriod, SummaryScope } from '../ai-summary/summary-scope';
import { ApiService } from '../services/api.service';

import { NewsItem } from '../interfaces/NewsItem';
import { users } from '../interfaces/users';
import { AccountService} from '../services/account.service';
import { AccountMeResponse } from '../interfaces/me';
import { linkifyText } from '../utils/helpers';
import { StanceComment, StancePublication, StanceValue } from '../interfaces/stance';
import { toPng } from 'html-to-image';
import { UserRole } from '../services/authz.service';

interface CategoryOption {
  label: string;
  value: string;
  path: string;
}
interface PulseActivity {
  date: string;
  total: number;
}

interface PulseSentiment {
  positivo: number;
  neutro: number;
  negativo: number;
}

interface PulseData {
  total_posts: number;
  total_sources: number;
  total_comments: number;
  dominant_sentiment: string;
  sentiment: PulseSentiment;
  activity_7d: PulseActivity[];
}


@Component({
  selector: 'app-categoria',
  templateUrl: './categoria.component.html',
  styleUrls: ['./categoria.component.css', '../utils/coverage-layout.css']
})
export class CategoriaComponent implements OnInit, OnDestroy {

  // =========================================================
  // CATEGORÍA
  // =========================================================

  categoria: string = '';
  categoriaLabel: string = '';
  selectedCategoryPath: string = '';
  pulse: PulseData | null = null;
cargandoPulse = false;
errorPulse = '';


  categories: CategoryOption[] = [
    {
      label: 'Política',
      value: 'Politica',
      path: 'politica'
    },
    {
      label: 'Economía',
      value: 'Economia',
      path: 'economia'
    },
    {
      label: 'Seguridad',
      value: 'Seguridad',
      path: 'seguridad'
    },
    {
      label: 'Deportes',
      value: 'Deportes',
      path: 'deportes'
    },
    {
      label: 'Medio Ambiente',
      value: 'Ambiente',
      path: 'ambiente'
    },
    {
      label: 'Salud',
      value: 'Salud',
      path: 'salud'
    },
    {
      label: 'Sociedad',
      value: 'Social',
      path: 'social'
    },
    {
      label: 'Educación',
      value: 'Educacion',
      path: 'educacion'
    },
    {
      label: 'Gestiones públicas',
      value: 'Gestiones',
      path: 'gestiones'
    },
    {
      label: 'Otros temas',
      value: 'Otros',
      path: 'otros'
    }
  ];


  // =========================================================
  // DATOS
  // =========================================================

  datos: NewsItem[] = [];

  cargando: boolean = false;
  error: string = '';


  // =========================================================
  // FILTROS
  // =========================================================

  startDate: Date | undefined = new Date();
  endDate: Date | undefined;

  searchText: string = '';

  users: users[] = [];
  selectedUsers: string[] = [];


  // =========================================================
  // PAGINACIÓN
  // =========================================================

  loadMoreError = false;
  private postsQuery?: Parameters<ApiService['getPostsCategoria']>[0];
  summaryScope?: SummaryScope;
  currentPage: number = 1;
  pageSize: number = 10;
  hasMore: boolean = false;


  // =========================================================
  // REPLIES
  // =========================================================

  // =========================================================
  // STANCE POR PUBLICACIÓN · PRO / ADMIN
  // =========================================================

  stanceByTweet: Record<string, StancePublication> = {};
  stanceLoading = false;
  stanceError = '';

  readonly stanceLabels: Array<{ key: StanceValue; label: string; tone: string }> = [
    { key: 'FAVOR', label: 'A favor', tone: 'favor' },
    { key: 'CONTRA', label: 'En contra', tone: 'contra' },
    { key: 'MIXTO', label: 'Mixto', tone: 'mixto' },
    { key: 'NEUTRAL', label: 'Neutral', tone: 'neutral' },
    { key: 'NO_CLARO', label: 'No claro', tone: 'no-claro' }
  ];

  stanceOpenId: string | null = null;
  stanceComments: StanceComment[] = [];
  stanceCommentsLoading = false;
  stanceCommentsError = '';
  stanceCommentsPage = 1;
  stanceCommentsTotal = 0;
  readonly stanceCommentsLimit = 20;

  private stanceBatchSub?: Subscription;
  private stanceCommentsSub?: Subscription;
  private stanceLoadToken = 0;
  private postsSub?: Subscription;
  private repliesSub?: Subscription;
  private routeSub?: Subscription;
  private usersSub?: Subscription;
  private pulseSub?: Subscription;
  private accessSub?: Subscription;
  private repliesRetryCount = 0;
  private repliesReady = false;
  repliesLoading = false;
  repliesError = '';
  private replyBatchIds = new Set<string>();
  private stanceBatchIds = new Set<string>();
  repliesErrorsByTweet = new Map<string, string>();
  stanceErrorsByTweet = new Set<string>();

  ngOnDestroy(): void {
    ++this.stanceLoadToken;
    this.postsSub?.unsubscribe();
    this.repliesSub?.unsubscribe();
    this.stanceBatchSub?.unsubscribe();
    this.stanceCommentsSub?.unsubscribe();
    this.routeSub?.unsubscribe();
    this.usersSub?.unsubscribe();
    this.pulseSub?.unsubscribe();
    this.accessSub?.unsubscribe();
  }

  isLoadingReplies(tweetid: string | number): boolean {
    return this.repliesLoading && this.replyBatchIds.has(String(tweetid));
  }

  isLoadingStance(tweetid: string | number): boolean {
    return this.stanceLoading && this.stanceBatchIds.has(String(tweetid));
  }

  getStance(tweetid: string | number): StancePublication | null {
    return this.stanceByTweet[String(tweetid)] ?? null;
  }

  stanceStatusText(item: StancePublication): string {
    switch (item.status) {
      case 'processed': return 'Clasificado';
      case 'partial': return 'Parcialmente clasificado';
      case 'pending': return 'Pendiente de clasificar';
      case 'not_applicable': return 'No aplica a este contenido';
      case 'no_comments': return 'Sin comentarios';
      default: return 'Sin información';
    }
  }

  cargarStanceBatch(posts = this.datos): void {
    this.stanceBatchSub?.unsubscribe();
    this.stanceError = '';

    if (!this.canViewReplies) {
      this.stanceLoading = false;
      return;
    }

    const ids = [...new Set(posts.map(item => String(item.tweetid)).filter(Boolean))];
    if (!ids.length) {
      this.stanceLoading = false;
      return;
    }

    this.stanceBatchIds = new Set(ids);
    ids.forEach(id => this.stanceErrorsByTweet.delete(id));
    const token = this.stanceLoadToken;
    this.stanceLoading = true;

    // Un único request para la página completa, nunca uno por tarjeta.
    this.stanceBatchSub = this.apiService.getStancePublicacionesBatch({
      analysisType: 'post',
      tweetids: ids
    }).subscribe({
      next: response => {
        if (token !== this.stanceLoadToken) return;
        this.stanceByTweet = { ...this.stanceByTweet, ...response?.batch?.items };
        this.stanceLoading = false;
        this.cdr.markForCheck();
        this.revisarCoherenciaReplies(posts);
      },
      error: error => {
        if (token !== this.stanceLoadToken) return;
        console.error('Error cargando Stance por publicación:', error);
        this.stanceError = 'No se pudo consultar Stance para estas publicaciones.';
        ids.forEach(id => this.stanceErrorsByTweet.add(id));
        this.stanceLoading = false;
        this.cdr.markForCheck();
      }
    });
  }

  toggleStanceComments(tweetid: string | number): void {
    const id = String(tweetid);
    if (this.stanceOpenId === id) {
      this.closeStanceComments();
      return;
    }
    this.stanceOpenId = id;
    this.loadStanceComments(1);
  }

  closeStanceComments(): void {
    this.stanceCommentsSub?.unsubscribe();
    this.stanceOpenId = null;
    this.stanceComments = [];
    this.stanceCommentsLoading = false;
    this.stanceCommentsError = '';
    this.stanceCommentsPage = 1;
    this.stanceCommentsTotal = 0;
  }

  loadStanceComments(page: number): void {
    const id = this.stanceOpenId;
    if (!id || !this.canViewReplies || page < 1) return;

    this.stanceCommentsSub?.unsubscribe();
    this.stanceCommentsLoading = true;
    this.stanceCommentsError = '';
    this.stanceComments = [];

    // El target ya llegó en batch. Aquí se pide únicamente la página de comentarios.
    this.stanceCommentsSub = this.apiService.getStanceComentarios({
      analysisType: 'post',
      tweetid: id,
      page,
      limit: this.stanceCommentsLimit
    }).subscribe({
      next: response => {
        if (this.stanceOpenId !== id) return;
        this.stanceComments = response.comments?.items ?? [];
        this.stanceCommentsTotal = Number(response.comments?.total ?? 0);
        this.stanceCommentsPage = page;
        this.stanceCommentsLoading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        if (this.stanceOpenId !== id) return;
        console.error('Error cargando detalle de Stance:', error);
        this.stanceCommentsError = 'No fue posible cargar los comentarios.';
        this.stanceCommentsLoading = false;
        this.cdr.markForCheck();
      }
    });
  }

  stanceCommentLabel(comment: StanceComment): string {
    if (comment.stance) {
      return this.stanceLabels.find(item => item.key === comment.stance)?.label ?? comment.stance;
    }
    return comment.status === 'not_applicable' ? 'No aplica' : 'Pendiente';
  }

  repliesByTweet: Record<string, { negativo: number; neutro: number; positivo: number }> = {};


  // =========================================================
// PLAN / PERMISOS
// =========================================================


// =========================================================
// PLAN / ACCESO
// =========================================================

subscriptionPlan = '';
subscriptionStatus = '';

accessLoading = true;

currentRole: UserRole = 'viewer';

  // =========================================================
  // GUARDADOS
  // =========================================================

  guardados = new Set<string>();
  savingIds = new Set<string>();

  errorGuardar: string = '';

  private usersLoaded = false;


 constructor(
  private apiService: ApiService,
  private accountService: AccountService,
  private route: ActivatedRoute,
  private router: Router,
  private cdr: ChangeDetectorRef
) {}

  // =========================================================
  // INIT
  // =========================================================

 ngOnInit(): void {

  this.routeSub = this.route.data.subscribe(data => {

    this.categoria =
      String(
        data['categoria'] ?? ''
      );

    this.categoriaLabel =
      String(
        data['categoriaLabel'] ??
        this.categoria
      );

    this.selectedCategoryPath =
      String(
        data['categoriaPath'] ?? data['categoryPath'] ?? ''
      );


    if (
      this.usersLoaded &&
      this.categoria
    ) {

      this.currentPage = 1;

      this.load(
        this.startDate,
        this.endDate,
        this.selectedUsers,
        1,
        this.searchText
      );

      this.loadPulse();

    }

  });


  this.loadAccess();

}


  // =========================================================
  // CAMBIAR CATEGORÍA
  // =========================================================

  cambiarCategoria(): void {

    if (!this.selectedCategoryPath) {
      return;
    }

    this.router.navigate([
      '/',
      this.selectedCategoryPath
    ]);
  }


  // =========================================================
  // USUARIOS
  // =========================================================

  loadUsers(): void {

  this.usersSub?.unsubscribe();
  this.usersSub = this.apiService
    .getUsers2('Medio')
    .subscribe({

      next: (data: users[]) => {

        this.users = data ?? [];
        this.usersLoaded = true;

        this.currentPage = 1;

        this.load(
          this.startDate,
          this.endDate,
          this.users.map(
            u =>
              u.idTweetUser.toString()
          ),
          1,
          this.searchText
        );

        this.loadPulse();

      },

      error: (err) => {

        console.error(
          'Error cargando usuarios',
          err
        );

        this.usersLoaded = true;
        // Un fallo cargando medios no debe impedir que se carguen las publicaciones.
        this.currentPage = 1;
        this.load(this.startDate, this.endDate, this.selectedUsers, 1, this.searchText);
        this.loadPulse();
      }

    });

}


  // =========================================================
  // FILTRAR
  // =========================================================

 filtrar(): void {

  this.currentPage = 1;

  this.load(
    this.startDate,
    this.endDate,
    this.selectedUsers,
    1,
    this.searchText
  );

  this.loadPulse();

}


  // =========================================================
  // LIMPIAR
  // =========================================================

  resetFiltros(): void {

  this.startDate = undefined;
  this.endDate = undefined;
  this.selectedUsers = [];
  this.searchText = '';

  this.currentPage = 1;

  this.load(
    undefined,
    undefined,
    [],
    1,
    ''
  );

  this.loadPulse();

}

loadPulse(): void {

  if (!this.categoria) {
    return;
  }

  this.cargandoPulse = true;
  this.errorPulse = '';

  const body: {
    type: 'Medio';
    categoria: string;
    startDate?: string;
    endDate?: string;
    users?: string[];
    searchText?: string;
  } = {
    type: 'Medio',
    categoria: this.categoria
  };


  // =====================================================
  // FECHAS
  // =====================================================

  if (this.startDate) {
    body.startDate = this.toYMD(this.startDate);
  }

  if (this.endDate) {
    body.endDate = this.toYMD(this.endDate);
  }


  // =====================================================
  // USUARIOS
  // =====================================================

  if (this.selectedUsers?.length) {

    body.users = this.selectedUsers.map(String);

  } else {

    body.users = this.users.map(
      user => String(user.idTweetUser)
    );

  }


  // =====================================================
  // BÚSQUEDA
  // =====================================================

  const text = this.searchText.trim();

  if (text) {
    body.searchText = text;
  }


  // =====================================================
  // API
  // =====================================================

  this.pulseSub?.unsubscribe();
  this.pulseSub = this.apiService
    .getPulse(body)
    .subscribe({

      next: (response: any) => {

        this.pulse =
          response?.pulse ?? null;

        this.cargandoPulse = false;
        this.cdr.markForCheck();

      },

      error: (error) => {

        console.error(
          'Error cargando Pulse:',
          error
        );

        this.errorPulse =
          'No se pudo cargar el pulso de la conversación.';

        this.pulse = null;

        this.cargandoPulse = false;
        this.cdr.markForCheck();

      }

    });

}
// =========================================================
// CUENTA / PLAN
// =========================================================




  // =========================================================
  // CARGAR PUBLICACIONES
  // =========================================================

  load(
    startDate?: Date,
    endDate?: Date,
    selectedUsers?: string[],
    pageToLoad: number = 1,
    searchText: string = ''
  ): void {

    if (!this.categoria) {

      this.error =
        'No se pudo determinar la categoría.';

      return;
    }


    const body: {
      categoria: string;
      startDate?: string;
      endDate?: string;
      users?: string[];
      searchText?: string;
      page: number;
      limit: number;
    } = {

      categoria: this.categoria,

      page: pageToLoad,
      limit: this.pageSize

    };


    // =======================================================
    // FECHAS
    // =======================================================

    if (startDate) {
      body.startDate =
        this.toYMD(startDate);
    }

    if (endDate) {
      body.endDate =
        this.toYMD(endDate);
    }


    // =======================================================
    // MEDIOS
    // =======================================================

    if (
      selectedUsers &&
      selectedUsers.length > 0
    ) {

      body.users =
        selectedUsers.map(String);

    } else {

      body.users =
        this.users.map(
          user =>
            String(user.idTweetUser)
        );

    }


    // =======================================================
    // BÚSQUEDA
    // =======================================================

    const text =
      searchText.trim();

    if (text) {
      body.searchText = text;
    }

    console.log(
      'Cargando categoría:',
      this.categoria,
      'con filtros:',
      body
    );
    this.postsQuery = body;
    const period = publicationSummaryPeriod(body.startDate, body.endDate);
    this.summaryScope = this.selectedUsers.length || body.searchText
      ? customSummaryScope({ ...period, categories: [body.categoria], media: body.users, search: body.searchText })
      : { type: 'CATEGORY', ...period, category: body.categoria };
    this.fetchPosts(body);
  }

  private fetchPosts(body: Parameters<ApiService['getPostsCategoria']>[0], append = false): void {
    this.postsSub?.unsubscribe();
    this.cargando = true;
    this.error = '';
    this.loadMoreError = false;

    if (!append) {
      ++this.stanceLoadToken;
      this.repliesSub?.unsubscribe();
      this.stanceBatchSub?.unsubscribe();
      this.closeStanceComments();
      this.stanceByTweet = {};
      this.stanceLoading = false;
      this.stanceError = '';
      this.repliesByTweet = {};
      this.repliesLoading = false;
      this.repliesError = '';
      this.repliesRetryCount = 0;
      this.repliesReady = false;
      this.repliesErrorsByTweet.clear();
      this.stanceErrorsByTweet.clear();
      this.datos = [];
    }
    const tokenActual = this.stanceLoadToken;

    this.postsSub = this.apiService.getPostsCategoria(body).subscribe({
      next: (data: any) => {
        if (tokenActual !== this.stanceLoadToken) return;
        const page: NewsItem[] = Array.isArray(data)
          ? data
          : data?.resultado ?? data?.items ?? data?.data ?? [];
        const existingIds = new Set(this.datos.map(post => String(post.tweetid)));
        const newPosts = page.filter(post => {
          const id = String(post.tweetid);
          if (existingIds.has(id)) return false;
          existingIds.add(id);
          return true;
        });
        this.datos = [...this.datos, ...newPosts];
        this.currentPage = body.page ?? 1;
        this.hasMore = newPosts.length > 0 &&
          (typeof data?.hasMore === 'boolean' ? data.hasMore : page.length === this.pageSize);
        this.cargando = false;

        if (newPosts.length) {
          this.repliesRetryCount = 0;
          this.cargarReplies(newPosts);
          this.cargarStanceBatch(newPosts);
        }
        this.cdr.markForCheck();
      },
      error: error => {
        if (tokenActual !== this.stanceLoadToken) return;
        console.error('Error cargando publicaciones:', error);
        this.cargando = false;
        if (append) {
          this.loadMoreError = true;
        } else {
          this.error = 'No se pudieron cargar las publicaciones.';
          this.hasMore = false;
        }
        this.cdr.markForCheck();
      }
    });
  }


  // =========================================================
  // REPLIES
  // =========================================================

  // =========================================================
// REPLIES / COMENTARIOS
// Solo disponible para PLAN PRO
// =========================================================

cargarReplies(posts = this.datos): void {
  this.repliesSub?.unsubscribe();
  this.repliesError = '';
  this.repliesReady = false;

  if (!this.canViewReplies) {
    this.repliesLoading = false;
    return;
  }

  const tweetIds = [...new Set(posts.map(item => String(item.tweetid)).filter(Boolean))];
  if (!tweetIds.length) {
    this.repliesLoading = false;
    return;
  }

  const token = this.stanceLoadToken;
  const permitidos = new Set(tweetIds);
  this.replyBatchIds = permitidos;
  tweetIds.forEach(id => this.repliesErrorsByTweet.delete(id));
  this.repliesLoading = true;
  this.cdr.markForCheck();

  this.repliesSub = this.apiService.getRepliesSummaryMany(tweetIds).subscribe({
    next: (response: any) => {
      if (token !== this.stanceLoadToken) return;

      // Compatibilidad con arrays directos y wrappers comunes del endpoint.
      const rows: unknown = Array.isArray(response)
        ? response
        : response?.items ?? response?.resultado ?? response?.data;

      if (!Array.isArray(rows)) {
        console.error('Formato inesperado en resumen de comentarios:', response);
        this.repliesError = 'El servidor devolvió un formato inválido de comentarios.';
        tweetIds.forEach(id => this.repliesErrorsByTweet.set(id, this.repliesError));
        this.repliesLoading = false;
        this.repliesReady = false;
        this.cdr.markForCheck();
        return;
      }

      const map: Record<string, { negativo: number; neutro: number; positivo: number }> = {};

      for (const row of rows) {
        const key = String(row?.tweetid ?? '');
        if (!permitidos.has(key)) continue;

        if (!map[key]) {
          map[key] = { negativo: 0, neutro: 0, positivo: 0 };
        }

        const sentimiento = String(row?.sentimiento ?? '')
          .trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const total = Math.max(0, Number(row?.total) || 0);

        if (sentimiento === 'negativo' || sentimiento === 'negative') {
          map[key].negativo += total;
        } else if (sentimiento === 'neutro' || sentimiento === 'neutral') {
          map[key].neutro += total;
        } else if (sentimiento === 'positivo' || sentimiento === 'positive') {
          map[key].positivo += total;
        }
      }

      this.repliesByTweet = { ...this.repliesByTweet, ...map };
      this.repliesLoading = false;
      this.repliesReady = true;
      this.cdr.markForCheck();
      this.revisarCoherenciaReplies(posts);
    },
    error: error => {
      if (token !== this.stanceLoadToken) return;
      console.error('Error cargando comentarios:', error);
      this.repliesError = 'No se pudo cargar el resumen de comentarios.';
      tweetIds.forEach(id => this.repliesErrorsByTweet.set(id, this.repliesError));
      this.repliesLoading = false;
      this.repliesReady = false;
      this.cdr.markForCheck();
    }
  });
}

getRepliesCounts(tweetid: string | number): { negativo: number; neutro: number; positivo: number } {
  return this.repliesByTweet[String(tweetid)] ?? { negativo: 0, neutro: 0, positivo: 0 };
}

private totalReplies(tweetid: string | number): number {
  const counts = this.getRepliesCounts(tweetid);
  return counts.negativo + counts.neutro + counts.positivo;
}

// Si Stance indica que existen comentarios clasificados, pero la API de
// sentimiento respondió 0, repetir UNA vez sin pedir que se recargue la página.
private revisarCoherenciaReplies(posts: NewsItem[]): void {
  if (!this.repliesReady || this.repliesLoading || this.stanceLoading ||
      this.repliesRetryCount > 0 || this.repliesError || this.stanceError) return;

  const inconsistente = posts.some(item => {
    const stance = this.getStance(item.tweetid);
    return (stance?.stance_summary?.processed ?? 0) > 0 &&
           this.totalReplies(item.tweetid) === 0;
  });

  if (inconsistente) {
    this.repliesRetryCount++;
    this.cargarReplies(posts);
  }
}

// No mostrar "0 comentarios" cuando Stance confirma datos
// y el resumen de sentimiento sigue sin reflejarlos.
hasRepliesStanceMismatch(tweetid: string | number): boolean {
  return !this.isLoadingReplies(tweetid) &&
    !this.repliesErrorsByTweet.has(String(tweetid)) &&
    (this.getStance(tweetid)?.stance_summary?.processed ?? 0) > 0 &&
    this.totalReplies(tweetid) === 0;
}

  // =========================================================
// RESUMEN VISUAL - NETVORA PULSE
// Solo usa los datos que ya están cargados
// =========================================================

get totalPublicaciones(): number {
  return this.pulse?.total_posts ?? 0;
}


get totalMedios(): number {
  return this.pulse?.total_sources ?? 0;
}


get totalComentarios(): number {
  return this.pulse?.total_comments ?? 0;
}


get positivos(): number {
  return this.pulse?.sentiment?.positivo ?? 0;
}


get neutros(): number {
  return this.pulse?.sentiment?.neutro ?? 0;
}


get negativos(): number {
  return this.pulse?.sentiment?.negativo ?? 0;
}


get totalSentimientos(): number {

  return (
    this.positivos +
    this.neutros +
    this.negativos
  );

}


get porcentajePositivo(): number {

  if (!this.totalSentimientos) {
    return 0;
  }

  return Math.round(
    (
      this.positivos /
      this.totalSentimientos
    ) * 100
  );

}


get porcentajeNeutro(): number {

  if (!this.totalSentimientos) {
    return 0;
  }

  return Math.round(
    (
      this.neutros /
      this.totalSentimientos
    ) * 100
  );

}


get porcentajeNegativo(): number {

  if (!this.totalSentimientos) {
    return 0;
  }

  return Math.round(
    (
      this.negativos /
      this.totalSentimientos
    ) * 100
  );

}


get sentimientoDominante(): string {

  const value =
    this.pulse?.dominant_sentiment;

  if (!value || value === 'sin datos') {
    return 'Sin datos';
  }

  return (
    value.charAt(0).toUpperCase() +
    value.slice(1)
  );

}
get pulseActivity(): PulseActivity[] {
  return this.pulse?.activity_7d ?? [];
}


get pulseMax(): number {

  if (!this.pulseActivity.length) {
    return 0;
  }

  return Math.max(
    ...this.pulseActivity.map(
      item => item.total
    )
  );

}


get pulseTotal7d(): number {

  return this.pulseActivity.reduce(
    (total, item) =>
      total + item.total,
    0
  );

}


get pulseAverage7d(): number {

  if (!this.pulseActivity.length) {
    return 0;
  }

  return Math.round(
    this.pulseTotal7d /
    this.pulseActivity.length
  );

}
// =========================================================
// PLAN NORMALIZADO
// =========================================================

get normalizedPlan(): string {

  return (
    this.subscriptionPlan || ''
  )
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(
      /[\u0300-\u036f]/g,
      ''
    );
}


// =========================================================
// PLAN PRO
// =========================================================

get isPro(): boolean {

  return (
    this.normalizedPlan === 'pro' &&
    this.subscriptionIsActive
  );
}


// =========================================================
// SUSCRIPCIÓN ACTIVA
// =========================================================

get subscriptionIsActive(): boolean {

  const status =
    (
      this.subscriptionStatus || ''
    )
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(
        /[\u0300-\u036f]/g,
        ''
      );

  return (
    status === 'activo' ||
    status === 'activa' ||
    status === 'active'
  );
}

// =========================================================
// ADMIN
// =========================================================

get isAdmin(): boolean {

  return (
    this.currentRole === 'admin'
  );

}


// =========================================================
// PERMISO REPLIES
// =========================================================

get canViewReplies(): boolean {

  // Admin siempre puede ver comentarios
  if (this.isAdmin) {
    return true;
  }

  // Usuario normal necesita Pro activo
  return (
    this.isPro &&
    this.subscriptionIsActive
  );

}
// =========================================================
// CARGAR PLAN / ACCESO
// =========================================================

private loadAccess(): void {

  this.accessLoading = true;

  this.accessSub?.unsubscribe();
  this.accessSub = this.accountService
    .me()
    .subscribe({

      next: (
        res: AccountMeResponse
      ) => {

        // ===============================================
        // PLAN
        // ===============================================

        // ===============================================
// ROL
// ===============================================

if (res?.user?.role) {

  const role =
    res.user.role
      .toString()
      .trim()
      .toLowerCase();

  if (
    role === 'admin' ||
    role === 'analista' ||
    role === 'viewer'
  ) {

    this.currentRole =
      role as UserRole;

  }

}

        const plan =
          res?.subscription?.plan;

        this.subscriptionPlan =
          plan?.name
            ?.toString()
            .trim() || '';


        // ===============================================
        // STATUS
        // ===============================================

        this.subscriptionStatus =
          res?.subscription?.status
            ?.toString()
            .trim()
            .toLowerCase() || '';


        this.accessLoading = false;
        this.cdr.markForCheck();


        console.log(
          'Plan:',
          this.subscriptionPlan,
          'Status:',
          this.subscriptionStatus,
          'Pro:',
          this.isPro
        );


        // Ya conocemos el plan.
        // Ahora podemos cargar el contenido.
        this.loadUsers();

        this.cargarGuardados();

      },


      error: (error) => {

        console.error(
          'Error cargando cuenta/plan:',
          error
        );

        this.subscriptionPlan = '';
        this.subscriptionStatus = '';

        this.accessLoading = false;
        this.cdr.markForCheck();


        // Aunque falle la consulta del plan,
        // cargamos las publicaciones,
        // pero NO habilitamos comentarios Pro.

        this.loadUsers();

        this.cargarGuardados();

      }

    });
}


getPulseHeight(total: number): number {

  if (!this.pulseMax) {
    return 0;
  }

  return Math.max(
    8,
    Math.round(
      (total / this.pulseMax) * 100
    )
  );

}


formatPulseDate(date: string): string {

  if (!date) {
    return '';
  }

  const parts = date.split('-');

  if (parts.length !== 3) {
    return date;
  }

  const monthNames = [
    'ene',
    'feb',
    'mar',
    'abr',
    'may',
    'jun',
    'jul',
    'ago',
    'sep',
    'oct',
    'nov',
    'dic'
  ];

  const month =
    Number(parts[1]) - 1;

  return `${Number(parts[2])} ${monthNames[month]}`;

}

  // =========================================================
  // PAGINACIÓN
  // =========================================================

  loadNextPage(): void {
    if (!this.postsQuery || !this.hasMore || this.cargando || this.repliesLoading || this.stanceLoading) return;

    this.fetchPosts({ ...this.postsQuery, page: this.currentPage + 1 }, true);
  }


  // =========================================================
  // GUARDADOS
  // =========================================================

  toggleGuardar(
    item: NewsItem
  ): void {

    const id =
      String(item.tweetid);

    if (this.savingIds.has(id)) {
      return;
    }

    this.errorGuardar = '';
    this.savingIds.add(id);


    if (this.guardados.has(id)) {

      this.apiService
        .borrarGuardado(id)
        .subscribe({

          next: () => {

            this.guardados.delete(id);
            this.savingIds.delete(id);

          },

          error: () => {

            this.errorGuardar =
              'No se pudo quitar de guardados.';

            this.savingIds.delete(id);

          }

        });

      return;
    }


    this.apiService
      .guardarTweet(id)
      .subscribe({

        next: () => {

          this.guardados.add(id);
          this.savingIds.delete(id);

        },

        error: () => {

          this.errorGuardar =
            'No se pudo guardar.';

          this.savingIds.delete(id);

        }

      });
  }


  cargarGuardados(): void {
    this.apiService.getSavedMap().subscribe({
      next: response => {
        this.guardados = new Set(Object.keys(response.saved));
      },
      error: () => {
        this.guardados = new Set<string>();
      }
    });
  }

  


  isGuardado(tweetid: string | number): boolean {

    return this.guardados.has(String(tweetid));
  }


  // =========================================================
  // FECHAS
  // =========================================================

  private toYMD(date: Date): string {

    const year = date.getFullYear();

    const month = String(date.getMonth() + 1).padStart(2, '0');

    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }


  formatBoliviaDate(value: unknown): string {

    if (!value) {
      return '';
    }

    let date: Date;

    if (value instanceof Date) {

      date = new Date(value.getTime());

    } else {

      let raw = String(value).trim().replace(' ', 'T');

      if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
        raw += '-04:00';
      }

      date = new Date(raw);

    }

    if (Number.isNaN(date.getTime())) {
      return String(value);
    }

    return new Intl.DateTimeFormat(
      'es-BO',
      {
        timeZone: 'America/La_Paz',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }
    ).format(date);
  }


  // =========================================================
  // TEXTO
  // =========================================================

  formatText(
    text: string
  ): string {

    return linkifyText(text);
  }


  // =========================================================
  // DESCARGAR
  // =========================================================

  async downloadCard(
    cardElement: HTMLElement,
    tweetId: string | number
  ): Promise<void> {

    try {

      const dataUrl =
        await toPng(
          cardElement,
          {
            cacheBust: true,
            pixelRatio: 2,
            backgroundColor: '#ffffff',
            skipFonts: true
          }
        );

      const link =
        document.createElement('a');

      link.href = dataUrl;

      link.download =
        `${this.categoria.toLowerCase()}-${tweetId}.png`;

      link.click();

    } catch (error) {

      console.error(
        'Error descargando publicación:',
        error
      );

    }
  }
}
