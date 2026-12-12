import { DatePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { money, Receipt } from '../domain';

/** Accounting's royalty slip for one sale line; it unfolds beside the order details. */
@Component({
  selector: 'app-royalty-slip',
  imports: [DatePipe],
  host: { class: 'royalty-slip', '[attr.data-track]': 'line().track' },
  template: `
    <div class="slip-fold">
      <p class="eyebrow">Royalty slip · {{ order().id }}</p>
      <h3>{{ line().name }}</h3>
      <dl class="slip-rows">
        <div>
          <dt>Instructor</dt>
          <dd>{{ line().instructorName || 'No instructor' }}</dd>
        </div>
        <div>
          <dt>Order date</dt>
          <dd>{{ order().date | date: 'mediumDate' }}</dd>
        </div>
        <div>
          <dt>Sale amount</dt>
          <dd class="price">{{ money(line().price) }}</dd>
        </div>
        <div>
          <dt>Rate at checkout</dt>
          <dd class="price">{{ line().royaltyPercent ?? 0 }}%</dd>
        </div>
        <div class="slip-total">
          <dt>Earned royalty</dt>
          <dd class="price">{{ money(line().royalty ?? 0) }}</dd>
        </div>
      </dl>
      <p class="slip-note">
        {{ money(line().price) }} × {{ line().royaltyPercent ?? 0 }}% =
        {{ money(line().royalty ?? 0) }}, saved with the order and added to
        {{ line().instructorName || 'no instructor' }}’s payroll for that month.
      </p>
    </div>
  `,
})
export class RoyaltySlip {
  readonly order = input.required<Pick<Receipt, 'id' | 'date'>>();
  readonly line = input.required<Receipt['lines'][number]>();
  protected readonly money = money;
}
