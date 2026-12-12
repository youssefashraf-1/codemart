import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Feedback } from '../feedback';
import { Router, RouterLink } from '@angular/router';
import { initial } from '../domain';
import { Store } from '../store';

@Component({
  imports: [RouterLink, FormsModule],
  template: `
    @if (store.user(); as user) {
      <div class="shell page">
        <header class="page-head">
          <p class="eyebrow">Account</p>
          <h1>Your profile.</h1>
        </header>
        <section class="panel profile-panel" data-private>
          <div class="profile-heading">
            @if (user.avatar) {
              <img
                class="avatar"
                [src]="user.avatar"
                alt="Profile photo"
                loading="lazy"
                width="80"
                height="80"
              />
            } @else {
              <span class="avatar" aria-hidden="true">{{ initial(user.name) }}</span>
            }
            <div>
              <h2>{{ user.name }}</h2>
              <p>
                &#64;{{ user.username }} <span class="pill">{{ user.role }}</span>
              </p>
            </div>
          </div>
          <dl class="profile-facts">
            <div>
              <dt>Email</dt>
              <dd>{{ user.email }}</dd>
            </div>
            @if (user.role === 'student') {
              <div>
                <dt>Preferred track</dt>
                <dd>{{ user.track }}</dd>
              </div>
              <div>
                <dt>Demo credit card</dt>
                <dd>{{ user.card ? 'Test card · •••• ' + user.card : 'No test card selected' }}</dd>
              </div>
              <div>
                <dt>Study schedule</dt>
                <dd>{{ user.preferences?.schedule ?? 'Not set' }}</dd>
              </div>
              <div>
                <dt>Email updates</dt>
                <dd>{{ user.preferences?.updates ? 'Subscribed' : 'Off' }}</dd>
              </div>
            }
          </dl>
          @if (editing) {
            <form (ngSubmit)="save()">
              <label
                >Display name <input name="name" [(ngModel)]="name" required maxlength="80"
              /></label>
              <label>Email <input name="email" type="email" [(ngModel)]="email" required /></label>
              <button class="button ink" type="submit">Save profile</button>
              <button class="button light" type="button" (click)="editing = false">Cancel</button>
            </form>
          } @else {
            <button class="button light" (click)="edit()">Edit profile</button>
          }
          @if (deleting) {
            <form (ngSubmit)="remove()">
              <label
                >Confirm deletion with your password
                <input
                  name="password"
                  type="password"
                  autocomplete="current-password"
                  [(ngModel)]="password"
                  required
                />
              </label>
              <button class="button ink" type="submit">Permanently delete account</button>
              <button class="button light" type="button" (click)="deleting = false; password = ''">
                Cancel
              </button>
            </form>
          } @else {
            <button class="button light" (click)="deleting = true">Delete account</button>
          }
          <a class="button ink" [routerLink]="user.role === 'student' ? '/student' : '/office'"
            >{{ user.role === 'student' ? 'My learning' : 'Finance workspace' }}
            <span aria-hidden="true">↗</span></a
          >
        </section>
      </div>
    }
  `,
})
export class Profile {
  protected readonly store = inject(Store);
  private readonly feedback = inject(Feedback);
  private readonly router = inject(Router);
  protected editing = false;
  protected deleting = false;
  protected name = '';
  protected email = '';
  protected password = '';
  protected edit() {
    const user = this.store.user();
    if (!user) return;
    this.name = user.name;
    this.email = user.email;
    this.editing = true;
  }
  protected save() {
    void this.feedback.attempt(async () => {
      const user = this.store.user();
      if (!user) return;
      const { track, card, avatar, preferences } = user;
      await this.store.updateProfile({
        name: this.name,
        email: this.email,
        track,
        card,
        avatar,
        preferences,
      });
      this.editing = false;
      this.feedback.announce('Profile saved.');
    });
  }
  protected remove() {
    void this.feedback.attempt(async () => {
      await this.store.deleteProfile(this.password);
      this.password = '';
      await this.router.navigate(['/']);
      this.feedback.announce('Account deleted.');
    });
  }
  protected readonly initial = initial;
}
