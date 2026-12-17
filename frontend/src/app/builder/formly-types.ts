import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FieldArrayType, FieldType, FormlyField, FormlyFieldConfig } from '@ngx-formly/core';

/** `type: object` from FormlyJsonschema: render children in order. */
@Component({
  selector: 'app-formly-object',
  imports: [FormlyField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (props.label) {
      <legend class="fs-6">{{ props.label }}</legend>
    }
    @for (f of field.fieldGroup; track $index) {
      <formly-field [field]="f" />
    }
  `,
})
export class ObjectTypeComponent extends FieldType {}

/** `type: array` from FormlyJsonschema: a list of rows with add/remove. */
@Component({
  selector: 'app-formly-array',
  imports: [FormlyField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mb-3">
      @if (props.label) {
        <label class="form-label">{{ props.label }}</label>
      }
      @for (f of field.fieldGroup; track $index; let i = $index) {
        <div class="d-flex gap-1 align-items-start array-row">
          <div class="flex-grow-1"><formly-field [field]="f" /></div>
          <button type="button" class="btn btn-sm btn-outline-danger" (click)="remove(i)" title="Remove">✕</button>
        </div>
      }
      <button type="button" class="btn btn-sm btn-outline-secondary" (click)="add()">+ Add</button>
    </div>
  `,
  styles: `.array-row ::ng-deep .mb-3 { margin-bottom: .35rem !important; }`,
})
export class ArrayTypeComponent extends FieldArrayType {}

export const FORMLY_TYPES = [
  { name: 'string', extends: 'input' },
  { name: 'number', extends: 'input', defaultOptions: { props: { type: 'number' } } },
  { name: 'integer', extends: 'input', defaultOptions: { props: { type: 'number' } } },
  { name: 'boolean', extends: 'checkbox' },
  { name: 'enum', extends: 'select' },
  { name: 'object', component: ObjectTypeComponent },
  { name: 'array', component: ArrayTypeComponent },
];

export const FORMLY_MESSAGES = [
  { name: 'required', message: 'This field is required' },
  { name: 'type', message: 'Invalid type' },
  { name: 'minLength', message: (_: unknown, f: FormlyFieldConfig) => `At least ${f.props?.minLength} characters` },
  { name: 'maxLength', message: (_: unknown, f: FormlyFieldConfig) => `At most ${f.props?.maxLength} characters` },
  { name: 'min', message: (_: unknown, f: FormlyFieldConfig) => `Minimum ${f.props?.min}` },
  { name: 'max', message: (_: unknown, f: FormlyFieldConfig) => `Maximum ${f.props?.max}` },
  { name: 'pattern', message: 'Invalid format' },
  { name: 'enum', message: 'Value not allowed' },
];
