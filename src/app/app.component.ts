import { Component, DestroyRef, ElementRef, OnInit, ViewChild } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { AuthzService } from './services/authz.service';
import { AngularFireAuth } from '@angular/fire/compat/auth';
import { SubscriptionStatusResponse, SuscriptionService } from '../app/services/suscription.service';
import { EMPTY, Observable, catchError, filter, from, map, pairwise, startWith, switchMap } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';


@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent implements OnInit {

  @ViewChild('pageContent') private pageContent?: ElementRef<HTMLElement>;

  sub$!: Observable<SubscriptionStatusResponse | null>;

  constructor(
    private afAuth: AngularFireAuth,
    private authz: AuthzService,
    private router: Router,
    private sub: SuscriptionService,
    private destroyRef: DestroyRef
  ) {
    this.sub$ = this.sub.status$;
  }

  ngOnInit(): void {
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(event => this.pagePath(event.urlAfterRedirects)),
      startWith(this.pagePath(this.router.url)),
      pairwise(),
      filter(([previous, current]) => previous !== current),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => {
      this.pageContent?.nativeElement.scrollTo(0, 0);
    });

    this.afAuth.authState.pipe(
      switchMap(user => {
        this.authz.reset();
        this.sub.clear();
        if (!user) return EMPTY;

        return from(this.authz.refreshMe()).pipe(
          switchMap(() => this.authz.role === 'admin' ? EMPTY : this.sub.fetchStatus()),
          catchError(() => EMPTY)
        );
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  showRenewalWarning(status: SubscriptionStatusResponse): boolean {
    const role = status.role?.trim().toLowerCase();
    return !!role && role !== 'admin' && this.authz.role !== 'admin' &&
      status.subscription.status === 'active' && status.subscription.ok && !!status.subscription.warning;
  }

  esLogin() {
    return this.pagePath(this.router.url) === '/login';
  }

  private pagePath(url: string): string {
    return url.split(/[?#]/, 1)[0];
  }
}
