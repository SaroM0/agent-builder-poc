import { provideHttpClient, withFetch } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideFormlyCore } from '@ngx-formly/core';
import { withFormlyBootstrap } from '@ngx-formly/bootstrap';

import { routes } from './app.routes';
import { FORMLY_MESSAGES, FORMLY_TYPES } from './builder/formly-types';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withFetch()),
    provideFormlyCore([...withFormlyBootstrap(), { types: FORMLY_TYPES, validationMessages: FORMLY_MESSAGES }]),
  ],
};
